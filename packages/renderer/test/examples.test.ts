import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { migrate, validateConfig, type WorkflowConfig } from '@formforge/schema';
import { step, validateForm } from '@formforge/renderer';

const dir = fileURLToPath(new URL('../../../examples', import.meta.url));
const examples = readdirSync(dir).filter((f) => f.endsWith('.json'));

/**
 * Integration: every example config is a contract fixture. It must validate cleanly
 * and survive migrate(), which is exactly what the renderer does on load.
 */
describe.each(examples)('example %s', (file) => {
  const config = migrate(JSON.parse(readFileSync(join(dir, file), 'utf8'))) as WorkflowConfig;

  it('validates with no errors or warnings', () => {
    expect(validateConfig(config)).toEqual([]);
  });
});

describe('loan application end to end', () => {
  const config = migrate(JSON.parse(readFileSync(join(dir, 'loan-application.json'), 'utf8')));

  function submit(state: string, values: Record<string, unknown>) {
    const errors = validateForm(config.states[state]!.form!, { values });
    if (Object.keys(errors).length) return { errors };
    return step(config, state, 'submit', { values });
  }

  it('blocks submit until required fields are filled', () => {
    expect(submit('applicant', {})).toHaveProperty('errors.name');
  });

  it('routes under-18 applicants to the ineligible state', () => {
    const r = submit('applicant', { name: 'Asha', email: 'a@b.co', age: '17' });
    expect(r).toMatchObject({ state: 'ineligible' });
  });

  it('fast-tracks salaried applicants above the income threshold', () => {
    const r1 = submit('applicant', { name: 'Asha', email: 'a@b.co', age: '30' });
    expect(r1).toMatchObject({ state: 'income' });
    const values = { employment: 'salaried', employer: 'Acme', monthlyIncome: '80000' };
    expect(submit('income', values)).toMatchObject({
      state: 'approved',
      values: { decision: 'auto-approved' },
      events: [{ event: 'application.approved' }],
    });
  });

  it('requires employer only when salaried is chosen', () => {
    expect(submit('income', { employment: 'salaried', monthlyIncome: '10' })).toHaveProperty('errors.employer');
    expect(submit('income', { employment: 'self', monthlyIncome: '10' })).toMatchObject({ state: 'review' });
  });
});
