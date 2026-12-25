"""Configuration constants, validation bounds, and environment settings."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Dict, Tuple

ENGINE_TITLE = "FITNESS PROGRESS & TRAINER FOLLOW-UP INTELLIGENCE"
ENGINE_VERSION = "1.0.0"

# Adherence threshold configuration (percentage points)
DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT: float = 15.0
MIN_ADHERENCE_DROP_THRESHOLD_PCT: float = 5.0
MAX_ADHERENCE_DROP_THRESHOLD_PCT: float = 50.0
MIN_COMPARISON_PERIOD_DAYS: int = 7

# Overall workout adherence trend thresholds (percentage points)
TREND_IMPROVED_THRESHOLD_PCT: float = 5.0
TREND_DECLINED_THRESHOLD_PCT: float = -5.0

# Workout duration software validation limits (minutes)
MIN_WORKOUT_DURATION_MINUTES: float = 0.0
MAX_WORKOUT_DURATION_MINUTES: float = 360.0

# Software data-quality limits (NOT medical reference ranges)
MEASUREMENT_BOUNDS: Dict[str, Tuple[float, float]] = {
    "weight": (30.0, 280.0),
    "waist": (40.0, 200.0),
    "chest": (50.0, 200.0),
    "body_fat": (3.0, 65.0),
    "resting_heart_rate": (32.0, 180.0),
}

MEASUREMENT_UNITS: Dict[str, str] = {
    "weight": "kg",
    "waist": "cm",
    "chest": "cm",
    "body_fat": "%",
    "resting_heart_rate": "bpm",
}

MEASUREMENT_ALIASES: Dict[str, str] = {
    "weight": "weight",
    "body_weight": "weight",
    "bodyweight": "weight",
    "waist": "waist",
    "waist_circumference": "waist",
    "chest": "chest",
    "chest_circumference": "chest",
    "body_fat": "body_fat",
    "bodyfat": "body_fat",
    "body_fat_pct": "body_fat",
    "body_fat_percentage": "body_fat",
    "resting_heart_rate": "resting_heart_rate",
    "resting_hr": "resting_heart_rate",
    "rhr": "resting_heart_rate",
    "heart_rate": "resting_heart_rate",
}

WORKOUT_STATUS_ALIASES: Dict[str, str] = {
    "COMPLETED": "COMPLETED",
    "COMPLETE": "COMPLETED",
    "DONE": "COMPLETED",
    "FINISHED": "COMPLETED",
    "MISSED": "MISSED",
    "SKIPPED": "MISSED",
    "NO_SHOW": "MISSED",
    "ABSENT": "MISSED",
    "CANCELLED": "CANCELLED",
    "CANCELED": "CANCELLED",
    "EXCUSED": "EXCUSED",
    "EXEMPT": "EXCUSED",
    "APPROVED_SKIP": "EXCUSED",
    "UNREPORTED": "UNREPORTED",
    "PENDING": "UNREPORTED",
    "OPEN": "UNREPORTED",
}

# Goal tracking bounds and classification thresholds
GOAL_PROGRESS_MIN_PCT: float = -50.0
GOAL_PROGRESS_MAX_PCT: float = 150.0
GOAL_ACHIEVED_THRESHOLD_PCT: float = 100.0
GOAL_DIVERGING_THRESHOLD: float = -0.5
GOAL_STALLED_DELTA_THRESHOLD: float = 0.2
GOAL_STALLED_MIN_MEASUREMENTS: int = 3

# Data sufficiency thresholds
INSUFFICIENT_MIN_ELIGIBLE_WORKOUTS: int = 2
INSUFFICIENT_MIN_MEASUREMENTS_NO_REPORTS: int = 2
PARTIAL_MIN_ELIGIBLE_WORKOUTS: int = 4
PARTIAL_UNREPORTED_RATIO_THRESHOLD: float = 0.40
PARTIAL_MIN_TOTAL_MEASUREMENTS: int = 2

# Review flag thresholds
DECLINING_ADHERENCE_HIGH_DROP_EXTRA_PCT: float = 10.0
DECLINING_ADHERENCE_HIGH_CURRENT_LT_PCT: float = 65.0
REPEATED_MISSED_MIN_MISSED: int = 2
REPEATED_MISSED_MIN_ELIGIBLE: int = 3
REPEATED_MISSED_HIGH_COUNT: int = 3
MISSING_REPORT_MIN_UNREPORTED: int = 2

# Gemini Interactions API defaults
DEFAULT_GEMINI_MODEL: str = "gemini-4-hydrogen"
DEFAULT_GEMINI_TIMEOUT_SECONDS: float = 15.0
GEMINI_INTERACTIONS_ENDPOINT: str = (
    "https://generativelanguage.googleapis.com/v1beta/interactions"
)
GEMINI_MAX_RETRIES: int = 2

DECISION_SUPPORT_DISCLAIMER: str = (
    "This report provides automated fitness monitoring and decision-support "
    "insights based solely on verified input data. It does not diagnose "
    "medical conditions and does not modify workout or nutrition plans. "
    "The trainer makes all final decisions."
)


def clamp_adherence_threshold(value: float | None) -> tuple[float, bool]:
    """Clamp adherence drop threshold into [5.0, 50.0] and report if clamped."""
    if value is None:
        return DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT, False
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT, True
    if numeric != numeric:  # NaN check
        return DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT, True
    clamped = max(
        MIN_ADHERENCE_DROP_THRESHOLD_PCT,
        min(MAX_ADHERENCE_DROP_THRESHOLD_PCT, numeric),
    )
    return clamped, clamped != numeric


@dataclass(frozen=True)
class RuntimeSettings:
    """Environment-backed runtime settings for the Gemini client and defaults."""

    gemini_api_key: str | None
    gemini_model: str
    gemini_timeout_seconds: float
    default_adherence_drop_threshold_pct: float

    @classmethod
    def from_env(cls) -> "RuntimeSettings":
        api_key = os.getenv("GEMINI_API_KEY", "").strip() or None
        model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL

        raw_timeout = os.getenv("GEMINI_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_TIMEOUT_SECONDS))
        try:
            timeout = max(1.0, float(raw_timeout))
        except ValueError:
            timeout = DEFAULT_GEMINI_TIMEOUT_SECONDS

        raw_threshold = os.getenv(
            "DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT",
            str(DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT),
        )
        try:
            threshold, _ = clamp_adherence_threshold(float(raw_threshold))
        except ValueError:
            threshold = DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT

        return cls(
            gemini_api_key=api_key,
            gemini_model=model,
            gemini_timeout_seconds=timeout,
            default_adherence_drop_threshold_pct=threshold,
        )
