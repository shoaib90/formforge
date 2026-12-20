import { migrate, MigrationError, type WorkflowConfig } from '@formforge/schema';

export type ImportResult = { ok: true; config: WorkflowConfig } | { ok: false; error: string };

const COLUMN_GAP = 280;
const ROW_GAP = 160;

/**
 * Reads pasted JSON into a config the builder can open. Accepts a bare config, or the
 * agent's reply shape ({ assumptions, config }), so its output can be pasted as is.
 * Schema problems are not rejected here: the config loads and the Issues tab lists
 * them, so they can be fixed in the builder.
 */
export function parseImport(text: string): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Not valid JSON: ${(err as Error).message}` };
  }
  if (isObject(raw) && isObject(raw.config) && !('states' in raw)) raw = raw.config;
  if (!isObject(raw) || !isObject(raw.states)) {
    return { ok: false, error: 'This is not a FormForge config: it has no "states" object.' };
  }
  try {
    const config = migrate(raw);
    return { ok: true, config: config.layout ? config : { ...config, layout: autoLayout(config) } };
  } catch (err) {
    if (err instanceof MigrationError) return { ok: false, error: err.message };
    throw err;
  }
}

/**
 * Places states left to right by how many steps they are from the start, so a config
 * written without positions (by hand or by the agent) opens readable. "back"
 * transitions are ignored, or every step would sit one column from its previous one.
 */
export function autoLayout(config: WorkflowConfig): Record<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  const queue: string[] = [];
  if (config.states[config.initialState]) {
    depth.set(config.initialState, 0);
    queue.push(config.initialState);
  }
  while (queue.length) {
    const id = queue.shift()!;
    for (const t of config.transitions) {
      if (t.from !== id || t.trigger === 'back' || depth.has(t.to) || !config.states[t.to]) continue;
      depth.set(t.to, depth.get(id)! + 1);
      queue.push(t.to);
    }
  }
  // Unreachable states go in a column after the rest, where the validator's warning points.
  const last = Math.max(0, ...depth.values()) + 1;
  const rows = new Map<number, number>();
  const layout: Record<string, { x: number; y: number }> = {};
  for (const id of Object.keys(config.states)) {
    const col = depth.get(id) ?? last;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    layout[id] = { x: col * COLUMN_GAP, y: row * ROW_GAP };
  }
  return layout;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
