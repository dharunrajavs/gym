"""Shared pytest fixtures and request builders."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import pytest

from app.schemas import AnalysisRequest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples"


@pytest.fixture
def sample_request_dict() -> Dict[str, Any]:
    return json.loads((EXAMPLES_DIR / "sample_request.json").read_text(encoding="utf-8"))


@pytest.fixture
def sample_request(sample_request_dict: Dict[str, Any]) -> AnalysisRequest:
    return AnalysisRequest.model_validate(sample_request_dict)


@pytest.fixture
def minimal_request() -> AnalysisRequest:
    raw = json.loads((EXAMPLES_DIR / "sample_minimal_request.json").read_text(encoding="utf-8"))
    return AnalysisRequest.model_validate(raw)
