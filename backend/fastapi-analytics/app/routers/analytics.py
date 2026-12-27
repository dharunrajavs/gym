"""FastAPI routers for PulseTrack fitness analytics and role assistant."""
from __future__ import annotations

import hmac
import os
from typing import Any, Dict

from fastapi import APIRouter, Depends, Header, HTTPException

from app.schemas.analytics import (
    AnalyzeProgressRequest,
    HealthResponse,
    RoleAssistantRequest,
)
from app.services.analysis_service import run_trainee_analysis
from app.services.gemini_explainer import get_gemini_settings
from app.services.role_assistant import run_role_assistant

router = APIRouter()


_LOCAL_ENVS = {"", "dev", "development", "local", "test"}


def verify_service_token(x_service_token: str = Header(default="")) -> None:
    """Enforce X-Service-Token when set, and fail closed outside local/dev/test envs."""
    app_env = (
        os.environ.get("APP_ENV")
        or os.environ.get("ENV")
        or "development"
    ).strip().lower()
    expected = os.environ.get("AI_SERVICE_TOKEN", "").strip()

    if not expected:
        if app_env not in _LOCAL_ENVS:
            raise HTTPException(
                status_code=503,
                detail="AI_SERVICE_TOKEN must be configured for non-local deployments.",
            )
        return

    if not hmac.compare_digest(x_service_token, expected):
        raise HTTPException(status_code=401, detail="Unauthorized service token")


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    settings = get_gemini_settings()
    return HealthResponse(
        status="ok",
        service="pulsetrack-analytics",
        gemini_model=settings.model,
        gemini_api_key_configured=settings.api_key is not None,
    )


@router.post("/analyze/progress", dependencies=[Depends(verify_service_token)])
def analyze_progress(payload: AnalyzeProgressRequest) -> Dict[str, Any]:
    try:
        return run_trainee_analysis(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/analyze/assistant", dependencies=[Depends(verify_service_token)])
def analyze_assistant(payload: RoleAssistantRequest) -> Dict[str, Any]:
    try:
        return run_role_assistant(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
