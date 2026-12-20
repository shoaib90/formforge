# FormForge

A config-driven, no-code UI platform in React and TypeScript. Authors draw forms and
multi-step workflows in a visual **builder**. A separate **runtime renderer** turns
the saved JSON into a live UI, so adding a new form never needs a code change.

```mermaid
flowchart LR
  B[Builder app<br/>React Flow + Zustand] -- exports --> C[[Versioned JSON config]]
  C -- migrate + render --> R[Runtime renderer<br/>React + pure engine]
  S[(@formforge/schema)] -.types + validator.-> B
  S -.types + migrations.-> R
  P[Plugins] -- register field types --> R
  P -- palette entries --> B
```

## What's inside

| Path | What it is |
| --- | --- |
| `packages/schema` | The contract: config types, a path-addressed validator, schema migrations. Zero runtime deps. |
| `packages/renderer` | A framework-free engine (conditions, templating, remote options, validation, workflow steps) plus a React `WorkflowRenderer` and a plugin registry. |
| `apps/builder` | Drag-and-drop builder: React Flow canvas of steps and transitions, field palette, inspector, live preview using the real renderer, JSON export. |
| `agent/` | A Python service and MCP server that turns a plain-English request into a config, checked by the schema validator, with a 30-case eval set. See `agent/README.md`. |
| `examples/` | Demo configs (loan application, support triage, meetup sign-up). Every one is also a test fixture. |
| `docs/ARCHITECTURE.md` | The schema and the builder/renderer split, with the reasoning. |
| `docs/DECISIONS.md` | Decision log: what was chosen and what lost. |

## How a workflow runs

```mermaid
stateDiagram-v2
  [*] --> applicant
  applicant --> income: submit, if age >= 18
  applicant --> ineligible: submit (default)
  income --> applicant: back
  income --> approved: submit, if salaried and income >= 50k
  income --> review: submit (default)
```

1. The renderer calls `migrate()` so any older config reaches the latest schema.
2. Visible fields render through the field registry. Hidden fields skip validation.
3. Select-like fields with a remote source wait until their templated arguments
   (`{{values.state}}`) are filled, then fetch. Changing a dependency refetches and
   clears dependent values; stale responses are dropped.
4. On submit, the first transition whose condition passes wins, its actions run, and
   the renderer moves to the next state.

## Using the renderer

```tsx
import { WorkflowRenderer } from '@formforge/renderer';

<WorkflowRenderer
  config={configFromYourApi}
  context={{ role: 'admin' }}
  onEvent={(e) => analytics.track(e.event, e.payload)}
  onComplete={({ values }) => save(values)}
/>
```

## Writing a plugin

Built-in fields register through the same API, so plugins get no second-class path.

```tsx
import { builtInFields, createRegistry, type FieldComponent } from '@formforge/renderer';

const Rating: FieldComponent = ({ value, onChange, field }) => (
  <div>{Array.from({ length: Number(field.props?.max ?? 5) }, (_, i) => (
    <button type="button" key={i} onClick={() => onChange(i + 1)}>{i < Number(value) ? '★' : '☆'}</button>
  ))}</div>
);

const registry = createRegistry<FieldComponent>([
  builtInFields,
  (r) => r.register({
    type: 'rating',
    component: Rating,
    validate: (v) => (Number(v) < 1 ? 'Pick at least one star' : null),
    palette: { label: 'Rating', icon: '★', defaults: { props: { max: 5 } } },
  }),
]);

<WorkflowRenderer config={config} registry={registry} />;
```

A config that uses a type nobody registered fails validation with a clear message,
and at runtime shows a visible fallback instead of crashing the form.

## Field types

`text`, `textarea`, `number`, `email`, `date`, `select`, `multiselect`, `radio`,
`checkbox`, `toggle`, plus anything a plugin registers.

## Develop

```bash
pnpm install
pnpm test                               # Vitest: schema, engine, React renderer, builder store, example configs
pnpm typecheck
pnpm --filter @formforge/builder dev    # builder at http://localhost:5173
```

## Tradeoffs worth discussing

- **Conditions are JSON trees, not strings.** No parser or `eval`, and the builder can
  edit them structurally. The cost is verbose configs, which the builder hides.
- **The builder's store holds the config itself.** React Flow nodes are derived, so
  export is trivial and undo is a stack of configs. Node drags stay out of history.
- **Engine and React are separate layers.** The interesting logic is pure and tested
  without a DOM, and could back a server-side validator later.
- **The schema has its own hand-written validator** instead of Zod, to keep the
  contract package dependency-free and to return every issue with a path the builder
  can highlight.

## AI agent

`agent/` drafts configs from plain English with Claude, checks each draft with the
same validator the builder uses, and repairs it from the validator's errors. It runs
as an HTTP API or an MCP server. Details in `agent/README.md`.

## Status

Built as a clean-room portfolio project. See `docs/ROADMAP.md` for what's next.
