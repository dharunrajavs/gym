"""Unit tests for data sufficiency evaluation precedence."""

from __future__ import annotations

from app.schemas import (
    CleanProgressFeedback,
    FitnessProgressAnalytics,
    OverallTrend,
    PeriodWindowMetrics,
    SufficiencyLevel,
    WorkoutAdherenceAnalytics,
)
from app.sufficiency import evaluate_data_sufficiency


def _workout(eligible: int, completed: int, missed: int, unreported: int) -> WorkoutAdherenceAnalytics:
    win = PeriodWindowMetrics(
        start_date="2026-12-08",
        end_date="2026-12-14",
        period_days=7,
        total_scheduled=eligible,
        total_eligible=eligible,
        completed_workouts=completed,
        confirmed_missed_workouts=missed,
        unreported_workouts=unreported,
        cancelled_excluded=0,
        excused_excluded=0,
        future_excluded=0,
        adherence_pct=round(completed / eligible * 100.0, 2) if eligible else None,
    )
    return WorkoutAdherenceAnalytics(
        analysis_end_date="2026-12-14",
        comparison_period_days=7,
        current_period=win,
        previous_period=win,
        completed_workouts=completed,
        confirmed_missed_workouts=missed,
        unreported_workouts=unreported,
        cancelled_excluded=0,
        excused_excluded=0,
        future_excluded=0,
        total_eligible_workouts=eligible,
        weekly_pattern="insufficient_data",
        overall_trend=OverallTrend.INSUFFICIENT_DATA,
    )


def _progress(total_measurements: int) -> FitnessProgressAnalytics:
    return FitnessProgressAnalytics(total_valid_measurements_in_period=total_measurements)


def test_insufficient_fewer_than_two_eligible_workouts() -> None:
    res = evaluate_data_sufficiency(_workout(1, 1, 0, 0), _progress(5), [], [])
    assert res.level == SufficiencyLevel.INSUFFICIENT


def test_insufficient_zero_reports_and_few_measurements() -> None:
    res = evaluate_data_sufficiency(_workout(4, 0, 0, 4), _progress(1), [], [])
    assert res.level == SufficiencyLevel.INSUFFICIENT


def test_partial_due_to_few_workouts() -> None:
    res = evaluate_data_sufficiency(_workout(3, 3, 0, 0), _progress(4), [], [])
    assert res.level == SufficiencyLevel.PARTIAL


def test_partial_due_to_high_unreported_ratio() -> None:
    # 2 / 5 = 40% unreported
    res = evaluate_data_sufficiency(_workout(5, 3, 0, 2), _progress(4), [], [])
    assert res.level == SufficiencyLevel.PARTIAL


def test_partial_due_to_missing_measurements() -> None:
    res = evaluate_data_sufficiency(_workout(5, 4, 1, 0), _progress(0), [], [])
    assert res.level == SufficiencyLevel.PARTIAL


def test_partial_due_to_single_measurement() -> None:
    res = evaluate_data_sufficiency(_workout(5, 4, 1, 0), _progress(1), [], [])
    assert res.level == SufficiencyLevel.PARTIAL


def test_sufficient_when_all_criteria_met() -> None:
    fb = [CleanProgressFeedback(feedback_date="2026-12-10", progress_comments="Solid week")]
    res = evaluate_data_sufficiency(_workout(6, 5, 0, 1), _progress(3), [], fb)
    assert res.level == SufficiencyLevel.SUFFICIENT
