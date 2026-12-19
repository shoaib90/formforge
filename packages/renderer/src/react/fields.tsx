import type { ComponentType } from 'react';
import type { FieldSpec, OptionItem } from '@formforge/schema';
import type { FieldRegistry, FormForgePlugin } from '../registry';

export interface FieldProps {
  field: FieldSpec;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  /** Resolved options for select-like fields; undefined while loading. */
  options?: OptionItem[];
  optionsState?: 'loading' | 'waiting' | 'ready' | 'error';
}

export type FieldComponent = ComponentType<FieldProps>;
export type ReactRegistry = FieldRegistry<FieldComponent>;

const idFor = (f: FieldSpec) => `ff-${f.id}`;

const Text: FieldComponent = ({ field, value, onChange }) => (
  <input
    id={idFor(field)}
    type={field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
    placeholder={field.placeholder}
    value={(value as string | number | undefined) ?? ''}
    onChange={(e) => onChange(e.target.value)}
  />
);

const TextArea: FieldComponent = ({ field, value, onChange }) => (
  <textarea id={idFor(field)} placeholder={field.placeholder} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
);

const Select: FieldComponent = ({ field, value, onChange, options, optionsState }) => (
  <select id={idFor(field)} value={(value as string) ?? ''} disabled={optionsState !== 'ready'} onChange={(e) => onChange(e.target.value)}>
    <option value="">{optionsState === 'loading' ? 'Loading…' : optionsState === 'waiting' ? 'Fill the fields above first' : 'Select…'}</option>
    {options?.map((o) => (
      <option key={o.value} value={o.value}>{o.label}</option>
    ))}
  </select>
);

const MultiSelect: FieldComponent = ({ field, value, onChange, options, optionsState }) => (
  <select
    id={idFor(field)}
    multiple
    disabled={optionsState !== 'ready'}
    value={(value as string[]) ?? []}
    onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))}
  >
    {options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
);

const Radio: FieldComponent = ({ field, value, onChange, options }) => (
  <div role="radiogroup" aria-labelledby={`${idFor(field)}-label`}>
    {options?.map((o) => (
      <label key={o.value}>
        <input type="radio" name={field.id} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
        {o.label}
      </label>
    ))}
  </div>
);

const Check: FieldComponent = ({ field, value, onChange }) => (
  <input id={idFor(field)} type="checkbox" role={field.type === 'toggle' ? 'switch' : undefined} checked={value === true} onChange={(e) => onChange(e.target.checked)} />
);

/** Built-ins register exactly like third-party plugins do. */
export const builtInFields: FormForgePlugin<FieldComponent> = (r) => {
  const add = (type: string, component: FieldComponent, label: string, usesOptions = false) =>
    r.register({ type, component, usesOptions, palette: { label } });
  add('text', Text, 'Text');
  add('email', Text, 'Email');
  add('number', Text, 'Number');
  add('date', Text, 'Date');
  add('textarea', TextArea, 'Long text');
  add('select', Select, 'Dropdown', true);
  add('multiselect', MultiSelect, 'Multi-select', true);
  add('radio', Radio, 'Radio group', true);
  add('checkbox', Check, 'Checkbox');
  add('toggle', Check, 'Toggle');
};

export { idFor };
