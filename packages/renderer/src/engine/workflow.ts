import type { ActionSpec, WorkflowConfig } from '@formforge/schema';
import { evaluateCondition, type Scope, type Values } from './conditions';

export interface WorkflowEvent {
  event: string;
  payload?: Record<string, unknown>;
}

export interface StepResult {
  state: string;
  values: Values;
  events: WorkflowEvent[];
  transitionId: string | null;
}

export function applyActions(actions: ActionSpec[] = [], values: Values): { values: Values; events: WorkflowEvent[] } {
  const next = { ...values };
  const events: WorkflowEvent[] = [];
  for (const a of actions) {
    if (a.type === 'setValue') next[a.field] = a.value;
    else if (a.type === 'clearValue') delete next[a.field];
    else events.push({ event: a.event, payload: a.payload });
  }
  return { values: next, events };
}

/**
 * Pure state machine step: first transition from `state` with a matching trigger and
 * passing condition wins. Returns the same state when nothing matches, so callers can
 * tell "stayed" from "moved" via transitionId.
 */
export function step(config: WorkflowConfig, state: string, trigger: string, scope: Scope): StepResult {
  const t = config.transitions.find(
    (x) => x.from === state && x.trigger === trigger && (!x.when || evaluateCondition(x.when, scope)),
  );
  if (!t) return { state, values: scope.values, events: [], transitionId: null };
  const { values, events } = applyActions(t.actions, scope.values);
  return { state: t.to, values, events, transitionId: t.id };
}

/** Triggers the UI should offer from a state (e.g. render a Back button only if one exists). */
export function availableTriggers(config: WorkflowConfig, state: string): string[] {
  return [...new Set(config.transitions.filter((t) => t.from === state).map((t) => t.trigger))];
}
