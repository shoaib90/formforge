import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

AGENT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AGENT))
EXAMPLES = AGENT.parent / "examples"


def reply(text: str, stop_reason: str = "end_turn", input_tokens: int = 3000, output_tokens: int = 1500):
    return SimpleNamespace(
        content=[SimpleNamespace(type="thinking", thinking=""), SimpleNamespace(type="text", text=text)],
        stop_reason=stop_reason,
        usage=SimpleNamespace(
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cache_creation_input_tokens=0,
            cache_read_input_tokens=0,
        ),
    )


class FakeClient:
    """Stands in for anthropic.Anthropic: returns queued replies and records requests."""

    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        # Copy the messages list: the generator keeps appending to the same list.
        self.requests.append({**kwargs, "messages": list(kwargs["messages"])})
        return self.replies.pop(0)


@pytest.fixture
def loan_config():
    cfg = json.loads((EXAMPLES / "loan-application.json").read_text())
    cfg.pop("layout", None)
    return cfg
