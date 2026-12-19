import type { Scope } from './conditions';

const PLACEHOLDER = /\{\{\s*(values|context)\.([a-zA-Z0-9_.-]+)\s*\}\}/g;

export interface InterpolateOptions {
  /** URL-encode substituted values. On by default because templates are mostly URLs. */
  encode?: boolean;
}

/** Placeholders referenced by a template, e.g. "{{values.state}}" -> ["values.state"]. */
export function placeholders(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER)].map((m) => `${m[1]}.${m[2]}`);
}

/**
 * Substitutes {{values.x}} and {{context.y}}. Missing values become "" rather than
 * "undefined", and the result reports which were missing so callers can decide not to
 * fire a request with half-filled arguments.
 */
export function interpolate(
  template: string,
  scope: Scope,
  { encode = true }: InterpolateOptions = {},
): { result: string; missing: string[] } {
  const missing: string[] = [];
  const result = template.replace(PLACEHOLDER, (_, root: 'values' | 'context', key: string) => {
    const bag = root === 'values' ? scope.values : scope.context ?? {};
    const raw = bag[key];
    if (raw === undefined || raw === null || raw === '') {
      missing.push(`${root}.${key}`);
      return '';
    }
    const str = Array.isArray(raw) ? raw.join(',') : String(raw);
    return encode ? encodeURIComponent(str) : str;
  });
  return { result, missing };
}

/** Interpolates every string leaf of a JSON body (no URL encoding). */
export function interpolateDeep(value: unknown, scope: Scope): unknown {
  if (typeof value === 'string') return interpolate(value, scope, { encode: false }).result;
  if (Array.isArray(value)) return value.map((v) => interpolateDeep(v, scope));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolateDeep(v, scope)]));
  }
  return value;
}
