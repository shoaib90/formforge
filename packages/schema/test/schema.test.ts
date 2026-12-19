import { describe, expect, it } from 'vitest';
import { hasErrors, migrate, MigrationError, validateConfig, type WorkflowConfig } from '@formforge/schema';

const base = (): WorkflowConfig => ({
  schemaVersion: 1,
  id: 'demo',
  title: 'Demo',
  initialState: 'a',
  states: {
    a: {
      title: 'A',
      form: {
        fields: [
          { id: 'country', type: 'select', label: 'Country', options: { static: [{ label: 'India', value: 'IN' }] } },
          { id: 'city', type: 'select', label: 'City', options: { source: 'cities', dependsOn: ['country'] } },
        ],
      },
    },
    b: { title: 'B', terminal: true },
  },
  transitions: [{ id: 't1', from: 'a', to: 'b', trigger: 'submit' }],
  dataSources: { cities: { url: '/api/cities?country={{values.country}}' } },
});

describe('validateConfig', () => {
  it('accepts a well-formed config', () => {
    expect(validateConfig(base())).toEqual([]);
  });

  it('reports every problem with an addressable path', () => {
    const cfg = base();
    cfg.initialState = 'missing';
    cfg.states.a!.form!.fields.push({ id: 'country', type: 'rating', label: '' });
    const paths = validateConfig(cfg).map((i) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'initialState',
        'states.a.form.fields.2.id',
        'states.a.form.fields.2.type',
        'states.a.form.fields.2.label',
      ]),
    );
  });

  it('treats plugin field types as known when they are passed in', () => {
    const cfg = base();
    cfg.states.a!.form!.fields.push({ id: 'stars', type: 'rating', label: 'Stars' });
    expect(hasErrors(validateConfig(cfg))).toBe(true);
    expect(hasErrors(validateConfig(cfg, { extraFieldTypes: ['rating'] }))).toBe(false);
  });

  it('catches dangling references in dependsOn, conditions and data sources', () => {
    const cfg = base();
    const city = cfg.states.a!.form!.fields[1]!;
    city.options = { source: 'nope', dependsOn: ['ghost'] };
    city.visibleWhen = { op: 'notEmpty', operand: { field: 'phantom' } };
    const messages = validateConfig(cfg).map((i) => i.message);
    expect(messages).toEqual(
      expect.arrayContaining(['Unknown data source "nope"', 'Unknown field "ghost"', 'Unknown field "phantom"']),
    );
  });

  it('warns about unreachable states and shadowed transitions', () => {
    const cfg = base();
    cfg.states.orphan = { title: 'Orphan' };
    cfg.transitions.push({ id: 't2', from: 'a', to: 'b', trigger: 'submit', when: { op: 'eq', left: 1, right: 1 } });
    const warnings = validateConfig(cfg).filter((i) => i.severity === 'warning');
    expect(warnings.map((w) => w.path)).toEqual(expect.arrayContaining(['states.orphan', 'transitions.1']));
    expect(hasErrors(validateConfig(cfg))).toBe(false);
  });
});

describe('migrate', () => {
  it('upgrades a v0 single-form config into a one-step workflow', () => {
    const v1 = migrate({ id: 'old', title: 'Old', fields: [{ id: 'x', type: 'text', label: 'X' }] });
    expect(v1.schemaVersion).toBe(1);
    expect(v1.states.main?.form?.fields).toHaveLength(1);
    expect(validateConfig(v1)).toEqual([]);
  });

  it('leaves a latest-version config unchanged', () => {
    expect(migrate(base())).toEqual(base());
  });

  it('refuses configs from a newer schema than it understands', () => {
    expect(() => migrate({ ...base(), schemaVersion: 99 })).toThrow(MigrationError);
  });
});
