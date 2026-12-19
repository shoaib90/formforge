// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import loan from '../../../examples/loan-application.json';
import { WorkflowRenderer, builtInFields, createRegistry, type FieldComponent, type Fetcher } from '@formforge/renderer';

afterEach(cleanup);

const fetcher: Fetcher = vi.fn(async ({ url }) => {
  if (url === '/api/states') return { data: [{ code: 'KA', name: 'Karnataka' }] };
  if (url === '/api/cities?state=KA') return [{ label: 'Bengaluru', value: 'BLR' }];
  throw new Error(`unexpected ${url}`);
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('WorkflowRenderer', () => {
  it('renders a config, loads dependent options, and walks the workflow', async () => {
    const onComplete = vi.fn();
    render(<WorkflowRenderer config={loan} fetcher={fetcher} onComplete={onComplete} />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Full name is required')).toBeTruthy();

    type('Full name', 'Asha Rao');
    type('Email', 'asha@example.com');
    type('Age', '29');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Karnataka' })).toBeTruthy());
    expect(screen.queryByLabelText('City')).toBeNull();
    type('State', 'KA');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Bengaluru' })).toBeTruthy());
    type('City', 'BLR');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { name: 'Income' })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Salaried'));
    type('Employer', 'Acme');
    type('Monthly income (INR)', '90000');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { name: "You're pre-approved" })).toBeTruthy();
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ state: 'approved' }));
  });

  it('renders plugin field types and shows a safe fallback for unknown ones', () => {
    const Stars: FieldComponent = ({ field }) => <span data-testid="stars">{String(field.props?.max)} stars</span>;
    const registry = createRegistry<FieldComponent>([builtInFields, (r) => r.register({ type: 'rating', component: Stars })]);
    const config = {
      schemaVersion: 1, id: 'p', title: 'P', initialState: 's',
      states: { s: { title: 'S', form: { fields: [
        { id: 'r', type: 'rating', label: 'Rate us', props: { max: 5 } },
        { id: 'x', type: 'signature', label: 'Sign' },
      ] } } },
      transitions: [],
    };
    render(<WorkflowRenderer config={config} registry={registry} />);
    expect(screen.getByTestId('stars').textContent).toBe('5 stars');
    expect(screen.getByText(/Unknown field type "signature"/)).toBeTruthy();
  });
});
