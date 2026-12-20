"""Generate, validate, repair.

The loop is plain code rather than an open-ended agent: the model drafts a config, the
real FormForge validator checks it, and any errors go back to the model with their
paths until the config passes or the attempt budget runs out. Every run returns a log
of each attempt, token use and cost, so failures can be debugged and measured.
"""

from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import asdict, dataclass, field
from typing import Any

import anthropic

from .prompts import build_system_prompt, repair_message
from .validator import SchemaIssue, Validator, errors_only

log = logging.getLogger("formforge_agent")

DEFAULT_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"

# USD per million tokens, list prices as of Dec 2026. Used only for reporting.
PRICES = {
    "claude-opus-5-5": {"input": 4.0, "output": 20.0, "cache_write": 5.0, "cache_read": 0.20},
}


class GenerationError(RuntimeError):
    pass


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_creation_input_tokens: int = 0
    cache_read_input_tokens: int = 0

    def add(self, u: Any) -> None:
        self.input_tokens += getattr(u, "input_tokens", 0) or 0
        self.output_tokens += getattr(u, "output_tokens", 0) or 0
        self.cache_creation_input_tokens += getattr(u, "cache_creation_input_tokens", 0) or 0
        self.cache_read_input_tokens += getattr(u, "cache_read_input_tokens", 0) or 0

    def cost_usd(self, model: str) -> float | None:
        p = PRICES.get(model)
        if p is None:
            return None
        return round(
            (
                self.input_tokens * p["input"]
                + self.output_tokens * p["output"]
                + self.cache_creation_input_tokens * p["cache_write"]
                + self.cache_read_input_tokens * p["cache_read"]
            )
            / 1_000_000,
            5,
        )


@dataclass
class Attempt:
    number: int
    parsed: bool
    errors: list[str]
    warnings: list[str]
    seconds: float


@dataclass
class GenerationResult:
    request: str
    valid: bool
    config: dict[str, Any] | None
    assumptions: list[str]
    issues: list[SchemaIssue]
    attempts: list[Attempt]
    usage: Usage
    model: str
    seconds: float
    cost_usd: float | None = field(default=None)

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["issues"] = [asdict(i) for i in self.issues]
        return d


_FENCE = re.compile(r"```(?:json)?\s*(\{.*\})\s*```", re.DOTALL)


def extract_json(text: str) -> dict[str, Any]:
    """Read the reply's JSON object, tolerating a code fence or stray prose around it."""
    m = _FENCE.search(text)
    candidate = m.group(1) if m else text[text.find("{") : text.rfind("}") + 1]
    data = json.loads(candidate)
    if not isinstance(data, dict):
        raise ValueError("Reply is not a JSON object")
    return data


class Generator:
    def __init__(
        self,
        client: Any | None = None,
        validator: Validator | None = None,
        model: str = DEFAULT_MODEL,
        effort: str = "medium",
        max_attempts: int = 3,
        max_tokens: int = 16000,
    ) -> None:
        self.client = client or anthropic.Anthropic()
        self.validator = validator or Validator()
        self.model = model
        self.effort = effort
        self.max_attempts = max_attempts
        self.max_tokens = max_tokens
        # Stable across requests so the prompt cache can reuse it.
        self.system = [{"type": "text", "text": build_system_prompt(), "cache_control": {"type": "ephemeral"}}]

    def _call(self, messages: list[dict[str, Any]]) -> Any:
        return self.client.beta.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            system=self.system,
            messages=messages,
            output_config={"effort": self.effort},
            # If a safety classifier declines, the API retries on a fallback model
            # inside the same call instead of returning nothing.
            betas=[FALLBACK_BETA],
            fallbacks="default",
        )

    def generate(self, request: str, extra_field_types: list[str] | None = None) -> GenerationResult:
        started = time.monotonic()
        usage = Usage()
        attempts: list[Attempt] = []
        user_text = request.strip()
        if extra_field_types:
            user_text += "\n\nExtra field types available from plugins: " + ", ".join(extra_field_types)
        messages: list[dict[str, Any]] = [{"role": "user", "content": user_text}]

        config: dict[str, Any] | None = None
        assumptions: list[str] = []
        issues: list[SchemaIssue] = []

        for n in range(1, self.max_attempts + 1):
            t0 = time.monotonic()
            response = self._call(messages)
            usage.add(response.usage)
            if response.stop_reason == "refusal":
                raise GenerationError("The model declined this request")
            if response.stop_reason == "max_tokens":
                raise GenerationError("The reply hit the token limit before the config was complete")

            text = "".join(b.text for b in response.content if b.type == "text")
            # Keep the whole reply, thinking blocks included, so the next turn builds on it.
            messages.append({"role": "assistant", "content": response.content})

            try:
                reply = extract_json(text)
                config = reply.get("config") if isinstance(reply.get("config"), dict) else reply
                assumptions = [str(a) for a in reply.get("assumptions", [])] if "config" in reply else []
            except (ValueError, json.JSONDecodeError) as exc:
                attempts.append(Attempt(n, False, [f"Reply was not valid JSON: {exc}"], [], time.monotonic() - t0))
                messages.append({"role": "user", "content": repair_message([f"Reply was not valid JSON: {exc}"])})
                config = None
                continue

            issues = self.validator.validate(config, extra_field_types)
            errors = [i.describe() for i in errors_only(issues)]
            warnings = [i.describe() for i in issues if i.severity == "warning"]
            attempts.append(Attempt(n, True, errors, warnings, time.monotonic() - t0))
            if not errors:
                break
            messages.append({"role": "user", "content": repair_message(errors)})

        valid = config is not None and not errors_only(issues) and attempts[-1].parsed
        result = GenerationResult(
            request=request,
            valid=valid,
            config=config,
            assumptions=assumptions,
            issues=issues,
            attempts=attempts,
            usage=usage,
            model=self.model,
            seconds=round(time.monotonic() - started, 2),
            cost_usd=usage.cost_usd(self.model),
        )
        log.info(
            json.dumps(
                {
                    "event": "generate",
                    "valid": valid,
                    "attempts": len(attempts),
                    "errors_per_attempt": [len(a.errors) for a in attempts],
                    "seconds": result.seconds,
                    "input_tokens": usage.input_tokens,
                    "output_tokens": usage.output_tokens,
                    "cache_read_tokens": usage.cache_read_input_tokens,
                    "cost_usd": result.cost_usd,
                }
            )
        )
        return result
