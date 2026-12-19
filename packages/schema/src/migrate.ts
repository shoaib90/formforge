import { LATEST_SCHEMA_VERSION, type WorkflowConfig } from './types';

/**
 * A migration upgrades a config from version `from` to `from + 1`.
 * Migrations are pure and never skip versions, so any old config reaches latest by
 * applying them in order.
 */
type Migration = { from: number; up: (cfg: Record<string, unknown>) => Record<string, unknown> };

/**
 * v0 was the pre-release shape: a single form with no workflow.
 * It is kept to show how the chain works and to keep early demo configs loading.
 */
const migrations: Migration[] = [
  {
    from: 0,
    up: (cfg) => {
      const fields = (cfg.fields as unknown[]) ?? [];
      return {
        schemaVersion: 1,
        id: cfg.id,
        title: cfg.title,
        initialState: 'main',
        states: { main: { title: cfg.title, form: { fields } }, done: { title: 'Done', terminal: true } },
        transitions: [{ id: 'main-submit', from: 'main', to: 'done', trigger: 'submit' }],
      };
    },
  },
];

export class MigrationError extends Error {}

export function migrate(input: unknown): WorkflowConfig {
  if (typeof input !== 'object' || input === null) throw new MigrationError('Config must be an object');
  let cfg = { ...(input as Record<string, unknown>) };
  let version = typeof cfg.schemaVersion === 'number' ? cfg.schemaVersion : 0;

  if (version > LATEST_SCHEMA_VERSION) {
    throw new MigrationError(
      `Config is schemaVersion ${version}, but this renderer only understands up to ${LATEST_SCHEMA_VERSION}. Upgrade @formforge/renderer.`,
    );
  }
  while (version < LATEST_SCHEMA_VERSION) {
    const step = migrations.find((m) => m.from === version);
    if (!step) throw new MigrationError(`No migration from schemaVersion ${version}`);
    cfg = step.up(cfg);
    version += 1;
  }
  return cfg as unknown as WorkflowConfig;
}
