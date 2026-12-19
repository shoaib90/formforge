# FormForge architecture

FormForge is a config-driven UI platform. Authors design forms and workflows in a
visual **builder**; end users see them through a **runtime renderer**. The two never
import each other. They agree on exactly one thing: a versioned JSON document defined
in `@formforge/schema`.

```mermaid
flowchart LR
  subgraph Authoring
    B[apps/builder<br/>React Flow + Zustand]
  end
  subgraph Contract
    S[(@formforge/schema<br/>types + validator + migrations)]
    C[[formforge.config.json<br/>schemaVersion: 1]]
  end
  subgraph Runtime
    R[@formforge/renderer<br/>React components + engine]
    P[Plugins<br/>custom field types]
  end
  B -- "serialize()" --> C
  C -- "parse() + migrate()" --> R
  S -.types.-> B
  S -.types.-> R
  P -- "registerField()" --> R
  P -- "palette metadata" --> B
```

## Packages

| Package | Depends on | Job |
| --- | --- | --- |
| `@formforge/schema` | nothing (zero runtime deps) | TypeScript types, a hand-written validator, migrations between schema versions |
| `@formforge/renderer` | schema, React | Pure engine (conditions, templating, option sources, validation, workflow transitions) plus React bindings and a field registry |
| `apps/builder` | schema, renderer, React Flow, Zustand | Authoring UI; uses the renderer for live preview |
| `examples/` | schema | Demo configs that double as integration-test fixtures |

## The config document

A config is a **workflow**: a graph of **states** (each one a screen holding a form)
joined by **transitions** guarded by **conditions**, with **actions** that run on a
transition.

```jsonc
{
  "schemaVersion": 1,
  "id": "loan-application",
  "title": "Loan application",
  "initialState": "applicant",
  "states": {
    "applicant": { "title": "About you", "form": { "fields": [ /* FieldSpec */ ] } }
  },
  "transitions": [
    { "id": "t1", "from": "applicant", "to": "income", "trigger": "submit",
      "when": { "op": "gte", "left": { "field": "age" }, "right": 18 },
      "actions": [{ "type": "setValue", "field": "status", "value": "eligible" }] }
  ],
  "dataSources": { "cities": { "url": "/api/cities?state={{values.state}}" } },
  "layout": { "applicant": { "x": 0, "y": 0 } }
}
```

### Why these shapes

1. **States in a map, transitions in a list.** States are looked up by id constantly
   (renderer navigation, builder selection), so a map gives O(1) access and makes
   duplicate ids impossible. Transitions are ordered: the first one whose condition
   passes wins, so order is meaning and an array keeps it.
2. **Conditions are data, not strings.** `{ op, left, right }` trees instead of
   `"age >= 18"` expressions. No parser, no `eval`, no injection surface, trivially
   serializable, and the builder can render a condition editor straight from the
   tree. The cost is verbosity; the builder hides it.
3. **`layout` is separate from logic.** Node positions are builder-only. Keeping them
   in their own top-level key means the renderer ignores them and a diff that moves a
   node never touches behaviour.
4. **Option sources are named and reusable.** A field says `"options": { "source":
   "cities", "dependsOn": ["state"] }` rather than inlining a URL. One source, many
   fields; one place to change an endpoint.
5. **Templating is deliberately tiny.** `{{values.x}}` and `{{context.y}}` only, with
   URL encoding by default. No loops or logic, because logic belongs in conditions
   where it can be validated.
6. **`schemaVersion` is an integer and migrations are pure functions** `v(n) ->
   v(n+1)`. The renderer always migrates to the latest version on load, so configs
   saved years ago keep working without the builder being involved.

## Why split builder and renderer

- **Bundle size.** End users never download React Flow, the palette, or the
  inspector. The renderer is the only thing that ships to production pages.
- **Independent release cadence.** The builder can change weekly; the renderer is a
  stable contract that many product surfaces embed.
- **The contract is testable.** Because the only coupling is JSON, every example
  config is a fixture: validate it, render it, drive it through its workflow.
- **The cost**: features must be expressible in the schema before either side can use
  them. That friction is intentional; it stops UI-only hacks leaking into configs.

## Engine vs. React

The renderer has two layers:

- `engine/` is framework-free TypeScript: `evaluateCondition`, `interpolate`,
  `resolveOptions`, `validateField`, `nextState`. Pure functions, unit tested without
  a DOM.
- `react/` is thin: `<FormRenderer>`, `<WorkflowRenderer>`, a field registry and a
  `useFormState` hook that calls into the engine.

This keeps the interesting logic portable (a React Native or server-side validator
could reuse the engine) and fast to test.

## Plugin system

Field types are looked up in a registry keyed by `type`. Built-ins register the same
way plugins do, so there is no privileged path:

```ts
registry.register({
  type: 'rating',
  component: RatingField,          // renderer
  validate: (value, spec) => ..., // optional extra validation
  palette: { label: 'Rating', icon: '★', defaults: { max: 5 } } // builder
});
```

An unknown `type` renders a visible fallback instead of crashing, and the validator
reports it, so a config that references a plugin that is not installed fails loudly
but safely.

See `docs/DECISIONS.md` for the running decision log.
