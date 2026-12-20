import asyncio

from formforge_agent.mcp_server import server


def test_tools_are_listed():
    names = {t.name for t in asyncio.run(server.list_tools())}
    assert names == {"generate_workflow", "validate_workflow", "example_workflow"}


def test_validate_tool_reports_errors(loan_config):
    loan_config["initialState"] = "missing"
    result = asyncio.run(server.call_tool("validate_workflow", {"config": loan_config}))
    assert "initialState" in str(result)
