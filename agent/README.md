# FormForge agent

Describe a workflow in plain English, get back a FormForge config that the real
FormForge validator accepts.

> "Loan eligibility check. Students go straight to a 'not eligible' screen. Salaried
> people give employer and monthly salary; self-employed give business name and
> turnover."

becomes a multi-step config with conditional transitions, validation rules and end
screens, ready to load in the builder or the renderer.

## Why

In a config-driven platform, someone still has to write the config. Ops and product
teams know what the flow should do but not the schema, so every new flow waits on an
engineer. This service closes that gap: the person describes the flow, the agent drafts
the config, and the platform's own validator decides whether it is correct.

## How it works

```mermaid
flowchart LR
  U[Plain-English request] --> G[Claude drafts config<br/>+ assumptions]
  G --> V{FormForge validator<br/>packages/schema}
  V -- errors with JSON paths --> G
  V -- valid --> O[Config + assumptions<br/>+ attempt log, tokens, cost]
```

1. The system prompt carries the schema straight from `packages/schema/src/types.ts`
   and one reference config, so a schema change reaches the model without anyone
   editing a prompt. It is cached between requests.
2. Claude replies with the config and a list of assumptions it made where the request
   was open.
3. The config goes through `validateConfig()` from `packages/schema`, the same code the
   builder and renderer use, through a small Node bridge (`packages/schema/cli`). Python
   never re-implements the rules, so the two cannot drift apart.
4. Validator errors go back to Claude with their paths (`transitions.0.to: Unknown state
   "review"`), and it repairs the config. After three attempts the service returns the
   best config with the remaining issues instead of pretending it worked.
5. Every request logs one JSON line: attempts, errors per attempt, tokens, cost and time.

The loop is plain code, not an open-ended agent: the steps are fixed, so the model only
decides the content, which keeps runs cheap and predictable.

## Run it

Needs Python 3.11+ and Node 22.6+. No `npm install` is needed for the validator.

```bash
cd agent
uv venv && uv pip install -e ".[dev]"     # or: python -m venv .venv && pip install -e ".[dev]"
ant auth login   # or set ANTHROPIC_API_KEY

uvicorn formforge_agent.api:app --port 8000
curl -s localhost:8000/generate -H 'content-type: application/json' \
  -d '{"request": "KYC form with name, date of birth and PAN, then a thank-you screen"}'
```

Endpoints: `POST /generate`, `POST /validate` (no model call), `GET /healthz`.

### As an MCP server

Gives Claude Desktop, Claude Code or any MCP client three tools: `generate_workflow`,
`validate_workflow` and `example_workflow`.

```bash
claude mcp add formforge -- /path/to/agent/.venv/bin/python -m formforge_agent.mcp_server
```

`python -m formforge_agent.mcp_server --http` serves it over streamable HTTP on port 8001.

To see a generated config, open the builder (`pnpm --filter @formforge/builder dev`), press
**Paste JSON** and paste the agent's reply. The builder lays out the steps and lists any
issues.

## Evals

`evals/cases.json` holds 30 requests from lending, insurance, support and HR flows,
including a vague one, a Hinglish one and one that needs a plugin field type. Each case
lists what the request demands (a PAN pattern rule, a conditional branch, options that
refetch when another field changes), and `evals/checks.py` looks for those structurally
in the config. A case passes only when the config is valid and every check passes, so a
valid config that ignores half the request still fails.

```bash
python -m evals.run_eval --limit 5     # smoke run
python -m evals.run_eval               # full set, written to evals/results/
```

The full run calls the Claude API 30 to 90 times, so it costs a few dollars.

Results: no run recorded yet. The table below is filled from `evals/results/` after the
first run.

| Model | Effort | Pass rate | Valid first try | Mean attempts | Median time | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

## Tests

```bash
pytest
```

17 tests cover the validator bridge against every example config, the repair loop
(using a fake model client: valid first try, repair from validator errors, giving up,
unparseable replies, refusals, cost tracking), the eval checks, the HTTP API and the MCP
tools. They make no API calls.

## Deploy

`agent/Dockerfile` builds from the repo root and runs on Cloud Run, Render, Fly or any
container host. Set `ANTHROPIC_API_KEY` as a secret in the platform, never in the image.

```bash
docker build -f agent/Dockerfile -t formforge-agent .
docker run -p 8080:8080 -e ANTHROPIC_API_KEY formforge-agent
```

Settings: `FORMFORGE_MODEL` (default `claude-opus-5-5`), `FORMFORGE_EFFORT` (default
`medium`), `FORMFORGE_MAX_ATTEMPTS` (default 3).

## Design decisions

- **The platform's validator is the judge.** A second copy of the rules in Python, or
  JSON Schema, would drift. Calling the TypeScript validator costs a subprocess per
  check and keeps one source of truth.
- **Repair from errors, not retry from scratch.** The validator returns paths, so the
  model fixes the exact field instead of regenerating everything.
- **Assumptions are part of the answer.** Requests from ops teams leave gaps. Listing
  what the model decided lets a reviewer check those choices before shipping the flow.
- **Checks over model-graded evals.** Each requirement in a case is a structural check,
  so scores are cheap, repeatable and explainable.
- **Refusal fallback on.** If a safety classifier declines, the API retries on a
  fallback model inside the same call.

## Limits

- The validator checks structure and references, not intent. The evals cover intent for
  30 cases; a reviewer should still read the assumptions.
- Conditions inside transition `when` clauses are not reference-checked by the current
  validator, so a typo in a field name there passes. Worth adding to `packages/schema`.
