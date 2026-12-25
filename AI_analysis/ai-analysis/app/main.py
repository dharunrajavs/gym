"""FastAPI service exposing the standalone AI fitness analysis engine."""

from __future__ import annotations

from typing import Any, Dict

from fastapi import FastAPI

from app.config import ENGINE_TITLE, ENGINE_VERSION, RuntimeSettings
from app.engine import run_analysis
from app.schemas import AnalysisReport, AnalysisRequest

app = FastAPI(
    title=ENGINE_TITLE,
    version=ENGINE_VERSION,
    description=(
        "Standalone Hybrid AI analysis engine combining deterministic Python analytics, "
        "OLS linear regression, explainable rule-based review flags, Google Gemini "
        "(gemini-4-hydrogen) summarization, and deterministic fallback reporting."
    ),
)


@app.get("/health")
def health_check() -> Dict[str, Any]:
    """Return service status and Gemini configuration state (never exposes secrets)."""
    settings = RuntimeSettings.from_env()
    return {
        "status": "ok",
        "title": ENGINE_TITLE,
        "version": ENGINE_VERSION,
        "gemini_model": settings.gemini_model,
        "gemini_api_key_configured": settings.gemini_api_key is not None,
        "default_adherence_drop_threshold_pct": settings.default_adherence_drop_threshold_pct,
    }


@app.get("/contracts")
def get_api_contracts() -> Dict[str, Any]:
    """Expose JSON Schemas for AnalysisRequest and AnalysisReport for platform integration."""
    return {
        "request_schema": AnalysisRequest.model_json_schema(),
        "response_schema": AnalysisReport.model_json_schema(),
    }


@app.post("/analyze", response_model=AnalysisReport)
def analyze_trainee_progress(request: AnalysisRequest) -> AnalysisReport:
    """Execute the full hybrid AI fitness progress & trainer follow-up analysis."""
    return run_analysis(request)
