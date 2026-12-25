"""Google Gemini Interactions API client (model: gemini-4-hydrogen) with strict grounding and fallback."""

from __future__ import annotations

import json
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import httpx

from app.config import (
    DECISION_SUPPORT_DISCLAIMER,
    DEFAULT_GEMINI_MODEL,
    DEFAULT_GEMINI_TIMEOUT_SECONDS,
    GEMINI_INTERACTIONS_ENDPOINT,
    GEMINI_MAX_RETRIES,
)
from app.fallback import generate_fallback_summary
from app.schemas import (
    AISummaryOutput,
    DataQualityAnalytics,
    FitnessProgressAnalytics,
    ReviewFlag,
    SummaryProvider,
    WorkoutAdherenceAnalytics,
)

GEMINI_SYSTEM_INSTRUCTION = """You are the natural-language explanation layer for the FITNESS PROGRESS & TRAINER FOLLOW-UP INTELLIGENCE system.

You receive verified, deterministic Python analytics results as JSON. Python performed all calculations, statistics, OLS regression, goal classifications, sufficiency checks, and rule-based review flags. Your sole job is to explain these verified results clearly for a human fitness trainer.

Strict rules you MUST follow:
1. Use ONLY the verified analytics supplied in the JSON input.
2. NEVER invent, alter, round differently, or extrapolate numbers, dates, percentages, measurements, or trainee feedback.
3. NEVER modify calculated adherence percentages, OLS rates, goal progress percentages, goal classifications, or review flag priorities.
4. NEVER classify UNREPORTED workouts as confirmed MISSED workouts. Explicitly distinguish unreported sessions from confirmed missed sessions whenever both are mentioned.
5. NEVER make medical diagnoses, clinical risk statements, or health conclusions based on body measurements.
6. NEVER independently modify workout plans, nutrition plans, or fitness goals.
7. Clearly separate observed facts (overall_summary, main_findings, progress_explanation, potential_issues, data_limitations) from trainer-reviewable follow-up suggestions (follow_up_suggestions).
8. Treat missing or insufficient data as an information gap, NOT as poor trainee performance.
9. Keep tone objective, concise, professional, and decision-support oriented. Remember: the trainer makes the final decision.
"""

GEMINI_RESPONSE_JSON_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "overall_summary": {
            "type": "string",
            "description": "Concise overall summary of verified workout adherence, trend, sufficiency, and review flags.",
        },
        "main_findings": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Key observed facts taken directly from the verified JSON analytics.",
        },
        "progress_explanation": {
            "type": "string",
            "description": "Plain-language explanation of body measurement OLS trends and fitness goal classifications without medical conclusions.",
        },
        "potential_issues": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Explanations of triggered review flags grounded strictly in their supporting evidence.",
        },
        "follow_up_suggestions": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Suggested trainer follow-up actions clearly framed as optional trainer-reviewed actions.",
        },
        "data_limitations": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Missing information, unreported workouts, validation warnings, or sufficiency limitations.",
        },
    },
    "required": [
        "overall_summary",
        "main_findings",
        "progress_explanation",
        "potential_issues",
        "follow_up_suggestions",
        "data_limitations",
    ],
}

_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


def _extract_interaction_text(payload: Dict[str, Any]) -> str:
    """Extract generated text from a Gemini Interactions API response body."""
    output_text = payload.get("output_text")
    if isinstance(output_text, str) and output_text.strip():
        return output_text.strip()

    steps = payload.get("steps")
    if isinstance(steps, list):
        collected: List[str] = []
        for step in steps:
            if not isinstance(step, dict):
                continue
            if step.get("type") != "model_output":
                continue
            content = step.get("content")
            if not isinstance(content, list):
                continue
            for block in content:
                if isinstance(block, dict) and block.get("type") == "text":
                    text = block.get("text")
                    if isinstance(text, str) and text:
                        collected.append(text)
        joined = "".join(collected).strip()
        if joined:
            return joined

    return ""


def _parse_structured_summary(raw_text: str) -> Optional[Dict[str, Any]]:
    """Safely parse and validate Gemini JSON summary output."""
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 3 and lines[-1].strip().startswith("```"):
            text = "\n".join(lines[1:-1]).strip()

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return None

    if not isinstance(data, dict):
        return None

    overall = data.get("overall_summary")
    progress_exp = data.get("progress_explanation")
    if not isinstance(overall, str) or not overall.strip():
        return None
    if not isinstance(progress_exp, str) or not progress_exp.strip():
        return None

    def _as_str_list(key: str) -> Optional[List[str]]:
        val = data.get(key)
        if not isinstance(val, list):
            return None
        return [str(item).strip() for item in val if str(item).strip()]

    main_findings = _as_str_list("main_findings")
    potential_issues = _as_str_list("potential_issues")
    follow_up_suggestions = _as_str_list("follow_up_suggestions")
    data_limitations = _as_str_list("data_limitations")

    if any(
        lst is None
        for lst in (main_findings, potential_issues, follow_up_suggestions, data_limitations)
    ):
        return None

    return {
        "overall_summary": overall.strip(),
        "main_findings": main_findings,
        "progress_explanation": progress_exp.strip(),
        "potential_issues": potential_issues,
        "follow_up_suggestions": follow_up_suggestions,
        "data_limitations": data_limitations,
    }


