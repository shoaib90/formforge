# Roadmap

Done:
- Schema package: types, validator with paths, migrations (v0 -> v1)
- Renderer: pure engine, React WorkflowRenderer, 10 built-in fields, plugin registry
- Builder: Zustand store with undo/redo, React Flow canvas, palette, inspector, live preview, JSON export
- 3 example configs, all validated and driven in tests (38 Vitest tests)
- Builder: Paste JSON opens any config, including the agent's reply, with automatic layout
- Agent: plain English to validated config with Claude, HTTP API, MCP server, 30-case eval set (`agent/`)

Next:
- Visual condition editor in the builder (today conditions are edited as JSON)
- Drag to reorder fields in the inspector (store already supports `moveField`)
- Highlight the node and field for each validator issue (paths are already there)
- Example plugin package (`packages/plugin-rating`) wired into the builder palette
- Builder component tests with Testing Library
- Separate demo site route that renders configs with the renderer alone, to show bundle size difference
- Reference-check field names inside transition `when` conditions in the validator
- Run the agent eval and publish the results table
- CI workflow (typecheck + test) and Vercel deploy
