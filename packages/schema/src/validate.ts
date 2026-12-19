import {
  LATEST_SCHEMA_VERSION,
  type Condition,
  type FieldSpec,
  type SchemaIssue,
  type WorkflowConfig,
} from './types';

const BUILT_IN_TYPES = new Set([
  'text', 'textarea', 'number', 'email', 'select',
  'multiselect', 'radio', 'checkbox', 'date', 'toggle',
]);
const OPTION_TYPES = new Set(['select', 'multiselect', 'radio']);

export interface ValidateOptions {
  /** Field types provided by installed plugins, so they are not reported as unknown. */
  extraFieldTypes?: Iterable<string>;
}

/**
 * Structural and referential validation. Returns every issue instead of throwing on
 * the first, so the builder can highlight all problems at once.
 */
export function validateConfig(input: unknown, opts: ValidateOptions = {}): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const err = (path: string, message: string) => issues.push({ path, message, severity: 'error' });
  const warn = (path: string, message: string) => issues.push({ path, message, severity: 'warning' });
  const knownTypes = new Set([...BUILT_IN_TYPES, ...(opts.extraFieldTypes ?? [])]);

  if (!isObject(input)) {
    err('', 'Config must be an object');
    return issues;
  }
  const cfg = input as Partial<WorkflowConfig>;

  if (cfg.schemaVersion !== LATEST_SCHEMA_VERSION) {
    err('schemaVersion', `Expected ${LATEST_SCHEMA_VERSION}, got ${String(cfg.schemaVersion)}. Run migrate() first.`);
  }
  if (!nonEmptyString(cfg.id)) err('id', 'id is required');
  if (!nonEmptyString(cfg.title)) err('title', 'title is required');
  if (!isObject(cfg.states) || Object.keys(cfg.states).length === 0) {
    err('states', 'At least one state is required');
    return issues;
  }

  const stateIds = new Set(Object.keys(cfg.states));
  if (!cfg.initialState || !stateIds.has(cfg.initialState)) {
    err('initialState', `initialState "${String(cfg.initialState)}" is not a defined state`);
  }

  const sources = new Set(Object.keys(cfg.dataSources ?? {}));

  for (const [stateId, state] of Object.entries(cfg.states)) {
    const base = `states.${stateId}`;
    if (!nonEmptyString(state?.title)) err(`${base}.title`, 'title is required');
    const fields = state?.form?.fields ?? [];
    const fieldIds = new Set<string>();
    fields.forEach((field, i) => {
      validateField(field, `${base}.form.fields.${i}`, fieldIds, knownTypes, sources, err);
    });
    // Second pass: references can point forward, so check after all ids are known.
    fields.forEach((field, i) => {
      const fpath = `${base}.form.fields.${i}`;
      if (field.visibleWhen) checkConditionRefs(field.visibleWhen, `${fpath}.visibleWhen`, fieldIds, err);
      if (field.options && 'source' in field.options) {
        for (const dep of field.options.dependsOn ?? []) {
          if (!fieldIds.has(dep)) err(`${fpath}.options.dependsOn`, `Unknown field "${dep}"`);
          if (dep === field.id) err(`${fpath}.options.dependsOn`, 'A field cannot depend on itself');
        }
      }
    });
  }

  const transitionIds = new Set<string>();
  const seenDefaultFrom = new Set<string>();
  (cfg.transitions ?? []).forEach((t, i) => {
    const p = `transitions.${i}`;
    if (transitionIds.has(t.id)) err(`${p}.id`, `Duplicate transition id "${t.id}"`);
    transitionIds.add(t.id);
    if (!stateIds.has(t.from)) err(`${p}.from`, `Unknown state "${t.from}"`);
    if (!stateIds.has(t.to)) err(`${p}.to`, `Unknown state "${t.to}"`);
    const key = `${t.from}:${t.trigger}`;
    if (seenDefaultFrom.has(key)) {
      warn(p, `Unreachable: an unconditional "${t.trigger}" transition from "${t.from}" comes earlier`);
    }
    if (!t.when) seenDefaultFrom.add(key);
  });

  // Reachability: states nobody can get to are almost always an authoring mistake.
  if (cfg.initialState && stateIds.has(cfg.initialState)) {
    const reachable = new Set([cfg.initialState]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of cfg.transitions ?? []) {
        if (reachable.has(t.from) && !reachable.has(t.to)) {
          reachable.add(t.to);
          grew = true;
        }
      }
    }
    for (const id of stateIds) if (!reachable.has(id)) warn(`states.${id}`, 'State is not reachable from initialState');
  }

  return issues;
}

function validateField(
  field: FieldSpec,
  path: string,
  seen: Set<string>,
  knownTypes: Set<string>,
  sources: Set<string>,
  err: (p: string, m: string) => void,
) {
  if (!nonEmptyString(field?.id)) err(`${path}.id`, 'Field id is required');
  else if (seen.has(field.id)) err(`${path}.id`, `Duplicate field id "${field.id}"`);
  else seen.add(field.id);

  if (!knownTypes.has(field.type)) err(`${path}.type`, `Unknown field type "${field.type}". Is the plugin registered?`);
  if (!nonEmptyString(field.label)) err(`${path}.label`, 'label is required');
  if (OPTION_TYPES.has(field.type) && !field.options) err(`${path}.options`, `"${field.type}" fields need options`);
  if (field.options && 'source' in field.options && !sources.has(field.options.source)) {
    err(`${path}.options.source`, `Unknown data source "${field.options.source}"`);
  }
  for (const [i, rule] of (field.validation ?? []).entries()) {
    if (rule.kind === 'pattern') {
      try {
        new RegExp(rule.value);
      } catch {
        err(`${path}.validation.${i}`, `Invalid regular expression "${rule.value}"`);
      }
    }
  }
}

function checkConditionRefs(c: Condition, path: string, fieldIds: Set<string>, err: (p: string, m: string) => void) {
  const operand = (o: unknown, p: string) => {
    if (isObject(o) && 'field' in o && !fieldIds.has(String(o.field))) err(p, `Unknown field "${String(o.field)}"`);
  };
  switch (c.op) {
    case 'and': c.all.forEach((x, i) => checkConditionRefs(x, `${path}.all.${i}`, fieldIds, err)); break;
    case 'or': c.any.forEach((x, i) => checkConditionRefs(x, `${path}.any.${i}`, fieldIds, err)); break;
    case 'not': checkConditionRefs(c.cond, `${path}.cond`, fieldIds, err); break;
    case 'empty': case 'notEmpty': operand(c.operand, `${path}.operand`); break;
    case 'in': operand(c.left, `${path}.left`); break;
    default: operand(c.left, `${path}.left`); operand(c.right, `${path}.right`);
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function nonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function hasErrors(issues: SchemaIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}
