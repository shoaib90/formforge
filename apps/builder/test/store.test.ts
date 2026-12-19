import { describe, expect, it } from 'vitest';
import { validateConfig } from '@formforge/schema';
import { createBuilderStore, uniqueId } from '../src/store';
import { toGraph } from '../src/graph';

describe('builder store', () => {
  it('builds a valid two-step workflow through store actions', () => {
    const store = createBuilderStore();
    const s = store.getState();
    s.addField('start', { id: '', type: 'text', label: 'Full name', validation: [{ kind: 'required' }] });
    const done = s.addState('Done', { x: 300, y: 0 });
    store.getState().updateState(done, { terminal: true });
    store.getState().connect('start', done);

    const config = JSON.parse(store.getState().serialize());
    expect(config.states.start.form.fields[0].id).toBe('full-name');
    expect(config.transitions).toEqual([{ id: 'start-to-done', from: 'start', to: 'done', trigger: 'submit' }]);
    expect(validateConfig(config)).toEqual([]);
  });

  it('undoes and redoes structural edits but not node drags', () => {
    const store = createBuilderStore();
    const id = store.getState().addState('Details');
    store.getState().moveState(id, { x: 50, y: 50 });
    expect(store.getState().past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().config.states[id]).toBeUndefined();
    store.getState().redo();
    expect(store.getState().config.states[id]).toBeDefined();
  });

  it('removing a state drops its transitions and keeps initialState valid', () => {
    const store = createBuilderStore();
    const b = store.getState().addState('B');
    store.getState().connect('start', b);
    store.getState().setInitialState(b);
    store.getState().removeState(b);
    const c = store.getState().config;
    expect(c.transitions).toEqual([]);
    expect(c.initialState).toBe('start');
  });

  it('migrates old configs on load', () => {
    const store = createBuilderStore();
    store.getState().load({ id: 'old', title: 'Old', fields: [] });
    expect(store.getState().config.schemaVersion).toBe(1);
  });

  it('generates readable, collision-free ids', () => {
    expect(uniqueId('Full Name!', ['full-name'])).toBe('full-name-2');
  });
});

describe('toGraph', () => {
  it('projects states to nodes and transitions to ordered edges with error counts', () => {
    const store = createBuilderStore();
    store.getState().addField('start', { id: 'x', type: 'nope', label: 'X' });
    const { nodes, edges } = toGraph(store.getState().config, store.getState().issues());
    expect(nodes[0]).toMatchObject({ id: 'start', data: { initial: true, errors: 1, fieldCount: 1 } });
    expect(edges).toEqual([]);
  });
});
