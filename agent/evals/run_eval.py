"""Run the eval set against the live model and write a report.

    python -m evals.run_eval                 # all 30 cases
    python -m evals.run_eval --limit 5       # a quick smoke run
    python -m evals.run_eval --case kyc-basic

This calls the Claude API, so it costs money: an estimated 5 to 15 US cents a case at the
default settings, so a few dollars for the full set. Results land in evals/results/.
A case passes when the final config has no validator errors and every check passes.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from formforge_agent.generator import GenerationError, Generator

from .checks import run_checks

HERE = Path(__file__).parent


def run_case(gen: Generator, case: dict[str, Any]) -> dict[str, Any]:
    try:
        result = gen.generate(case["request"], case.get("extra_field_types"))
    except GenerationError as exc:
        return {"id": case["id"], "passed": False, "valid": False, "error": str(exc), "checks": {}}
    checks = run_checks(result.config or {}, case["checks"], result.assumptions) if result.config else {}
    passed = result.valid and all(ok for ok, _ in checks.values())
    return {
        "id": case["id"],
        "passed": passed,
        "valid": result.valid,
        "valid_first_try": bool(result.attempts) and not result.attempts[0].errors and result.attempts[0].parsed,
        "attempts": len(result.attempts),
        "seconds": result.seconds,
        "cost_usd": result.cost_usd,
        "usage": result.usage.__dict__,
        "checks": {k: {"ok": ok, "detail": d} for k, (ok, d) in checks.items()},
        "assumptions": result.assumptions,
        "remaining_issues": [i.describe() for i in result.issues],
        "config": result.config,
    }


def summarize(rows: list[dict[str, Any]], args: argparse.Namespace) -> dict[str, Any]:
    n = len(rows)
    ran = [r for r in rows if "error" not in r]
    failing_checks: dict[str, int] = {}
    for r in rows:
        for name, c in r.get("checks", {}).items():
            if not c["ok"]:
                failing_checks[name] = failing_checks.get(name, 0) + 1
    return {
        "cases": n,
        "passed": sum(r["passed"] for r in rows),
        "pass_rate": round(sum(r["passed"] for r in rows) / n, 3) if n else 0,
        "valid_rate": round(sum(r["valid"] for r in rows) / n, 3) if n else 0,
        "valid_first_try_rate": round(sum(r.get("valid_first_try", False) for r in rows) / n, 3) if n else 0,
        "mean_attempts": round(statistics.mean(r["attempts"] for r in ran), 2) if ran else None,
        "median_seconds": round(statistics.median(r["seconds"] for r in ran), 1) if ran else None,
        "total_cost_usd": round(sum(r.get("cost_usd") or 0 for r in rows), 4),
        "failing_checks": dict(sorted(failing_checks.items(), key=lambda kv: -kv[1])),
        "model": args.model,
        "effort": args.effort,
        "max_attempts": args.max_attempts,
    }


def markdown(summary: dict[str, Any], rows: list[dict[str, Any]]) -> str:
    lines = [
        f"# FormForge agent eval, {summary['model']} at {summary['effort']} effort",
        "",
        f"- Passed: {summary['passed']} of {summary['cases']} ({summary['pass_rate']:.0%})",
        f"- Valid config: {summary['valid_rate']:.0%}, valid on the first try: {summary['valid_first_try_rate']:.0%}",
        f"- Mean attempts: {summary['mean_attempts']}, median time: {summary['median_seconds']} s",
        f"- Total cost: ${summary['total_cost_usd']}",
        "",
        "| Case | Result | Attempts | Failed checks |",
        "| --- | --- | --- | --- |",
    ]
    for r in rows:
        failed = ", ".join(k for k, c in r.get("checks", {}).items() if not c["ok"]) or r.get("error", "")
        lines.append(f"| {r['id']} | {'pass' if r['passed'] else 'fail'} | {r.get('attempts', '-')} | {failed} |")
    return "\n".join(lines) + "\n"


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--limit", type=int)
    p.add_argument("--case", action="append", help="Run only this case id (repeatable)")
    p.add_argument("--model", default="claude-opus-5-5")
    p.add_argument("--effort", default="medium", choices=["low", "medium", "high", "xhigh", "max"])
    p.add_argument("--max-attempts", type=int, default=3)
    p.add_argument("--concurrency", type=int, default=4)
    args = p.parse_args()

    cases = json.loads((HERE / "cases.json").read_text())
    if args.case:
        cases = [c for c in cases if c["id"] in set(args.case)]
    if args.limit:
        cases = cases[: args.limit]
    if not cases:
        print("No cases selected", file=sys.stderr)
        return 2

    gen = Generator(model=args.model, effort=args.effort, max_attempts=args.max_attempts)
    print(f"Running {len(cases)} cases on {args.model} ({args.effort} effort)...")
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        rows = list(pool.map(lambda c: run_case(gen, c), cases))
    summary = summarize(rows, args)
    summary["wall_seconds"] = round(time.monotonic() - started, 1)

    out = HERE / "results"
    out.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    (out / f"{stamp}.json").write_text(json.dumps({"summary": summary, "cases": rows}, indent=2))
    (out / f"{stamp}.md").write_text(markdown(summary, rows))
    print(markdown(summary, rows))
    print(f"Saved evals/results/{stamp}.json and .md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
