"""Grounded Gemini Interactions API summary generator with deterministic fallback.

Adapted from AI_analysis/ai-analysis/app/{gemini_client.py,fallback.py,config.py}
to integrate directly with backend/fastapi-analytics without package collisions
or extra runtime dependencies.
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Tuple

DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen"
DEFAULT_GEMINI_TIMEOUT_SECONDS = 15.0
GEMINI_INTERACTIONS_ENDPOINT = (
    "https://generativelanguage.googleapis.com/v1beta/interactions"
)
GEMINI_MAX_RETRIES = 2

DECISION_SUPPORT_DISCLAIMER = (
    "This report provides automated fitness monitoring and decision-support "
    "insights based solely on verified input data. It does not diagnose "
    "medical conditions and does not modify workout or nutrition plans. "
    "The trainer makes all final decisions."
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


@dataclass(frozen=True)
class GeminiSettings:
    api_key: Optional[str]
    model: str
    timeout_seconds: float
    endpoint: str


def get_gemini_settings() -> GeminiSettings:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip() or None
    model = os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    endpoint = (
        os.environ.get("GEMINI_ENDPOINT", GEMINI_INTERACTIONS_ENDPOINT).strip()
        or GEMINI_INTERACTIONS_ENDPOINT
    )
    raw_timeout = os.environ.get("GEMINI_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_TIMEOUT_SECONDS))
    try:
        timeout = max(1.0, float(raw_timeout))
    except ValueError:
        timeout = DEFAULT_GEMINI_TIMEOUT_SECONDS
    return GeminiSettings(
        api_key=api_key,
        model=model,
        timeout_seconds=timeout,
        endpoint=endpoint,
    )


def _extract_interaction_text(payload: Dict[str, Any]) -> str:
    output_text = payload.get("output_text")
    if isinstance(output_text, str) and output_text.strip():
        return output_text.strip()

    steps = payload.get("steps")
    if isinstance(steps, list):
        collected: List[str] = []
        for step in steps:
            if not isinstance(step, dict) or step.get("type") != "model_output":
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


def build_deterministic_fallback(
    report: Dict[str, Any],
    fallback_reason: str = "gemini_unavailable",
) -> Dict[str, Any]:
    """Generate a grounded summary purely from verified Python analytics."""
    curr = report.get("adherence_metrics") or {}
    prev = report.get("previous_period_metrics") or {}
    trends = report.get("progress_trends") or {}
    missing = report.get("missing_data_indicators") or {}
    flags = report.get("review_flags") or []
    sufficiency = str(report.get("data_sufficiency") or "INSUFFICIENT")

    completed = int(curr.get("completed_workouts") or 0)
    eligible = int(curr.get("eligible_planned_workouts") or 0)
    missed = int(curr.get("confirmed_missed_workouts") or 0)
    excused = int(curr.get("excused_workouts") or 0)
    unreported = int(curr.get("unreported_workouts") or 0)
    curr_pct = curr.get("adherence_percentage")
    prev_pct = prev.get("adherence_percentage")

    main_findings: List[str] = [
        (
            f"Completed {completed} of {eligible} eligible workout(s)"
            + (f" ({curr_pct}% adherence)." if curr_pct is not None else ".")
        ),
        (
            f"Confirmed missed: {missed}; excused: {excused}; "
            f"unreported (kept separate from missed): {unreported}."
        ),
    ]
    if prev_pct is not None:
        main_findings.append(f"Previous period adherence was {prev_pct}%.")

    measurement_trends = trends.get("measurement_trends") or {}
    goal_evals = trends.get("goal_evaluations") or []
    if measurement_trends or goal_evals:
        parts: List[str] = []
        for m_type, m_data in measurement_trends.items():
            if not isinstance(m_data, dict):
                continue
            rate = m_data.get("weekly_rate")
            unit = m_data.get("unit", "")
            direction = m_data.get("direction", "stable")
            if rate is not None:
                parts.append(f"{m_type.lower()} is {direction} ({rate} {unit}/week)")
        for g in goal_evals:
            if not isinstance(g, dict):
                continue
            title = g.get("title") or g.get("goal_title") or "Goal"
            classification = g.get("status") or g.get("classification") or "tracked"
            parts.append(f"{title}: {classification}")
        progress_explanation = (
            " ".join(parts) + "."
            if parts
            else "Measurement trends and goal evaluations are recorded without medical conclusions."
        )
    else:
        progress_explanation = (
            "Insufficient body measurement or goal records to describe directional progress."
        )

    potential_issues = [
        f"[{flag.get('priority', 'LOW')}] {flag.get('category', 'REVIEW')}: {flag.get('explanation', '')}"
        for flag in flags
        if isinstance(flag, dict) and flag.get("explanation")
    ]
    follow_up_suggestions = list(report.get("suggested_trainer_actions") or [])
    if not follow_up_suggestions and potential_issues:
        follow_up_suggestions = [
            "Optional trainer review: inspect the flagged metrics before adjusting the plan."
        ]

    data_limitations = list(missing.get("data_quality_notes") or [])
    if missing.get("missing_measurements"):
        data_limitations.append("No body measurement records were available in this window.")
    if missing.get("missing_progress_updates"):
        data_limitations.append("No trainee progress feedback updates were recorded in this window.")
    if unreported > 0:
        data_limitations.append(
            f"{unreported} scheduled workout(s) remain unreported and are NOT classified as confirmed missed."
        )
    if sufficiency != "SUFFICIENT":
        data_limitations.append(f"Overall data sufficiency is {sufficiency}.")

    return {
        "overall_summary": str(report.get("trend_summary") or ""),
        "main_findings": main_findings,
        "progress_explanation": progress_explanation,
        "potential_issues": potential_issues,
        "follow_up_suggestions": follow_up_suggestions,
        "data_limitations": list(dict.fromkeys(data_limitations)),
        "provider": "deterministic_fallback",
        "model": None,
        "fallback_reason": fallback_reason,
        "disclaimer": DECISION_SUPPORT_DISCLAIMER,
    }


def _default_post_json(
    url: str, headers: Dict[str, str], body: Dict[str, Any], timeout_seconds: float
) -> Tuple[int, str]:
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
            return int(resp.status), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace") if err.fp else ""
        return int(err.code), raw


def generate_ai_summary(
    report: Dict[str, Any],
    settings: Optional[GeminiSettings] = None,
    transport: Optional[
        Callable[[str, Dict[str, str], Dict[str, Any], float], Tuple[int, str]]
    ] = None,
    max_retries: int = GEMINI_MAX_RETRIES,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> Dict[str, Any]:
    """Call Gemini Interactions API for grounded prose, falling back cleanly on error."""
    runtime = settings or get_gemini_settings()
    if not runtime.api_key:
        return build_deterministic_fallback(report, fallback_reason="missing_api_key")

    post_fn = transport or _default_post_json
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": runtime.api_key,
        "User-Agent": "pulsetrack-analytics/1.0",
    }
    prompt = (
        "Generate a structured trainer-facing fitness progress summary using ONLY "
        "the following verified Python analytics JSON. Do not invent numbers, do not "
        "treat unreported workouts as missed, and do not make medical conclusions.\n\n"
        f"{json.dumps(report, indent=2, default=str)}"
    )
    body = {
        "model": runtime.model,
        "input": prompt,
        "system_instruction": GEMINI_SYSTEM_INSTRUCTION,
        "store": False,
        "response_format": {
            "type": "text",
            "mime_type": "application/json",
            "schema": GEMINI_RESPONSE_JSON_SCHEMA,
        },
    }

    last_reason = "request_error"
    for attempt in range(max(0, int(max_retries)) + 1):
        try:
            status_code, raw_body = post_fn(
                runtime.endpoint, headers, body, runtime.timeout_seconds
            )
        except TimeoutError:
            last_reason = "timeout"
            if attempt < max_retries:
                sleep_fn(0.25 * (2**attempt))
                continue
            return build_deterministic_fallback(report, fallback_reason=last_reason)
        except (urllib.error.URLError, OSError):
            last_reason = "request_error"
            if attempt < max_retries:
                sleep_fn(0.25 * (2**attempt))
                continue
            return build_deterministic_fallback(report, fallback_reason=last_reason)

        if status_code in _RETRYABLE_STATUS_CODES:
            last_reason = "http_error"
            if attempt < max_retries:
                sleep_fn(0.25 * (2**attempt))
                continue
            return build_deterministic_fallback(report, fallback_reason=last_reason)

        if status_code >= 400:
            return build_deterministic_fallback(report, fallback_reason="http_error")

        try:
            response_payload = json.loads(raw_body)
        except ValueError:
            return build_deterministic_fallback(report, fallback_reason="invalid_json")

        if not isinstance(response_payload, dict):
            return build_deterministic_fallback(report, fallback_reason="invalid_json")

        raw_text = _extract_interaction_text(response_payload)
        if not raw_text:
            return build_deterministic_fallback(report, fallback_reason="empty_response")

        parsed = _parse_structured_summary(raw_text)
        if parsed is None:
            return build_deterministic_fallback(report, fallback_reason="invalid_json")

        return {
            **parsed,
            "provider": "gemini",
            "model": runtime.model,
            "fallback_reason": None,
            "disclaimer": DECISION_SUPPORT_DISCLAIMER,
        }

    return build_deterministic_fallback(report, fallback_reason=last_reason)
