import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import {
  LATEST_SCHEMA_VERSION,
  migrate,
  validateConfig,
  type FieldSpec,
  type SchemaIssue,
  type StateSpec,
  type TransitionSpec,
  type WorkflowConfig,
} from '@formforge/schema';

/**
 * The store holds the canonical WorkflowConfig. React Flow nodes and edges are
 * derived from it (see graph.ts), never stored separately, so serialize() is just
 * "return the config" and undo is a stack of configs. See DECISIONS.md D6.
 */
export interface BuilderState {
  config: WorkflowConfig;
  selection: { kind: 'state'; id: string } | { kind: 'transition'; id: string } | null;
  past: WorkflowConfig[];
  future: WorkflowConfig[];

  addState(title?: string, position?: { x: number; y: number }): string;
  updateState(id: string, patch: Partial<StateSpec>): void;
  removeState(id: string): void;
  moveState(id: string, position: { x: number; y: number }): void;
  setInitialState(id: string): void;

  addField(stateId: string, field: FieldSpec): void;
  updateField(stateId: string, fieldId: string, patch: Partial<FieldSpec>): void;
  removeField(stateId: string, fieldId: string): void;
  moveField(stateId: string, from: number, to: number): void;

  connect(from: string, to: string, trigger?: string): string;
  updateTransition(id: string, patch: Partial<TransitionSpec>): void;
  removeTransition(id: string): void;

  select(sel: BuilderState['selection']): void;
  undo(): void;
  redo(): void;
  load(raw: unknown): void;
  serialize(): string;
  issues(): SchemaIssue[];
}

const HISTORY_LIMIT = 100;

export function emptyConfig(): WorkflowConfig {
  return {
    schemaVersion: LATEST_SCHEMA_VERSION,
    id: 'untitled',
    title: 'Untitled workflow',
    initialState: 'start',
    states: { start: { title: 'Start', form: { fields: [] } } },
    transitions: [],
    layout: { start: { x: 0, y: 0 } },
  };
}

/** Readable, collision-free ids: "details", "details-2", ... */
export function uniqueId(base: string, taken: Iterable<string>): string {
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
  const set = new Set(taken);
  if (!set.has(slug)) return slug;
  let n = 2;
  while (set.has(`${slug}-${n}`)) n++;
  return `${slug}-${n}`;
}

export function createBuilderStore(initial: WorkflowConfig = emptyConfig()) {
  return createStore<BuilderState>()((set, get) => {
    /** Every mutation goes through here so history is never forgotten. */
    const commit = (recipe: (draft: WorkflowConfig) => void, opts: { history?: boolean } = {}) => {
      const prev = get().config;
      const next = structuredClone(prev);
      recipe(next);
      set((s) => ({
        config: next,
        past: opts.history === false ? s.past : [...s.past, prev].slice(-HISTORY_LIMIT),
        future: opts.history === false ? s.future : [],
      }));
    };

    return {
      config: initial,
      selection: null,
      past: [],
      future: [],

      addState(title = 'New step', position = { x: 0, y: 0 }) {
        const id = uniqueId(title, Object.keys(get().config.states));
        commit((c) => {
          c.states[id] = { title, form: { fields: [] } };
          c.layout = { ...c.layout, [id]: position };
        });
        set({ selection: { kind: 'state', id } });
        return id;
      },
      updateState(id, patch) {
        commit((c) => {
          c.states[id] = { ...c.states[id]!, ...patch };
        });
      },
      removeState(id) {
        if (Object.keys(get().config.states).length === 1) return; // a workflow needs a state
        commit((c) => {
          delete c.states[id];
          delete c.layout?.[id];
          c.transitions = c.transitions.filter((t) => t.from !== id && t.to !== id);
          if (c.initialState === id) c.initialState = Object.keys(c.states)[0]!;
        });
        set({ selection: null });
      },
      moveState(id, position) {
        // Dragging fires many times a second; keep it out of undo history.
        commit((c) => {
          c.layout = { ...c.layout, [id]: position };
        }, { history: false });
      },
      setInitialState(id) {
        commit((c) => {
          c.initialState = id;
        });
      },

      addField(stateId, field) {
        commit((c) => {
          const state = c.states[stateId]!;
          state.form ??= { fields: [] };
          const allIds = Object.values(c.states).flatMap((s) => s.form?.fields.map((f) => f.id) ?? []);
          state.form.fields.push({ ...field, id: uniqueId(field.id || field.label, allIds) });
        });
      },
      updateField(stateId, fieldId, patch) {
        commit((c) => {
          const fields = c.states[stateId]!.form!.fields;
          const i = fields.findIndex((f) => f.id === fieldId);
          if (i >= 0) fields[i] = { ...fields[i]!, ...patch };
        });
      },
      removeField(stateId, fieldId) {
        commit((c) => {
          const form = c.states[stateId]!.form!;
          form.fields = form.fields.filter((f) => f.id !== fieldId);
        });
      },
      moveField(stateId, from, to) {
        commit((c) => {
          const fields = c.states[stateId]!.form!.fields;
          const [moved] = fields.splice(from, 1);
          if (moved) fields.splice(to, 0, moved);
        });
      },

      connect(from, to, trigger = 'submit') {
        const id = uniqueId(`${from}-to-${to}`, get().config.transitions.map((t) => t.id));
        commit((c) => {
          c.transitions.push({ id, from, to, trigger });
        });
        set({ selection: { kind: 'transition', id } });
        return id;
      },
      updateTransition(id, patch) {
        commit((c) => {
          const i = c.transitions.findIndex((t) => t.id === id);
          if (i >= 0) c.transitions[i] = { ...c.transitions[i]!, ...patch };
        });
      },
      removeTransition(id) {
        commit((c) => {
          c.transitions = c.transitions.filter((t) => t.id !== id);
        });
      },

      select(selection) {
        set({ selection });
      },
      undo() {
        const { past, config, future } = get();
        const prev = past.at(-1);
        if (!prev) return;
        set({ config: prev, past: past.slice(0, -1), future: [config, ...future], selection: null });
      },
      redo() {
        const { past, config, future } = get();
        const [next, ...rest] = future;
        if (!next) return;
        set({ config: next, past: [...past, config], future: rest, selection: null });
      },
      load(raw) {
        set({ config: migrate(raw), past: [], future: [], selection: null });
      },
      serialize() {
        return JSON.stringify(get().config, null, 2);
      },
      issues() {
        return validateConfig(get().config);
      },
    };
  });
}

export type BuilderStore = ReturnType<typeof createBuilderStore>;
export const builderStore = createBuilderStore();
export const useBuilder = <T,>(selector: (s: BuilderState) => T) => useStore(builderStore, selector);
