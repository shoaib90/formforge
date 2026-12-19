import type { DataSourceSpec, OptionItem, OptionsSpec } from '@formforge/schema';
import type { Scope } from './conditions';
import { interpolate, interpolateDeep } from './template';

/** Injected so the engine never touches globals and tests need no network. */
export type Fetcher = (req: { url: string; method: 'GET' | 'POST'; body?: unknown }) => Promise<unknown>;

export type OptionsResult =
  | { status: 'ready'; options: OptionItem[] }
  /** A templated argument is still empty, so the request was not sent. */
  | { status: 'waiting'; missing: string[] };

function getPath(obj: unknown, path?: string): unknown {
  if (!path) return obj;
  return path.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], obj);
}

export function requestKey(spec: OptionsSpec, sources: Record<string, DataSourceSpec>, scope: Scope): string | null {
  if ('static' in spec) return null;
  const src = sources[spec.source];
  if (!src) return null;
  return `${spec.source}|${interpolate(src.url, scope).result}|${JSON.stringify(interpolateDeep(src.body, scope))}`;
}

export async function resolveOptions(
  spec: OptionsSpec,
  sources: Record<string, DataSourceSpec>,
  scope: Scope,
  fetcher: Fetcher,
): Promise<OptionsResult> {
  if ('static' in spec) return { status: 'ready', options: spec.static };

  const src = sources[spec.source];
  if (!src) throw new Error(`Unknown data source "${spec.source}"`);

  const { result: url, missing } = interpolate(src.url, scope);
  if (missing.length) return { status: 'waiting', missing };

  const method = src.method ?? 'GET';
  const response = await fetcher({ url, method, body: method === 'POST' ? interpolateDeep(src.body, scope) : undefined });
  const list = getPath(response, spec.path);
  if (!Array.isArray(list)) throw new Error(`Data source "${spec.source}" did not return an array at "${spec.path ?? '<root>'}"`);

  const labelKey = spec.labelKey ?? 'label';
  const valueKey = spec.valueKey ?? 'value';
  return {
    status: 'ready',
    options: list.map((item) =>
      typeof item === 'object' && item !== null
        ? { label: String((item as Record<string, unknown>)[labelKey]), value: String((item as Record<string, unknown>)[valueKey]) }
        : { label: String(item), value: String(item) },
    ),
  };
}
