"""Unit tests for all six explainable review flag categories."""

from __future__ import annotations

from app.flags import generate_review_flags
from app.schemas import (
    CleanFitnessGoal,
    CleanProgressFeedback,
    DataSufficiencyAnalytics,
    FitnessProgressAnalytics,
    FlagPriority,
    GoalClassification,
    GoalDirection,
    GoalProgressResult,
    OverallTrend,
    PeriodWindowMetrics,
    ReviewFlagCategory,
    SufficiencyLevel,
    ValidationWarning,
    WarningSeverity,
    WorkoutAdherenceAnalytics,
)


def _make_workout(
    prev_completed: int,
    prev_eligible: int,
    curr_completed: int,
    curr_eligible: int,
    missed: int = 0,
    unreported: int = 0,
) -> WorkoutAdherenceAnalytics:
    prev_pct = round(prev_completed / prev_eligible * 100.0, 2) if prev_eligible else None
    curr_pct = round(curr_completed / curr_eligible * 100.0, 2) if curr_eligible else None
    change = round(curr_pct - prev_pct, 2) if (prev_pct is not None and curr_pct is not None) else None
    prev_win = PeriodWindowMetrics(
        start_date="2026-11-24", end_date="2026-12-07", period_days=14,
        total_scheduled=prev_eligible, total_eligible=prev_eligible,
        completed_workouts=prev_completed, confirmed_missed_workouts=0, unreported_workouts=0,
        cancelled_excluded=0, excused_excluded=0, future_excluded=0, adherence_pct=prev_pct,
    )
    curr_win = PeriodWindowMetrics(
        start_date="2026-12-08", end_date="2026-12-14", period_days=14,
        total_scheduled=curr_eligible, total_eligible=curr_eligible,
        completed_workouts=curr_completed, confirmed_missed_workouts=missed, unreported_workouts=unreported,
        cancelled_excluded=0, excused_excluded=0, future_excluded=0, adherence_pct=curr_pct,
    )
    return WorkoutAdherenceAnalytics(
        analysis_end_date="2026-12-14",
        comparison_period_days=14,
        current_period=curr_win,
        previous_period=prev_win,
        current_adherence_pct=curr_pct,
        previous_adherence_pct=prev_pct,
        adherence_change_pct_points=change,
        completed_workouts=prev_completed + curr_completed,
        confirmed_missed_workouts=missed,
        unreported_workouts=unreported,
        cancelled_excluded=0,
        excused_excluded=0,
        future_excluded=0,
        total_eligible_workouts=prev_eligible + curr_eligible,
        weekly_pattern="declining",
        overall_trend=OverallTrend.DECLINED,
    )


def test_all_six_review_flag_categories_and_evidence() -> None:
    workout = _make_workout(prev_completed=4, prev_eligible=4, curr_completed=1, curr_eligible=6, missed=3, unreported=2)
    progress = FitnessProgressAnalytics(
        total_valid_measurements_in_period=0,
        goals=[
            GoalProgressResult(
                goal_id="G1", goal_type="weight", goal_direction=GoalDirection.DECREASE,
                starting_value=80.0, target_value=72.0, current_value=82.0,
                raw_progress_pct=-25.0, progress_pct=-25.0,
                classification=GoalClassification.DIVERGING,
                explanation="Moving away from target.",
            )
        ],
    )
    sufficiency = DataSufficiencyAnalytics(level=SufficiencyLevel.PARTIAL, reasons=["Missing measurements."])
    warnings = [
        ValidationWarning(
            code="OUT_OF_BOUNDS_MEASUREMENT", severity=WarningSeverity.HIGH,
            entity="body_measurements", message="Weight 999 rejected.",
        )
    ]
    goals = [CleanFitnessGoal(goal_id="G1", goal_type="weight")]

    flags = generate_review_flags(
        workout_analytics=workout,
        progress_analytics=progress,
        sufficiency=sufficiency,
        validation_warnings=warnings,
        goals=goals,
        feedback=[],
        adherence_drop_threshold_pct=15.0,
    )
    by_cat = {f.category: f for f in flags}
    assert set(by_cat.keys()) == {
        ReviewFlagCategory.DECLINING_ADHERENCE,
        ReviewFlagCategory.REPEATED_MISSED_WORKOUTS,
        ReviewFlagCategory.MISSING_PROGRESS_DATA,
        ReviewFlagCategory.MISSING_MEASUREMENTS,
        ReviewFlagCategory.GOAL_PROGRESS_REVIEW,
        ReviewFlagCategory.DATA_QUALITY_WARNING,
    }
    assert by_cat[ReviewFlagCategory.DECLINING_ADHERENCE].priority == FlagPriority.HIGH
    assert by_cat[ReviewFlagCategory.REPEATED_MISSED_WORKOUTS].priority == FlagPriority.HIGH
    assert by_cat[ReviewFlagCategory.GOAL_PROGRESS_REVIEW].priority == FlagPriority.MEDIUM
    assert by_cat[ReviewFlagCategory.DATA_QUALITY_WARNING].priority == FlagPriority.MEDIUM

    for flag in flags:
        assert flag.evidence
        assert flag.supporting_metrics
        assert flag.triggered_rule
        assert flag.suggested_trainer_action
        assert flag.review_status == "NEEDS_REVIEW"


def test_unreported_never_triggers_repeated_missed_flag() -> None:
    workout = _make_workout(prev_completed=3, prev_eligible=3, curr_completed=1, curr_eligible=4, missed=0, unreported=3)
    progress = FitnessProgressAnalytics(total_valid_measurements_in_period=3)
    sufficiency = DataSufficiencyAnalytics(level=SufficiencyLevel.PARTIAL, reasons=[])
    feedback = [CleanProgressFeedback(feedback_date="2026-12-10", progress_comments="Busy week")]

    flags = generate_review_flags(
        workout_analytics=workout,
        progress_analytics=progress,
        sufficiency=sufficiency,
        validation_warnings=[],
        goals=[],
        feedback=feedback,
        adherence_drop_threshold_pct=15.0,
    )
    categories = {f.category for f in flags}
    assert ReviewFlagCategory.REPEATED_MISSED_WORKOUTS not in categories
    assert ReviewFlagCategory.MISSING_PROGRESS_DATA in categories


def test_declining_adherence_medium_priority() -> None:
    # Previous: 9/10 = 90%, Current: 7/10 = 70% => drop 20 pp (threshold 15, < 25, curr >= 65%) => MEDIUM
    workout = _make_workout(prev_completed=9, prev_eligible=10, curr_completed=7, curr_eligible=10, missed=1, unreported=2)
    progress = FitnessProgressAnalytics(total_valid_measurements_in_period=4)
    sufficiency = DataSufficiencyAnalytics(level=SufficiencyLevel.SUFFICIENT, reasons=[])
    flags = generate_review_flags(
        workout_analytics=workout,
        progress_analytics=progress,
        sufficiency=sufficiency,
        validation_warnings=[],
        goals=[],
        feedback=[CleanProgressFeedback(feedback_date="2026-12-10", progress_comments="Ok")],
        adherence_drop_threshold_pct=15.0,
    )
    declining = [f for f in flags if f.category == ReviewFlagCategory.DECLINING_ADHERENCE]
    assert len(declining) == 1
    assert declining[0].priority == FlagPriority.MEDIUM
