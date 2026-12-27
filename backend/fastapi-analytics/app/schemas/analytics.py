"""Pydantic schemas for the PulseTrack FastAPI analytics endpoints."""
from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.utils.validation import parse_iso_date


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["pulsetrack-analytics"] = "pulsetrack-analytics"
    gemini_model: str
    gemini_api_key_configured: bool


class AnalyzeProgressRequest(BaseModel):
    """Validated payload schema for POST /analyze/progress."""

    model_config = ConfigDict(extra="ignore")

    trainee_id: str = Field(..., min_length=1)
    period_start: str = Field(..., min_length=10)
    period_end: str = Field(..., min_length=10)
    reference_today: Optional[str] = None
    adherence_drop_threshold_pct: Optional[float] = Field(default=15.0, ge=0.0, le=100.0)
    workout_schedule: List[Dict[str, Any]] = Field(default_factory=list)
    workout_logs: List[Dict[str, Any]] = Field(default_factory=list)
    fitness_goals: List[Dict[str, Any]] = Field(default_factory=list)
    measurement_history: List[Dict[str, Any]] = Field(default_factory=list)
    progress_feedback: List[Dict[str, Any]] = Field(default_factory=list)

    @field_validator("trainee_id")
    @classmethod
    def validate_trainee_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("trainee_id must be a non-empty string.")
        return cleaned

    @field_validator("period_start", "period_end")
    @classmethod
    def validate_required_date(cls, value: str) -> str:
        parsed = parse_iso_date(value)
        if parsed is None:
            raise ValueError("Expected an ISO date in YYYY-MM-DD format.")
        return parsed.isoformat()

    @field_validator("reference_today")
    @classmethod
    def validate_optional_date(cls, value: Optional[str]) -> Optional[str]:
        if value is None or not str(value).strip():
            return None
        parsed = parse_iso_date(value)
        if parsed is None:
            raise ValueError("reference_today must be an ISO date in YYYY-MM-DD format.")
        return parsed.isoformat()

    @model_validator(mode="after")
    def validate_period_order(self) -> "AnalyzeProgressRequest":
        start = parse_iso_date(self.period_start)
        end = parse_iso_date(self.period_end)
        if start is None or end is None or end < start:
            raise ValueError("period_end must be on or after period_start.")
        return self


class RoleAssistantRequest(BaseModel):
    """Flexible payload schema matching the frontend /analyze/assistant handoff."""

    model_config = ConfigDict(extra="allow")
