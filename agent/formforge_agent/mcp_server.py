"""MCP server, so Claude Desktop, Claude Code or any MCP client can draft and check
FormForge configs as tools.

    python -m formforge_agent.mcp_server            # stdio, for local clients
    python -m formforge_agent.mcp_server --http     # streamable HTTP on port 8001
"""

from __future__ import annotations

import json
import sys
from functools import lru_cache
from typing import Any

from mcp.server.mcpserver import MCPServer

from .generator import Generator
from .prompts import EXAMPLE
from .validator import Validator

server = MCPServer(
    name="formforge",
    instructions=(
        "Tools for FormForge workflow configs. Use generate_workflow to turn a plain-English "
        "description into a config, and validate_workflow to check a config you or the user "
        "edited. Both report validator issues with JSON paths."
    ),
)


@lru_cache(maxsize=1)
def _validator() -> Validator:
    return Validator()


@lru_cache(maxsize=1)
def _generator() -> Generator:
    return Generator(validator=_validator())


@server.tool(description="Draft a FormForge workflow config from a plain-English description and check it with the FormForge validator, repairing it up to three times.")
def generate_workflow(request: str, extra_field_types: list[str] | None = None) -> dict[str, Any]:
    result = _generator().generate(request, extra_field_types)
    return {
        "valid": result.valid,
        "config": result.config,
        "assumptions": result.assumptions,
        "issues": [i.describe() for i in result.issues],
        "attempts": len(result.attempts),
        "cost_usd": result.cost_usd,
    }


@server.tool(description="Check a FormForge workflow config with the real validator. Returns every error and warning with its JSON path.")
def validate_workflow(config: dict[str, Any], extra_field_types: list[str] | None = None) -> dict[str, Any]:
    issues = _validator().validate(config, extra_field_types)
    return {"ok": not any(i.severity == "error" for i in issues), "issues": [i.describe() for i in issues]}


@server.tool(description="Return the reference loan-application config, as an example of the format.")
def example_workflow() -> dict[str, Any]:
    return json.loads(EXAMPLE.read_text(encoding="utf-8"))


def main() -> None:
    if "--http" in sys.argv:
        server.run("streamable-http", port=8001)
    else:
        server.run("stdio")


if __name__ == "__main__":
    main()
