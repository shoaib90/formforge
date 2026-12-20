import { describe, expect, it } from 'vitest';
import { validateConfig } from '@formforge/schema';
import loan from '../../../examples/loan-application.json';
import { autoLayout, parseImport } from '../src/importConfig';

const withoutLayout = () => {
  const { layout: _layout, ...rest } = structuredClone(loan) as Record<string, unknown>;
  return rest;
};

describe('parseImport', () => {
  it('opens a bare config and keeps its own layout', () => {
    const result = parseImport(JSON.stringify(loan));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config.layout).toEqual(loan.layout);
  });

  it("opens the agent's reply shape and lays out a config that has no positions", () => {
    const result = parseImport(JSON.stringify({ assumptions: ['Ages in years'], config: withoutLayout() }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(validateConfig(result.config).filter((i) => i.severity === 'error')).toEqual([]);
    expect(Object.keys(result.config.layout ?? {}).sort()).toEqual(Object.keys(loan.states).sort());
  });

  it('explains what is wrong instead of throwing', () => {
    expect(parseImport('{not json')).toMatchObject({ ok: false });
    expect(parseImport('{"title": "x"}')).toMatchObject({ ok: false, error: expect.stringContaining('states') });
    expect(parseImport('{"schemaVersion": 99, "states": {}}')).toMatchObject({ ok: false, error: expect.stringContaining('99') });
  });
});

describe('autoLayout', () => {
  it('puts states in columns by distance from the start and ignores back edges', () => {
    const layout = autoLayout(withoutLayout() as never);
    expect(layout.applicant).toEqual({ x: 0, y: 0 });
    expect(layout.income!.x).toBe(280);
    expect(layout.ineligible!.x).toBe(280);
    expect(layout.approved!.x).toBe(560);
    expect(layout.income!.y).not.toBe(layout.ineligible!.y);
  });
});
