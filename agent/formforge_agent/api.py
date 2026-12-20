"""HTTP service: POST /generate and POST /validate.

Run locally with:  uvicorn formforge_agent.api:app --port 8000
"""

from __future__ import annotations

import logging
import os
from functools import lru_cache
from typing import Any

import anthropic
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .generator import DEFAULT_MODEL, GenerationError, Generator
from .validator import Validator, ValidatorError

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(message)s")

app = FastAPI(title="FormForge agent", version="0.1.0")


class GenerateRequest(BaseModel):
    request: str = Field(min_length=10, max_length=4000, description="What the workflow should do, in plain English")
    extra_field_types: list[str] = Field(default_factory=list)


class ValidateRequest(BaseModel):
    config: dict[str, Any]
    extra_field_types: list[str] = Field(default_factory=list)


@lru_cache(maxsize=1)
def get_validator() -> Validator:
    return Validator()


@lru_cache(maxsize=1)
def get_generator() -> Generator:
    return Generator(
        validator=get_validator(),
        model=os.environ.get("FORMFORGE_MODEL", DEFAULT_MODEL),
        effort=os.environ.get("FORMFORGE_EFFORT", "medium"),
        max_attempts=int(os.environ.get("FORMFORGE_MAX_ATTEMPTS", "3")),
    )


@app.get("/healthz")
def healthz() -> dict[str, str]:
    get_validator()
    return {"status": "ok"}


@app.post("/validate")
def validate(body: ValidateRequest) -> dict[str, Any]:
    try:
        issues = get_validator().validate(body.config, body.extra_field_types)
    except ValidatorError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return {
        "ok": not any(i.severity == "error" for i in issues),
        "issues": [i.__dict__ for i in issues],
    }


@app.post("/generate")
def generate(body: GenerateRequest) -> dict[str, Any]:
    try:
        result = get_generator().generate(body.request, body.extra_field_types)
    except GenerationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except anthropic.RateLimitError as exc:
        raise HTTPException(status_code=429, detail="Model rate limit reached, try again shortly") from exc
    except anthropic.APIStatusError as exc:
        raise HTTPException(status_code=502, detail=f"Model API error: {exc.message}") from exc
    except anthropic.APIConnectionError as exc:
        raise HTTPException(status_code=503, detail="Could not reach the model API") from exc
    except ValidatorError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return result.to_dict()
