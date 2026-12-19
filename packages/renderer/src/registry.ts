import type { FieldSpec } from '@formforge/schema';
import type { CustomValidator } from './engine/validation';

/**
 * A field type definition. Built-ins and plugins register through the same API, so
 * there is no privileged path. `Component` is generic so the registry itself stays
 * framework-agnostic; the React layer instantiates it with React components.
 */
export interface FieldDefinition<Component = unknown> {
  type: string;
  component: Component;
  /** Extra validation on top of the declarative rules in the config. */
  validate?: CustomValidator;
  /** Shown in the builder palette. */
  palette?: { label: string; icon?: string; defaults?: Partial<FieldSpec> };
  /** Whether the field reads `options` (select-like). */
  usesOptions?: boolean;
}

export class FieldRegistry<Component = unknown> {
  private defs = new Map<string, FieldDefinition<Component>>();

  register(def: FieldDefinition<Component>, { override = false } = {}): this {
    if (this.defs.has(def.type) && !override) {
      throw new Error(`Field type "${def.type}" is already registered. Pass { override: true } to replace it.`);
    }
    this.defs.set(def.type, def);
    return this;
  }

  get(type: string): FieldDefinition<Component> | undefined {
    return this.defs.get(type);
  }

  has(type: string): boolean {
    return this.defs.has(type);
  }

  types(): string[] {
    return [...this.defs.keys()];
  }

  /** Feeds the builder palette. */
  palette() {
    return [...this.defs.values()].filter((d) => d.palette).map((d) => ({ type: d.type, ...d.palette! }));
  }
}

/** A plugin is just a function that registers one or more field types. */
export type FormForgePlugin<Component = unknown> = (registry: FieldRegistry<Component>) => void;

export function createRegistry<Component>(plugins: FormForgePlugin<Component>[] = []): FieldRegistry<Component> {
  const r = new FieldRegistry<Component>();
  plugins.forEach((p) => p(r));
  return r;
}
