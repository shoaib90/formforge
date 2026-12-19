import type { Edge, Node } from '@xyflow/react';
import type { SchemaIssue, WorkflowConfig } from '@formforge/schema';

export interface StateNodeData extends Record<string, unknown> {
  title: string;
  fieldCount: number;
  initial: boolean;
  terminal: boolean;
  errors: number;
}

/** Pure projection: config -> React Flow graph. Recomputed on every config change. */
export function toGraph(config: WorkflowConfig, issues: SchemaIssue[] = [], selectedId?: string) {
  const errorsFor = (prefix: string) =>
    issues.filter((i) => i.severity === 'error' && (i.path === prefix || i.path.startsWith(`${prefix}.`))).length;

  const nodes: Node<StateNodeData>[] = Object.entries(config.states).map(([id, s], i) => ({
    id,
    type: 'state',
    position: config.layout?.[id] ?? { x: i * 260, y: 0 },
    selected: id === selectedId,
    data: {
      title: s.title,
      fieldCount: s.form?.fields.length ?? 0,
      initial: config.initialState === id,
      terminal: !!s.terminal,
      errors: errorsFor(`states.${id}`),
    },
  }));

  const edges: Edge[] = config.transitions.map((t, i) => ({
    id: t.id,
    source: t.from,
    target: t.to,
    label: t.label ?? (t.when ? `${t.trigger} · if…` : t.trigger),
    animated: !t.when,
    selected: t.id === selectedId,
    data: { order: i },
  }));

  return { nodes, edges };
}
