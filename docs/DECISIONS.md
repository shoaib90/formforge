# Decision log

Short records of choices and the alternative that lost. Newest last.

## D1. Monorepo with pnpm workspaces
- **Chose**: one repo, `packages/schema`, `packages/renderer`, `apps/builder`.
- **Over**: separate repos. The schema changes with both sides; atomic commits across
  the contract matter more than independent versioning at this size.

## D2. Hand-written validator, no Zod/Ajv in the schema package
- **Chose**: a small validator returning `{ path, message }[]`.
- **Over**: Zod. Zod is excellent, but the schema package is imported by every
  consumer and should have zero runtime deps. Errors also need to be addressable by
  path so the builder can highlight the offending node.
- **Revisit if**: the schema grows past what one file can express clearly.

## D3. Conditions as JSON trees, not an expression language
- **Chose**: `{ op: 'and', all: [...] }`, `{ op: 'eq', left: { field }, right }`.
- **Over**: string expressions (`"age >= 18 && country == 'IN'"`). Strings need a
  parser, are hard to edit visually, and invite `eval`.

## D4. First matching transition wins
- **Chose**: ordered list, first passing `when` wins; a transition without `when`
  is the default and should come last (the validator warns otherwise).
- **Over**: priority numbers. Order in an array is already a priority and is what
  the builder shows.

## D5. Renderer always migrates to latest schema on load
- **Chose**: `migrate(config)` runs before render.
- **Over**: renderer supporting every version natively. One code path to test.

## D6. Builder state in Zustand, graph view in React Flow
- **Chose**: the Zustand store holds the canonical config; React Flow nodes/edges
  are derived from it with a selector.
- **Over**: treating React Flow's internal nodes as the source of truth. Deriving
  keeps `serialize()` trivial and undo/redo is a history of configs.
