"""FastAPI microservice entrypoint for standalone / Docker deployment."""
from __future__ import annotations

import os
from typing import Any, Dict

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from app.services.analysis_service import run_trainee_analysis
from app.services.role_assistant import run_role_assistant

app = FastAPI(
    title="CrimsonPulse AI Fitness Analytics Service",
    version="1.0.0",
)

_allowed_origins_env = os.environ.get(
    "AI_ALLOWED_ORIGINS",
    "http://127.0.0.1:5173,http://localhost:5173",
)
_allowed_origins = [origin.strip() for origin in _allowed_origins_env.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Service-Token"],
)


def verify_service_token(x_service_token: str = Header(default="")) -> None:
    expected = os.environ.get("AI_SERVICE_TOKEN", "")
    if expected and x_service_token != expected:
        raise HTTPException(status_code=401, detail="Unauthorized service token")


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok"}


@app.post("/analyze/progress", dependencies=[Depends(verify_service_token)])
def analyze_progress(payload: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return run_trainee_analysis(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/analyze/assistant", dependencies=[Depends(verify_service_token)])
def analyze_assistant(payload: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return run_role_assistant(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
