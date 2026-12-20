import json

import pytest
from conftest import FakeClient, reply
from formforge_agent.generator import GenerationError, Generator, extract_json


def answer(cfg, assumptions=()):
    return json.dumps({"assumptions": list(assumptions), "config": cfg})


def test_valid_first_try(loan_config):
    client = FakeClient([reply(answer(loan_config, ["Ages are in years"]))])
    result = Generator(client=client).generate("A loan application")
    assert result.valid
    assert len(result.attempts) == 1
    assert result.assumptions == ["Ages are in years"]
    req = client.requests[0]
    assert req["model"] == "claude-opus-5-5"
    assert req["fallbacks"] == "default"
    assert req["output_config"] == {"effort": "medium"}
    assert req["system"][0]["cache_control"] == {"type": "ephemeral"}


def test_repairs_using_validator_errors(loan_config):
    broken = json.loads(json.dumps(loan_config))
    broken["transitions"][0]["to"] = "nowhere"
    client = FakeClient([reply(answer(broken)), reply(answer(loan_config))])
    result = Generator(client=client).generate("A loan application")
    assert result.valid
    assert [bool(a.errors) for a in result.attempts] == [True, False]
    repair_turn = client.requests[1]["messages"][-1]["content"]
    assert "transitions.0.to" in repair_turn and "nowhere" in repair_turn
    # The assistant's whole reply, thinking block included, is carried into the next turn.
    assert client.requests[1]["messages"][1]["role"] == "assistant"
    assert client.requests[1]["messages"][1]["content"][0].type == "thinking"


def test_gives_up_after_max_attempts(loan_config):
    broken = json.loads(json.dumps(loan_config))
    broken["initialState"] = "missing"
    client = FakeClient([reply(answer(broken))] * 3)
    result = Generator(client=client, max_attempts=3).generate("A loan application")
    assert not result.valid
    assert len(result.attempts) == 3
    assert any("initialState" in i.path for i in result.issues)


def test_unparseable_reply_is_repaired(loan_config):
    client = FakeClient([reply("Sure! Here it is: {not json"), reply(answer(loan_config))])
    result = Generator(client=client).generate("A loan application")
    assert result.valid
    assert result.attempts[0].parsed is False


def test_tracks_usage_and_cost(loan_config):
    client = FakeClient([reply(answer(loan_config), input_tokens=1_000_000, output_tokens=0)])
    result = Generator(client=client).generate("A loan application")
    assert result.usage.input_tokens == 1_000_000
    assert result.cost_usd == 4.0


def test_refusal_raises(loan_config):
    client = FakeClient([reply("", stop_reason="refusal")])
    with pytest.raises(GenerationError):
        Generator(client=client).generate("A loan application")


def test_extract_json_handles_fences_and_prose():
    assert extract_json('Here you go:\n```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('prefix {"a": {"b": 2}} suffix') == {"a": {"b": 2}}
