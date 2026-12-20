"""Deterministic checks for eval cases.

Schema validity is necessary but not enough: a valid config can still ignore half of
what was asked. Each case lists the parts of the request that must show up in the
config, and these checks look for them structurally rather than asking another model.
A keyword such as "pan|tax" matches when any alternative appears in a field's id or label.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

Config = dict[str, Any]


def _alts(spec: str) -> list[str]:
    return [a.strip().lower() for a in spec.split("|") if a.strip()]


def fields(cfg: Config) -> Iterator[dict[str, Any]]:
    for state in (cfg.get("states") or {}).values():
        yield from ((state or {}).get("form") or {}).get("fields") or []


def _matches(field: dict[str, Any], keyword: str) -> bool:
    hay = f"{field.get('id', '')} {field.get('label', '')}".lower().replace("_", "").replace("-", "")
    hay_spaced = f"{field.get('id', '')} {field.get('label', '')}".lower()
    return any(a.replace("-", "").replace(" ", "") in hay.replace(" ", "") or a in hay_spaced for a in _alts(keyword))


def _rules(field: dict[str, Any]) -> list[dict[str, Any]]:
    return field.get("validation") or []


def _transitions(cfg: Config) -> list[dict[str, Any]]:
    return cfg.get("transitions") or []


def _conditions(cfg: Config) -> Iterator[dict[str, Any]]:
    for f in fields(cfg):
        if f.get("visibleWhen"):
            yield f["visibleWhen"]
    for t in _transitions(cfg):
        if t.get("when"):
            yield t["when"]


def _walk(cond: Any) -> Iterator[dict[str, Any]]:
    if isinstance(cond, dict):
        yield cond
        for key in ("all", "any"):
            for c in cond.get(key) or []:
                yield from _walk(c)
        if "cond" in cond:
            yield from _walk(cond["cond"])


def _states(cfg: Config) -> dict[str, Any]:
    return cfg.get("states") or {}


def _actions(cfg: Config) -> Iterator[dict[str, Any]]:
    for t in _transitions(cfg):
        yield from t.get("actions") or []


# Each check takes (config, expected value, assumptions) and returns (passed, detail).
CheckFn = Callable[[Config, Any, list[str]], tuple[bool, str]]


def _field_types(cfg: Config, expected: list[str], _: list[str]) -> tuple[bool, str]:
    present = {f.get("type") for f in fields(cfg)}
    missing = [spec for spec in expected if not any(a in present for a in _alts(spec))]
    return not missing, f"missing field types: {missing}" if missing else "ok"


def _field_like(cfg: Config, expected: list[str], _: list[str]) -> tuple[bool, str]:
    missing = [k for k in expected if not any(_matches(f, k) for f in fields(cfg))]
    return not missing, f"no field for: {missing}" if missing else "ok"


def _pattern_for(cfg: Config, expected: list[str], _: list[str]) -> tuple[bool, str]:
    missing = [
        k for k in expected
        if not any(_matches(f, k) and any(r.get("kind") == "pattern" for r in _rules(f)) for f in fields(cfg))
    ]
    return not missing, f"no pattern rule for: {missing}" if missing else "ok"


def _number_range_for(cfg: Config, expected: list[str], _: list[str]) -> tuple[bool, str]:
    missing = [
        k for k in expected
        if not any(_matches(f, k) and any(r.get("kind") in ("min", "max") for r in _rules(f)) for f in fields(cfg))
    ]
    return not missing, f"no min/max rule for: {missing}" if missing else "ok"


def _count(name: str, getter: Callable[[Config, list[str]], int]) -> CheckFn:
    def check(cfg: Config, minimum: int, assumptions: list[str]) -> tuple[bool, str]:
        n = getter(cfg, assumptions)
        return n >= minimum, f"{name} = {n}, need at least {minimum}"
    return check


def _flag(name: str, test: Callable[[Config], bool]) -> CheckFn:
    def check(cfg: Config, expected: bool, _: list[str]) -> tuple[bool, str]:
        got = test(cfg)
        return got == expected, f"{name}: expected {expected}, got {got}"
    return check


def _has_conditional_transition(cfg: Config) -> bool:
    return any(t.get("when") for t in _transitions(cfg) if t.get("trigger") == "submit")


CHECKS: dict[str, CheckFn] = {
    "field_types": _field_types,
    "field_like": _field_like,
    "pattern_for": _pattern_for,
    "number_range_for": _number_range_for,
    "states_min": _count("states", lambda c, _: len(_states(c))),
    "terminal_min": _count("terminal states", lambda c, _: sum(1 for s in _states(c).values() if (s or {}).get("terminal"))),
    "required_min": _count("required fields", lambda c, _: sum(1 for f in fields(c) if any(r.get("kind") == "required" for r in _rules(f)))),
    "fields_min": _count("fields", lambda c, _: sum(1 for _f in fields(c))),
    "data_source_count_min": _count("data sources", lambda c, _: len(c.get("dataSources") or {})),
    "assumptions_min": _count("assumptions", lambda _c, a: len(a)),
    "conditional_transition": _flag("conditional submit transition", _has_conditional_transition),
    "visible_when": _flag("visibleWhen used", lambda c: any(f.get("visibleWhen") for f in fields(c))),
    "visible_when_or_branch": _flag(
        "visibleWhen or conditional branch",
        lambda c: any(f.get("visibleWhen") for f in fields(c)) or _has_conditional_transition(c),
    ),
    "back_transition": _flag("back transition", lambda c: any(t.get("trigger") == "back" for t in _transitions(c))),
    "data_source": _flag("data source used by a field", lambda c: any("source" in (f.get("options") or {}) for f in fields(c))),
    "depends_on": _flag("dependsOn used", lambda c: any((f.get("options") or {}).get("dependsOn") for f in fields(c))),
    "uses_template": _flag(
        "data source URL uses {{values.*}}",
        lambda c: any("{{values." in (d or {}).get("url", "") for d in (c.get("dataSources") or {}).values()),
    ),
    "emit_action": _flag("emit action", lambda c: any(a.get("type") == "emit" for a in _actions(c))),
    "set_value_action": _flag("setValue action", lambda c: any(a.get("type") == "setValue" for a in _actions(c))),
    "min_length_rule": _flag("minLength rule", lambda c: any(r.get("kind") == "minLength" for f in fields(c) for r in _rules(f))),
    "help_text": _flag("helpText used", lambda c: any(f.get("helpText") for f in fields(c))),
}


def _data_source_url_contains(cfg: Config, needle: str, _: list[str]) -> tuple[bool, str]:
    urls = [(d or {}).get("url", "") for d in (cfg.get("dataSources") or {}).values()]
    return any(needle in u for u in urls), f"data source URLs: {urls}"


def _visible_when_op(cfg: Config, op: str, _: list[str]) -> tuple[bool, str]:
    ops = {c.get("op") for f in fields(cfg) if f.get("visibleWhen") for c in _walk(f["visibleWhen"])}
    return op in ops, f"visibleWhen ops: {sorted(o for o in ops if o)}"


CHECKS["data_source_url_contains"] = _data_source_url_contains
CHECKS["visible_when_op"] = _visible_when_op


def run_checks(cfg: Config, expected: dict[str, Any], assumptions: list[str]) -> dict[str, tuple[bool, str]]:
    results: dict[str, tuple[bool, str]] = {}
    for name, value in expected.items():
        if name not in CHECKS:
            raise KeyError(f"Unknown check {name!r}")
        results[name] = CHECKS[name](cfg, value, assumptions)
    return results
