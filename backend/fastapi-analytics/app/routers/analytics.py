"""FastAPI routers for PulseTrack fitness analytics and role assistant."""
from __future__ import annotations

import os
from typing import Any, Dict

from fastapi import APIRouter, Depends, Header, HTTPException

from app.schemas.analytics import (
    AnalyzeProgressRequest,
    HealthResponse,
    RoleAssistantRequest,
)
from app.services.analysis_service import run_trainee_analysis
from app.services.role_assistant import run_role_assistant

router = APIRouter()


def verify_service_token(x_service_token: str = Header(default="")) -> None:
    expected = os.environ.get("AI_SERVICE_TOKEN", "")
    if expected and x_service_token != expected:
        raise HTTPException(status_code=401, detail="Unauthorized service token")


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok")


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
