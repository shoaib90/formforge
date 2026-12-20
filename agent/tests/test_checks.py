import json

from conftest import AGENT
from evals.checks import CHECKS, run_checks


def test_every_case_uses_known_checks():
    cases = json.loads((AGENT / "evals" / "cases.json").read_text())
    assert len(cases) == 30
    assert len({c["id"] for c in cases}) == 30
    for case in cases:
        assert set(case["checks"]) <= set(CHECKS), case["id"]


def test_checks_on_reference_config(loan_config):
    results = run_checks(
        loan_config,
        {
            "field_types": ["select", "radio|checkbox"],
            "field_like": ["employer", "income"],
            "conditional_transition": True,
            "back_transition": True,
            "visible_when": True,
            "depends_on": True,
            "uses_template": True,
            "emit_action": True,
            "set_value_action": True,
            "terminal_min": 3,
            "visible_when_op": "eq",
            "number_range_for": ["age"],
        },
        [],
    )
    assert all(ok for ok, _ in results.values()), results


def test_checks_catch_missing_requirements(loan_config):
    results = run_checks(loan_config, {"pattern_for": ["pan"], "help_text": True, "states_min": 9}, [])
    assert not any(ok for ok, _ in results.values())
