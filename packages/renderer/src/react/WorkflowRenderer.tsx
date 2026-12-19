import { useEffect, useMemo, useState } from 'react';
import { migrate, type FieldSpec, type OptionItem, type WorkflowConfig } from '@formforge/schema';
import type { Fetcher } from '../engine/options';
import { requestKey, resolveOptions } from '../engine/options';
import { isFieldVisible, validateForm } from '../engine/validation';
import { availableTriggers, step, type WorkflowEvent } from '../engine/workflow';
import type { Context, Values } from '../engine/conditions';
import { createRegistry } from '../registry';
import { builtInFields, idFor, type FieldComponent, type ReactRegistry } from './fields';

export interface WorkflowRendererProps {
  /** Any schema version; it is migrated to latest on load. */
  config: unknown;
  registry?: ReactRegistry;
  fetcher?: Fetcher;
  context?: Context;
  initialValues?: Values;
  onEvent?: (e: WorkflowEvent) => void;
  onComplete?: (result: { state: string; values: Values }) => void;
}

const defaultFetcher: Fetcher = async ({ url, method, body }) => {
  const res = await fetch(url, { method, body: body ? JSON.stringify(body) : undefined, headers: body ? { 'content-type': 'application/json' } : undefined });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
};

type OptionsEntry = { state: 'loading' | 'waiting' | 'ready' | 'error'; options?: OptionItem[]; key: string | null };

export function WorkflowRenderer({
  config: rawConfig,
  registry: givenRegistry,
  fetcher = defaultFetcher,
  context,
  initialValues = {},
  onEvent,
  onComplete,
}: WorkflowRendererProps) {
  const config: WorkflowConfig = useMemo(() => migrate(rawConfig), [rawConfig]);
  const registry = useMemo(() => givenRegistry ?? createRegistry<FieldComponent>([builtInFields]), [givenRegistry]);

  const [state, setState] = useState(config.initialState);
  const [values, setValues] = useState<Values>(() => withDefaults(config, initialValues));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, OptionsEntry>>({});

  const current = config.states[state]!;
  const fields = current.form?.fields ?? [];
  const scope = { values, context };

  // Resolve option sources. The request key includes interpolated args, so a change
  // to a dependency (e.g. state -> city) refetches, and stale responses are dropped.
  useEffect(() => {
    for (const field of fields) {
      if (!field.options) continue;
      const key = requestKey(field.options, config.dataSources ?? {}, scope);
      if (options[field.id] && options[field.id]!.key === key && options[field.id]!.state !== 'error') continue;
      setOptions((o) => ({ ...o, [field.id]: { state: 'loading', key } }));
      resolveOptions(field.options, config.dataSources ?? {}, scope, fetcher)
        .then((r) => {
          // Drop stale responses: only apply if the field still wants this exact request.
          setOptions((o) =>
            o[field.id]?.key !== key ? o : { ...o, [field.id]: r.status === 'ready' ? { state: 'ready', options: r.options, key } : { state: 'waiting', key } },
          );
        })
        .catch(() => setOptions((o) => ({ ...o, [field.id]: { state: 'error', key } })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, values, context]);

  const setValue = (field: FieldSpec, v: unknown) => {
    setValues((prev) => {
      const next = { ...prev, [field.id]: v };
      // Clear dependants so a city never outlives the state it belonged to.
      for (const f of fields) {
        if (f.options && 'source' in f.options && f.options.dependsOn?.includes(field.id)) delete next[f.id];
      }
      return next;
    });
    setErrors(({ [field.id]: _, ...rest }) => rest);
  };

  const fire = (trigger: string) => {
    if (trigger === 'submit' && current.form) {
      const errs = validateForm(current.form, scope, (t) => registry.get(t)?.validate);
      setErrors(errs);
      if (Object.keys(errs).length) return;
    }
    const r = step(config, state, trigger, scope);
    r.events.forEach((e) => onEvent?.(e));
    if (!r.transitionId) return;
    setValues(withDefaults(config, r.values, r.state));
    setErrors({});
    setState(r.state);
    if (config.states[r.state]?.terminal) onComplete?.({ state: r.state, values: r.values });
  };

  const triggers = availableTriggers(config, state);

  return (
    <form
      className="ff-form"
      aria-label={current.title}
      onSubmit={(e) => {
        e.preventDefault();
        fire('submit');
      }}
    >
      <h2>{current.title}</h2>
      {current.description && <p>{current.description}</p>}
      {fields.filter((f) => isFieldVisible(f, scope)).map((field) => {
        const def = registry.get(field.type);
        const opt = options[field.id];
        return (
          <div className="ff-field" key={field.id} data-field={field.id}>
            <label id={`${idFor(field)}-label`} htmlFor={idFor(field)}>{field.label}</label>
            {def ? (
              <def.component
                field={field}
                value={values[field.id]}
                onChange={(v) => setValue(field, v)}
                error={errors[field.id]}
                options={field.options && 'static' in field.options ? field.options.static : opt?.options}
                optionsState={field.options && 'static' in field.options ? 'ready' : opt?.state ?? 'loading'}
              />
            ) : (
              <p role="alert" className="ff-unknown">Unknown field type "{field.type}". Is its plugin registered?</p>
            )}
            {field.helpText && <small>{field.helpText}</small>}
            {errors[field.id] && <p role="alert" className="ff-error">{errors[field.id]}</p>}
          </div>
        );
      })}
      <div className="ff-actions">
        {triggers.includes('back') && <button type="button" onClick={() => fire('back')}>Back</button>}
        {triggers.includes('submit') && <button type="submit">{current.form?.submitLabel ?? 'Continue'}</button>}
      </div>
    </form>
  );
}

function withDefaults(config: WorkflowConfig, values: Values, state = config.initialState): Values {
  const next = { ...values };
  for (const f of config.states[state]?.form?.fields ?? []) {
    if (next[f.id] === undefined && f.defaultValue !== undefined) next[f.id] = f.defaultValue;
  }
  return next;
}
