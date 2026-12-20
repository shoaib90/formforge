import json

from conftest import EXAMPLES
from formforge_agent.validator import Validator, errors_only


def test_examples_pass_the_real_validator():
    v = Validator()
    for path in EXAMPLES.glob("*.json"):
        assert errors_only(v.validate(json.loads(path.read_text()))) == [], path.name


def test_reports_errors_with_paths(loan_config):
    loan_config["transitions"][0]["to"] = "nowhere"
    loan_config["states"]["applicant"]["form"]["fields"][0]["type"] = "slider"
    issues = errors_only(Validator().validate(loan_config))
    paths = {i.path for i in issues}
    assert "transitions.0.to" in paths
    assert "states.applicant.form.fields.0.type" in paths


def test_plugin_field_types_are_accepted_when_declared(loan_config):
    loan_config["states"]["applicant"]["form"]["fields"][0]["type"] = "rating"
    assert errors_only(Validator().validate(loan_config))
    assert not errors_only(Validator().validate(loan_config, ["rating"]))
