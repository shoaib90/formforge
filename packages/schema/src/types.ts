/**
 * The FormForge config contract. This file is the single source of truth shared by
 * the builder and the renderer. Keep it free of runtime dependencies.
 */

export const LATEST_SCHEMA_VERSION = 1 as const;

export type Primitive = string | number | boolean | null;

/** A value read at runtime: a field's current value, a context key, or a literal. */
export type Operand = Primitive | { field: string } | { context: string };

export type Condition =
  | { op: 'and'; all: Condition[] }
  | { op: 'or'; any: Condition[] }
  | { op: 'not'; cond: Condition }
  | { op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'; left: Operand; right: Operand }
  | { op: 'in'; left: Operand; right: Primitive[] }
  | { op: 'empty' | 'notEmpty'; operand: Operand };

export type BuiltInFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'email'
  | 'select'
  | 'multiselect'
  | 'radio'
  | 'checkbox'
  | 'date'
  | 'toggle';

export interface OptionItem {
  label: string;
  value: string;
}

/** Options are either inline or fetched from a named data source. */
export type OptionsSpec =
  | { static: OptionItem[] }
  | {
      source: string;
      /** Field ids whose change should refetch options (cross-field filtering). */
      dependsOn?: string[];
      /** Dot path into the response that holds the array. Defaults to the root. */
      path?: string;
      labelKey?: string;
      valueKey?: string;
    };

export type ValidationRule =
  | { kind: 'required'; message?: string }
  | { kind: 'minLength' | 'maxLength'; value: number; message?: string }
  | { kind: 'min' | 'max'; value: number; message?: string }
  | { kind: 'pattern'; value: string; message?: string };

export interface FieldSpec {
  id: string;
  /** A built-in type or one registered by a plugin. */
  type: BuiltInFieldType | (string & {});
  label: string;
  placeholder?: string;
  helpText?: string;
  defaultValue?: unknown;
  options?: OptionsSpec;
  validation?: ValidationRule[];
  /** Hidden (and skipped by validation) unless this passes. */
  visibleWhen?: Condition;
  /** Free-form props passed through to the field component (plugins use this). */
  props?: Record<string, unknown>;
}

export interface FormSpec {
  fields: FieldSpec[];
  submitLabel?: string;
}

export interface StateSpec {
  title: string;
  description?: string;
  form?: FormSpec;
  /** A terminal state ends the workflow. */
  terminal?: boolean;
}

export type ActionSpec =
  | { type: 'setValue'; field: string; value: Primitive }
  | { type: 'clearValue'; field: string }
  | { type: 'emit'; event: string; payload?: Record<string, unknown> };

export interface TransitionSpec {
  id: string;
  from: string;
  to: string;
  trigger: 'submit' | 'back' | (string & {});
  label?: string;
  when?: Condition;
  actions?: ActionSpec[];
}

export interface DataSourceSpec {
  /** May contain {{values.x}} and {{context.y}} placeholders. */
  url: string;
  method?: 'GET' | 'POST';
  /** Body template for POST; string leaves are interpolated. */
  body?: Record<string, unknown>;
}

export interface WorkflowConfig {
  schemaVersion: typeof LATEST_SCHEMA_VERSION;
  id: string;
  title: string;
  description?: string;
  initialState: string;
  states: Record<string, StateSpec>;
  transitions: TransitionSpec[];
  dataSources?: Record<string, DataSourceSpec>;
  /** Builder-only node positions. The renderer ignores this. */
  layout?: Record<string, { x: number; y: number }>;
}

export interface SchemaIssue {
  /** JSON-pointer-like path, e.g. "states.applicant.form.fields.2.type" */
  path: string;
  message: string;
  severity: 'error' | 'warning';
}
