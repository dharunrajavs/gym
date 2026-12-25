"""Integration tests for the 13-stage engine pipeline and FastAPI endpoints."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.engine import run_analysis
from app.gemini_client import GeminiSummaryGenerator
from app.main import app
from app.schemas import (
    AnalysisReport,
    AnalysisRequest,
    GoalClassification,
    OverallTrend,
    ReviewFlagCategory,
    SufficiencyLevel,
    SummaryProvider,
)


def test_full_pipeline_sample_request(sample_request: AnalysisRequest) -> None:
    report = run_analysis(sample_request, summary_generator=GeminiSummaryGenerator(api_key=None))
    assert isinstance(report, AnalysisReport)
    assert len(report.metadata.pipeline_stages_completed) == 12  # 11 gemini skipped -> 12 fallback
    assert report.workout_analytics.cancelled_excluded == 1
    assert report.workout_analytics.excused_excluded == 1
    assert report.workout_analytics.future_excluded == 1
    assert report.workout_analytics.unreported_workouts == 1
    assert report.workout_analytics.confirmed_missed_workouts == 2
    assert report.workout_analytics.overall_trend == OverallTrend.DECLINED
    assert report.data_quality_analytics.sufficiency.level == SufficiencyLevel.SUFFICIENT
    assert report.generative_ai_output.provider == SummaryProvider.FALLBACK

    goals_by_id = {g.goal_id: g for g in report.fitness_progress_analytics.goals}
    assert goals_by_id["G-WEIGHT"].classification == GoalClassification.ON_TRACK
    assert goals_by_id["G-WAIST"].classification == GoalClassification.STALLED

    flag_categories = {f.category for f in report.review_flags}
    assert ReviewFlagCategory.DECLINING_ADHERENCE in flag_categories
    assert ReviewFlagCategory.REPEATED_MISSED_WORKOUTS in flag_categories
    assert ReviewFlagCategory.GOAL_PROGRESS_REVIEW in flag_categories
    assert ReviewFlagCategory.DATA_QUALITY_WARNING in flag_categories


def test_empty_and_incomplete_datasets(minimal_request: AnalysisRequest) -> None:
    empty_report = run_analysis(
        AnalysisRequest(as_of_date="2026-12-14"),
        summary_generator=GeminiSummaryGenerator(api_key=None),
    )
    assert empty_report.data_quality_analytics.sufficiency.level == SufficiencyLevel.INSUFFICIENT
    assert empty_report.workout_analytics.overall_trend == OverallTrend.INSUFFICIENT_DATA
    assert empty_report.workout_analytics.current_adherence_pct is None
    assert empty_report.generative_ai_output.provider == SummaryProvider.FALLBACK

    minimal_report = run_analysis(
        minimal_request,
        summary_generator=GeminiSummaryGenerator(api_key=None),
    )
    assert minimal_report.data_quality_analytics.sufficiency.level == SufficiencyLevel.INSUFFICIENT
    assert minimal_report.workout_analytics.overall_trend == OverallTrend.INSUFFICIENT_DATA


def test_fastapi_endpoints(sample_request_dict: dict) -> None:
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "ok"
    assert body["gemini_model"] == "gemini-4-hydrogen"
    assert isinstance(body["gemini_api_key_configured"], bool)

    contracts = client.get("/contracts")
    assert contracts.status_code == 200
    assert "request_schema" in contracts.json()
    assert "response_schema" in contracts.json()

    resp = client.post("/analyze", json=sample_request_dict)
    assert resp.status_code == 200
    validated = AnalysisReport.model_validate(resp.json())
    assert validated.metadata.trainee_id == "trainee-demo-001"
