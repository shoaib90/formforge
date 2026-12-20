"""Bridge to the TypeScript validator in packages/schema.

The agent never re-implements the schema rules in Python. Every config it returns has
been checked by the same validateConfig() the builder and renderer use, so the two can
never drift apart.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(os.environ.get("FORMFORGE_ROOT", Path(__file__).resolve().parents[2]))
CLI = REPO_ROOT / "packages" / "schema" / "cli" / "validate.ts"
HOOK = REPO_ROOT / "packages" / "schema" / "cli" / "resolve-ts.mjs"


@dataclass(frozen=True)
class SchemaIssue:
    path: str
    message: str
    severity: str  # "error" | "warning"

    def describe(self) -> str:
        where = self.path or "(root)"
        return f"[{self.severity}] {where}: {self.message}"


class ValidatorError(RuntimeError):
    """The validator itself could not run (Node missing, bad input)."""


class Validator:
    def __init__(self, node: str | None = None, timeout_s: float = 20.0) -> None:
        self.node = node or shutil.which("node") or "node"
        self.timeout_s = timeout_s
        if not CLI.exists():
            raise ValidatorError(f"Validator CLI not found at {CLI}. Set FORMFORGE_ROOT to the repo root.")

    def validate(self, config: object, extra_field_types: list[str] | None = None) -> list[SchemaIssue]:
        payload = json.dumps({"config": config, "extraFieldTypes": extra_field_types or []})
        try:
            proc = subprocess.run(
                [self.node, "--experimental-strip-types", "--no-warnings", "--import", HOOK.as_uri(), str(CLI)],
                input=payload,
                capture_output=True,
                text=True,
                timeout=self.timeout_s,
                check=False,
            )
        except FileNotFoundError as exc:
            raise ValidatorError("Node.js 22.6+ is required to run the FormForge validator") from exc
        except subprocess.TimeoutExpired as exc:
            raise ValidatorError("The FormForge validator timed out") from exc
        if proc.returncode != 0:
            raise ValidatorError(proc.stderr.strip() or f"Validator exited with {proc.returncode}")
        data = json.loads(proc.stdout)
        return [SchemaIssue(i["path"], i["message"], i["severity"]) for i in data["issues"]]


def errors_only(issues: list[SchemaIssue]) -> list[SchemaIssue]:
    return [i for i in issues if i.severity == "error"]
