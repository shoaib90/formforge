import type { FieldSpec, FormSpec, ValidationRule } from '@formforge/schema';
import { evaluateCondition, type Scope } from './conditions';

export type CustomValidator = (value: unknown, field: FieldSpec) => string | null;

function isBlank(v: unknown) {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || v === false;
}

function checkRule(rule: ValidationRule, value: unknown, field: FieldSpec): string | null {
  switch (rule.kind) {
    case 'required':
      return isBlank(value) ? rule.message ?? `${field.label} is required` : null;
    case 'minLength':
      return String(value ?? '').length < rule.value ? rule.message ?? `At least ${rule.value} characters` : null;
    case 'maxLength':
      return String(value ?? '').length > rule.value ? rule.message ?? `At most ${rule.value} characters` : null;
    case 'min':
      return Number(value) < rule.value ? rule.message ?? `Must be at least ${rule.value}` : null;
    case 'max':
      return Number(value) > rule.value ? rule.message ?? `Must be at most ${rule.value}` : null;
    case 'pattern':
      return new RegExp(rule.value).test(String(value ?? '')) ? null : rule.message ?? 'Invalid format';
  }
}

/** Only `required` applies to an empty value; other rules skip blanks so optional fields stay optional. */
export function validateField(field: FieldSpec, value: unknown, custom?: CustomValidator): string | null {
  for (const rule of field.validation ?? []) {
    if (rule.kind !== 'required' && isBlank(value)) continue;
    const msg = checkRule(rule, value, field);
    if (msg) return msg;
  }
  if (field.type === 'email' && !isBlank(value) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value))) {
    return 'Enter a valid email address';
  }
  return custom && !isBlank(value) ? custom(value, field) : null;
}

export function isFieldVisible(field: FieldSpec, scope: Scope): boolean {
  return field.visibleWhen ? evaluateCondition(field.visibleWhen, scope) : true;
}

/** Hidden fields are skipped: a rule on a field the user cannot see must not block them. */
export function validateForm(
  form: FormSpec,
  scope: Scope,
  customFor: (type: string) => CustomValidator | undefined = () => undefined,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of form.fields) {
    if (!isFieldVisible(field, scope)) continue;
    const msg = validateField(field, scope.values[field.id], customFor(field.type));
    if (msg) errors[field.id] = msg;
  }
  return errors;
}
