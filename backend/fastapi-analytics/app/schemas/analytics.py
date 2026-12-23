"""Pydantic schemas for the PulseTrack FastAPI analytics endpoints."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class AnalyzeProgressRequest(BaseModel):
    """Flexible payload schema matching the frontend /analyze/progress handoff."""

    model_config = ConfigDict(extra="allow")


class RoleAssistantRequest(BaseModel):
    """Flexible payload schema matching the frontend /analyze/assistant handoff."""

    model_config = ConfigDict(extra="allow")
