"""Prompt text. The schema section is read from packages/schema/src/types.ts at
startup, so a schema change reaches the model without anyone editing this file."""

from __future__ import annotations

import json

from .validator import REPO_ROOT

TYPES_TS = REPO_ROOT / "packages" / "schema" / "src" / "types.ts"
EXAMPLE = REPO_ROOT / "examples" / "loan-application.json"

INSTRUCTIONS = """\
You design FormForge workflow configs. FormForge is a config-driven form and workflow \
engine: a builder app saves a JSON config, and a runtime renderer turns it into a live \
multi-step form. Ops and product teams describe what they need in plain English; you \
turn that into a config they can load without an engineer.

How a config runs:
- The renderer starts at initialState and shows that state's form.
- On submit it walks the transitions whose `from` is the current state and whose \
trigger is "submit", in array order, and takes the first one whose `when` passes \
(no `when` means it always passes). So put conditional transitions first and an \
unconditional fallback last.
- A state with `terminal: true` ends the workflow and needs no form.
- `visibleWhen` hides a field, and hidden fields skip validation.
- Options for select, multiselect and radio fields are either `static` or come from a \
named entry in `dataSources`. A data source URL can use {{values.fieldId}} and \
{{context.key}} placeholders, and `dependsOn` refetches options when those fields change.

Rules:
- Use only the ten built-in field types unless the request names extra types that are \
available.
- Field ids are camelCase and unique within a state. State and transition ids are \
kebab-case or camelCase and unique.
- Every state must be reachable from initialState, and every non-terminal state needs \
a way forward. Add a "back" transition where a user would reasonably expect one.
- Use validation rules for what the request implies (required fields, lengths, \
number ranges, formats such as PAN or IFSC as `pattern` rules).
- Data source URLs are relative API paths such as /api/branches. Never invent \
hostnames.
- Leave out `layout`; the builder lays out new configs itself.
- If the request leaves something open, choose a sensible default and list it under \
assumptions instead of asking.

Reply with one JSON object and nothing else, in this shape:
{"assumptions": ["..."], "config": { ...WorkflowConfig... }}
"""


def build_system_prompt() -> str:
    types_ts = TYPES_TS.read_text(encoding="utf-8")
    example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    example.pop("layout", None)
    return (
        INSTRUCTIONS
        + "\n<schema language=\"typescript\">\n"
        + types_ts
        + "\n</schema>\n\n<example request=\"A personal loan application: applicant details with "
        "state and city pickers, an income step, auto-approval for salaried applicants earning "
        "50,000 a month or more, manual review otherwise, and a rejection for under-18s.\">\n"
        + json.dumps({"assumptions": [], "config": example}, indent=2)
        + "\n</example>\n"
    )


def repair_message(problems: list[str]) -> str:
    lines = "\n".join(f"- {p}" for p in problems)
    return (
        "The FormForge validator rejected that config:\n"
        f"{lines}\n\n"
        "Fix every problem and reply with the complete corrected JSON object in the same "
        "shape, keeping everything else the request asked for."
    )
