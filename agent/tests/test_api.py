from fastapi.testclient import TestClient
from formforge_agent import api


def test_validate_endpoint(loan_config):
    client = TestClient(api.app)
    ok = client.post("/validate", json={"config": loan_config}).json()
    assert ok["ok"] is True
    loan_config["initialState"] = "missing"
    bad = client.post("/validate", json={"config": loan_config}).json()
    assert bad["ok"] is False
    assert any(i["path"] == "initialState" for i in bad["issues"])


def test_healthz():
    assert TestClient(api.app).get("/healthz").json() == {"status": "ok"}
