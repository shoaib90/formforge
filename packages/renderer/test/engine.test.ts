import { describe, expect, it, vi } from 'vitest';
import type { FieldSpec } from '@formforge/schema';
import {
  createRegistry,
  evaluateCondition,
  interpolate,
  resolveOptions,
  step,
  validateField,
  validateForm,
  type Fetcher,
} from '@formforge/renderer';

describe('evaluateCondition', () => {
  const scope = { values: { age: '21', country: 'IN', tags: ['a', 'b'], empty: '' }, context: { role: 'admin' } };

  it('compares numeric strings from inputs as numbers', () => {
    expect(evaluateCondition({ op: 'gte', left: { field: 'age' }, right: 18 }, scope)).toBe(true);
    expect(evaluateCondition({ op: 'lt', left: { field: 'age' }, right: 9 }, scope)).toBe(false);
  });

  it('never satisfies an ordering against an empty value', () => {
    expect(evaluateCondition({ op: 'gt', left: { field: 'missing' }, right: 0 }, scope)).toBe(false);
    expect(evaluateCondition({ op: 'lte', left: { field: 'missing' }, right: 0 }, scope)).toBe(false);
  });

  it('supports boolean composition, membership and context', () => {
    expect(
      evaluateCondition(
        {
          op: 'and',
          all: [
            { op: 'in', left: { field: 'country' }, right: ['IN', 'US'] },
            { op: 'in', left: { field: 'tags' }, right: ['b'] },
            { op: 'not', cond: { op: 'notEmpty', operand: { field: 'empty' } } },
            { op: 'eq', left: { context: 'role' }, right: 'admin' },
          ],
        },
        scope,
      ),
    ).toBe(true);
  });
});

describe('interpolate', () => {
  it('URL-encodes values and reports missing placeholders', () => {
    const out = interpolate('/api?q={{values.q}}&s={{ values.s }}', { values: { q: 'a b&c' } });
    expect(out.result).toBe('/api?q=a%20b%26c&s=');
    expect(out.missing).toEqual(['values.s']);
  });
});

describe('resolveOptions', () => {
  const sources = { cities: { url: '/api/cities?state={{values.state}}' } };
  const spec = { source: 'cities', dependsOn: ['state'], path: 'data', labelKey: 'name', valueKey: 'id' };

  it('does not fire a request while a templated argument is empty', async () => {
    const fetcher = vi.fn<Fetcher>();
    const res = await resolveOptions(spec, sources, { values: {} }, fetcher);
    expect(res).toEqual({ status: 'waiting', missing: ['values.state'] });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fetches with interpolated args and maps label/value keys', async () => {
    const fetcher = vi.fn<Fetcher>().mockResolvedValue({ data: [{ id: 1, name: 'Pune' }] });
    const res = await resolveOptions(spec, sources, { values: { state: 'MH' } }, fetcher);
    expect(fetcher).toHaveBeenCalledWith({ url: '/api/cities?state=MH', method: 'GET', body: undefined });
    expect(res).toEqual({ status: 'ready', options: [{ label: 'Pune', value: '1' }] });
  });

  it('fails loudly when the response is not a list', async () => {
    const fetcher = vi.fn<Fetcher>().mockResolvedValue({ data: 'oops' });
    await expect(resolveOptions(spec, sources, { values: { state: 'MH' } }, fetcher)).rejects.toThrow(/did not return an array/);
  });
});

describe('validation', () => {
  const field: FieldSpec = {
    id: 'pin', type: 'text', label: 'PIN code',
    validation: [{ kind: 'required' }, { kind: 'pattern', value: '^\\d{6}$', message: 'Six digits' }],
  };

  it('applies rules in order and returns the first failure', () => {
    expect(validateField(field, '')).toBe('PIN code is required');
    expect(validateField(field, '12')).toBe('Six digits');
    expect(validateField(field, '560001')).toBeNull();
  });

  it('keeps optional fields optional', () => {
    expect(validateField({ ...field, validation: [{ kind: 'minLength', value: 3 }] }, '')).toBeNull();
  });

  it('skips hidden fields so invisible rules never block the user', () => {
    const form = {
      fields: [
        { id: 'hasGst', type: 'toggle', label: 'Has GST' },
        { ...field, id: 'gst', visibleWhen: { op: 'eq' as const, left: { field: 'hasGst' }, right: true } },
      ],
    };
    expect(validateForm(form, { values: { hasGst: false } })).toEqual({});
    expect(validateForm(form, { values: { hasGst: true } })).toHaveProperty('gst');
  });

  it('runs plugin validators after declarative rules', () => {
    const form = { fields: [{ id: 'stars', type: 'rating', label: 'Stars' }] };
    const custom = (v: unknown) => (Number(v) > 5 ? 'Max 5 stars' : null);
    expect(validateForm(form, { values: { stars: 7 } }, (t) => (t === 'rating' ? custom : undefined))).toEqual({
      stars: 'Max 5 stars',
    });
  });
});

describe('plugin registry', () => {
  it('registers plugins through the same API as built-ins and guards duplicates', () => {
    const rating = (r: ReturnType<typeof createRegistry<string>>) =>
      r.register({ type: 'rating', component: 'RatingComponent', palette: { label: 'Rating', icon: '★' } });
    const reg = createRegistry<string>([rating]);
    expect(reg.get('rating')?.component).toBe('RatingComponent');
    expect(reg.palette()).toEqual([{ type: 'rating', label: 'Rating', icon: '★' }]);
    expect(() => reg.register({ type: 'rating', component: 'x' })).toThrow(/already registered/);
    expect(() => reg.register({ type: 'rating', component: 'x' }, { override: true })).not.toThrow();
  });
});

describe('step', () => {
  const config = {
    schemaVersion: 1 as const, id: 'w', title: 'W', initialState: 'a',
    states: { a: { title: 'A' }, b: { title: 'B' }, c: { title: 'C' } },
    transitions: [
      { id: 'vip', from: 'a', to: 'b', trigger: 'submit', when: { op: 'eq' as const, left: { field: 'tier' }, right: 'vip' },
        actions: [{ type: 'setValue' as const, field: 'flag', value: true }, { type: 'emit' as const, event: 'vip' }] },
      { id: 'default', from: 'a', to: 'c', trigger: 'submit' },
    ],
  };

  it('takes the first passing transition and applies its actions', () => {
    const r = step(config, 'a', 'submit', { values: { tier: 'vip' } });
    expect(r).toMatchObject({ state: 'b', transitionId: 'vip', values: { tier: 'vip', flag: true }, events: [{ event: 'vip' }] });
  });

  it('falls through to the unconditional default', () => {
    expect(step(config, 'a', 'submit', { values: {} }).state).toBe('c');
  });

  it('stays put when no transition matches', () => {
    expect(step(config, 'b', 'submit', { values: {} })).toMatchObject({ state: 'b', transitionId: null });
  });
});
