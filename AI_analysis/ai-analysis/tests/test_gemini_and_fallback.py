"""Unit tests for Gemini Interactions API client and deterministic fallback."""

from __future__ import annotations

import json

import httpx

from app.gemini_client import GeminiSummaryGenerator
from app.schemas import (
    DataQualityAnalytics,
    DataSufficiencyAnalytics,
    FitnessProgressAnalytics,
    OverallTrend,
    PeriodWindowMetrics,
    ReportingConsistency,
    SufficiencyLevel,
    SummaryProvider,
    WorkoutAdherenceAnalytics,
)


def _sample_analytics():
    win = PeriodWindowMetrics(
        start_date="2026-12-08", end_date="2026-12-14", period_days=7,
        total_scheduled=4, total_eligible=4, completed_workouts=3,
        confirmed_missed_workouts=1, unreported_workouts=0,
        cancelled_excluded=0, excused_excluded=0, future_excluded=0, adherence_pct=75.0,
    )
    workout = WorkoutAdherenceAnalytics(
        analysis_end_date="2026-12-14", comparison_period_days=7,
        current_period=win, previous_period=win,
        current_adherence_pct=75.0, previous_adherence_pct=75.0,
        adherence_change_pct_points=0.0,
        completed_workouts=3, confirmed_missed_workouts=1, unreported_workouts=0,
        cancelled_excluded=0, excused_excluded=0, future_excluded=0,
        total_eligible_workouts=4, weekly_pattern="stable", overall_trend=OverallTrend.STABLE,
    )
    progress = FitnessProgressAnalytics(total_valid_measurements_in_period=3)
    dq = DataQualityAnalytics(
        sufficiency=DataSufficiencyAnalytics(level=SufficiencyLevel.SUFFICIENT, reasons=["OK"]),
        validation_warnings=[],
        missing_information=[],
        reporting_consistency=ReportingConsistency(),
    )
    return {"workout_analytics": workout.model_dump(mode="json")}, workout, progress, dq, []


def test_gemini_success_with_gemini_4_hydrogen() -> None:
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["body"] = json.loads(request.content.decode("utf-8"))
        summary_json = json.dumps({
            "overall_summary": "Verified workout adherence remained stable at 75.0%.",
            "main_findings": ["3 completed and 1 confirmed missed out of 4 eligible workouts."],
            "progress_explanation": "Three valid measurements were recorded during the period.",
            "potential_issues": [],
            "follow_up_suggestions": ["Maintain regular trainer check-ins."],
            "data_limitations": [],
        })
        return httpx.Response(200, json={"output_text": summary_json})

    payload, workout, progress, dq, flags = _sample_analytics()
    gen = GeminiSummaryGenerator(
        api_key="test-key",
        model="gemini-4-hydrogen",
        transport=httpx.MockTransport(handler),
        max_retries=0,
        sleep_fn=lambda _: None,
    )
    result = gen.generate_summary(payload, workout, progress, dq, flags)
    assert result.provider == SummaryProvider.GEMINI
    assert result.model == "gemini-4-hydrogen"
    assert result.fallback_reason is None
    assert captured["body"]["model"] == "gemini-4-hydrogen"
    assert captured["body"]["store"] is False
    assert "75.0%" in result.overall_summary


def test_gemini_missing_key_triggers_fallback() -> None:
    payload, workout, progress, dq, flags = _sample_analytics()
    gen = GeminiSummaryGenerator(api_key=None)
    result = gen.generate_summary(payload, workout, progress, dq, flags)
    assert result.provider == SummaryProvider.FALLBACK
    assert result.model is None
    assert result.fallback_reason == "missing_api_key"
    assert "75.0%" in result.overall_summary


def test_gemini_empty_response_triggers_fallback() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"output_text": "   ", "steps": []})

    payload, workout, progress, dq, flags = _sample_analytics()
    gen = GeminiSummaryGenerator(
        api_key="test-key", transport=httpx.MockTransport(handler), max_retries=0, sleep_fn=lambda _: None
    )
    result = gen.generate_summary(payload, workout, progress, dq, flags)
    assert result.provider == SummaryProvider.FALLBACK
    assert result.fallback_reason == "empty_response"


def test_gemini_timeout_triggers_fallback() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("Request timed out")

    payload, workout, progress, dq, flags = _sample_analytics()
    gen = GeminiSummaryGenerator(
        api_key="test-key", transport=httpx.MockTransport(handler), max_retries=1, sleep_fn=lambda _: None
    )
    result = gen.generate_summary(payload, workout, progress, dq, flags)
    assert result.provider == SummaryProvider.FALLBACK
    assert result.fallback_reason == "timeout"


def test_gemini_http_error_triggers_fallback() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "Service unavailable"})

    payload, workout, progress, dq, flags = _sample_analytics()
    gen = GeminiSummaryGenerator(
        api_key="test-key", transport=httpx.MockTransport(handler), max_retries=1, sleep_fn=lambda _: None
    )
    result = gen.generate_summary(payload, workout, progress, dq, flags)
    assert result.provider == SummaryProvider.FALLBACK
    assert result.fallback_reason == "http_error"


def test_gemini_malformed_json_triggers_fallback() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"output_text": "not valid json {{"})

    payload, workout, progress, dq, flags = _sample_analytics()
    gen = GeminiSummaryGenerator(
        api_key="test-key", transport=httpx.MockTransport(handler), max_retries=0, sleep_fn=lambda _: None
    )
    result = gen.generate_summary(payload, workout, progress, dq, flags)
    assert result.provider == SummaryProvider.FALLBACK
    assert result.fallback_reason == "invalid_json"