class GeminiSummaryGenerator:
    """Calls Gemini Interactions API (gemini-4-hydrogen) with automatic fallback."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: str = DEFAULT_GEMINI_MODEL,
        timeout_seconds: float = DEFAULT_GEMINI_TIMEOUT_SECONDS,
        endpoint: str = GEMINI_INTERACTIONS_ENDPOINT,
        max_retries: int = GEMINI_MAX_RETRIES,
        transport: Optional[httpx.BaseTransport] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.api_key = api_key.strip() if isinstance(api_key, str) and api_key.strip() else None
        self.model = model
        self.timeout_seconds = max(1.0, float(timeout_seconds))
        self.endpoint = endpoint
        self.max_retries = max(0, int(max_retries))
        self._transport = transport
        self._sleep_fn = sleep_fn

    def _build_request_body(self, verified_analytics_payload: Dict[str, Any]) -> Dict[str, Any]:
        analytics_json = json.dumps(verified_analytics_payload, indent=2, default=str)
        prompt = (
            "Generate a structured trainer-facing fitness progress summary using ONLY "
            "the following verified Python analytics JSON. Do not invent numbers, do not "
            "treat unreported workouts as missed, and do not make medical conclusions.\n\n"
            f"{analytics_json}"
        )
        return {
            "model": self.model,
            "input": prompt,
            "system_instruction": GEMINI_SYSTEM_INSTRUCTION,
            "store": False,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": GEMINI_RESPONSE_JSON_SCHEMA,
            },
        }

    def _call_gemini(
        self, verified_analytics_payload: Dict[str, Any]
    ) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
        """Attempt Gemini API call and return (parsed_summary_dict, failure_reason)."""
        if not self.api_key:
            return None, "missing_api_key"

        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.api_key,
            "User-Agent": "fitness-ai-analysis-engine/1.0",
        }
        body = self._build_request_body(verified_analytics_payload)

        last_reason = "request_error"
        for attempt in range(self.max_retries + 1):
            try:
                with httpx.Client(
                    timeout=self.timeout_seconds,
                    transport=self._transport,
                ) as client:
                    response = client.post(self.endpoint, headers=headers, json=body)
            except httpx.TimeoutException:
                last_reason = "timeout"
                if attempt < self.max_retries:
                    self._sleep_fn(0.25 * (2**attempt))
                    continue
                return None, last_reason
            except httpx.RequestError:
                last_reason = "request_error"
                if attempt < self.max_retries:
                    self._sleep_fn(0.25 * (2**attempt))
                    continue
                return None, last_reason

            if response.status_code in _RETRYABLE_STATUS_CODES:
                last_reason = "http_error"
                if attempt < self.max_retries:
                    self._sleep_fn(0.25 * (2**attempt))
                    continue
                return None, last_reason

            if response.status_code >= 400:
                return None, "http_error"

            try:
                response_payload = response.json()
            except ValueError:
                return None, "invalid_json"

            raw_text = _extract_interaction_text(response_payload)
            if not raw_text:
                return None, "empty_response"

            parsed = _parse_structured_summary(raw_text)
            if parsed is None:
                return None, "invalid_json"

            return parsed, None

        return None, last_reason

    def generate_summary(
        self,
        verified_analytics_payload: Dict[str, Any],
        workout_analytics: WorkoutAdherenceAnalytics,
        progress_analytics: FitnessProgressAnalytics,
        data_quality: DataQualityAnalytics,
        review_flags: List[ReviewFlag],
    ) -> AISummaryOutput:
        """Generate summary via Gemini, seamlessly falling back to deterministic Python on failure."""
        parsed, failure_reason = self._call_gemini(verified_analytics_payload)
        if parsed is not None:
            return AISummaryOutput(
                overall_summary=parsed["overall_summary"],
                main_findings=parsed["main_findings"],
                progress_explanation=parsed["progress_explanation"],
                potential_issues=parsed["potential_issues"],
                follow_up_suggestions=parsed["follow_up_suggestions"],
                data_limitations=parsed["data_limitations"],
                provider=SummaryProvider.GEMINI,
                model=self.model,
                fallback_reason=None,
                disclaimer=DECISION_SUPPORT_DISCLAIMER,
            )

        return generate_fallback_summary(
            workout_analytics=workout_analytics,
            progress_analytics=progress_analytics,
            data_quality=data_quality,
            review_flags=review_flags,
            fallback_reason=failure_reason or "gemini_unavailable",
        )
