import type { Condition, Operand, Primitive } from '@formforge/schema';

export type Values = Record<string, unknown>;
export type Context = Record<string, unknown>;

export interface Scope {
  values: Values;
  context?: Context;
}

export function resolveOperand(o: Operand, scope: Scope): unknown {
  if (o !== null && typeof o === 'object') {
    if ('field' in o) return scope.values[o.field];
    if ('context' in o) return scope.context?.[o.context];
  }
  return o;
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

/**
 * Comparisons coerce numeric strings so that a text input holding "18" compares
 * correctly against the literal 18. Anything else compares with strict equality.
 */
function compare(a: unknown, b: unknown): number | null {
  const na = typeof a === 'string' && a.trim() !== '' ? Number(a) : a;
  const nb = typeof b === 'string' && b.trim() !== '' ? Number(b) : b;
  if (typeof na === 'number' && typeof nb === 'number' && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b);
  return null;
}

export function evaluateCondition(c: Condition, scope: Scope): boolean {
  switch (c.op) {
    case 'and':
      return c.all.every((x) => evaluateCondition(x, scope));
    case 'or':
      return c.any.some((x) => evaluateCondition(x, scope));
    case 'not':
      return !evaluateCondition(c.cond, scope);
    case 'empty':
      return isEmpty(resolveOperand(c.operand, scope));
    case 'notEmpty':
      return !isEmpty(resolveOperand(c.operand, scope));
    case 'in': {
      const v = resolveOperand(c.left, scope);
      return Array.isArray(v)
        ? v.some((x) => c.right.includes(x as Primitive))
        : c.right.includes(v as Primitive);
    }
    case 'eq':
    case 'neq': {
      const l = resolveOperand(c.left, scope);
      const r = resolveOperand(c.right, scope);
      const equal = l === r || compare(l, r) === 0;
      return c.op === 'eq' ? equal : !equal;
    }
    default: {
      const diff = compare(resolveOperand(c.left, scope), resolveOperand(c.right, scope));
      // Incomparable values (e.g. empty field) never satisfy an ordering.
      if (diff === null) return false;
      if (c.op === 'gt') return diff > 0;
      if (c.op === 'gte') return diff >= 0;
      if (c.op === 'lt') return diff < 0;
      return diff <= 0;
    }
  }
}
