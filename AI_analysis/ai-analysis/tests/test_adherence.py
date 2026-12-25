"""Unit tests for workout adherence calculations, exclusions, periods, and trends."""

from __future__ import annotations

from app.adherence import analyze_workout_adherence, classify_overall_trend
from app.schemas import CleanWorkoutLog, CleanWorkoutSchedule, OverallTrend, SufficiencyLevel, WorkoutStatus


def test_exclusions_and_unreported_vs_missed() -> None:
    schedules = [
        CleanWorkoutSchedule(schedule_id="S1", workout_date="2026-12-08", assigned_workout="A", workout_status=WorkoutStatus.COMPLETED),
        CleanWorkoutSchedule(schedule_id="S2", workout_date="2026-12-09", assigned_workout="B", workout_status=WorkoutStatus.COMPLETED),
        CleanWorkoutSchedule(schedule_id="S3", workout_date="2026-12-10", assigned_workout="C", workout_status=WorkoutStatus.MISSED),
        CleanWorkoutSchedule(schedule_id="S4", workout_date="2026-12-11", assigned_workout="D", workout_status=WorkoutStatus.UNREPORTED),
        CleanWorkoutSchedule(schedule_id="S5", workout_date="2026-12-12", assigned_workout="E", workout_status=WorkoutStatus.CANCELLED),
        CleanWorkoutSchedule(schedule_id="S6", workout_date="2026-12-13", assigned_workout="F", workout_status=WorkoutStatus.EXCUSED),
        CleanWorkoutSchedule(schedule_id="S7", workout_date="2026-12-20", assigned_workout="Future", workout_status=WorkoutStatus.UNREPORTED),
    ]
    logs = [
        CleanWorkoutLog(workout_log_id="L1", schedule_id="S1", log_date="2026-12-08", completion_status=WorkoutStatus.COMPLETED, workout_duration=50),
        CleanWorkoutLog(workout_log_id="L2", schedule_id="S2", log_date="2026-12-09", completion_status=WorkoutStatus.COMPLETED, workout_duration=40),
        # Future log must not override earlier date
        CleanWorkoutLog(workout_log_id="L4", schedule_id="S4", log_date="2026-12-18", completion_status=WorkoutStatus.COMPLETED, workout_duration=30),
    ]

    result = analyze_workout_adherence(schedules, logs, effective_end_str="2026-12-14")
    assert result.total_eligible_workouts == 4
    assert result.completed_workouts == 2
    assert result.confirmed_missed_workouts == 1
    assert result.unreported_workouts == 1
    assert result.cancelled_excluded == 1
    assert result.excused_excluded == 1
    assert result.future_excluded == 1
    assert result.current_adherence_pct == 50.0  # 2 / 4 * 100
    assert result.average_workout_duration_minutes == 45.0


def test_equal_length_period_comparison_and_minimum_seven_days() -> None:
    schedules = [
        # Previous 7-day window: 2026-12-01..2026-12-07 (3/3 = 100%)
        CleanWorkoutSchedule(schedule_id="P1", workout_date="2026-12-01", assigned_workout="A", workout_status=WorkoutStatus.COMPLETED),
        CleanWorkoutSchedule(schedule_id="P2", workout_date="2026-12-03", assigned_workout="B", workout_status=WorkoutStatus.COMPLETED),
        CleanWorkoutSchedule(schedule_id="P3", workout_date="2026-12-05", assigned_workout="C", workout_status=WorkoutStatus.COMPLETED),
        # Current 7-day window: 2026-12-08..2026-12-14 (1/4 = 25%)
        CleanWorkoutSchedule(schedule_id="C1", workout_date="2026-12-08", assigned_workout="A", workout_status=WorkoutStatus.COMPLETED),
        CleanWorkoutSchedule(schedule_id="C2", workout_date="2026-12-10", assigned_workout="B", workout_status=WorkoutStatus.MISSED),
        CleanWorkoutSchedule(schedule_id="C3", workout_date="2026-12-12", assigned_workout="C", workout_status=WorkoutStatus.MISSED),
        CleanWorkoutSchedule(schedule_id="C4", workout_date="2026-12-14", assigned_workout="D", workout_status=WorkoutStatus.UNREPORTED),
    ]

    result = analyze_workout_adherence(
        schedules=schedules,
        logs=[],
        effective_end_str="2026-12-14",
        explicit_start_str="2026-12-12",  # < 7 days, must enforce minimum 7 days
    )
    assert result.comparison_period_days == 7
    assert result.current_period.start_date == "2026-12-08"
    assert result.current_period.end_date == "2026-12-14"
    assert result.previous_period.start_date == "2026-12-01"
    assert result.previous_period.end_date == "2026-12-07"
    assert result.previous_adherence_pct == 100.0
    assert result.current_adherence_pct == 25.0
    assert result.adherence_change_pct_points == -75.0
    assert len(result.weekly_trends) >= 2
    assert result.weekly_pattern == "declining"


def test_classify_overall_trend_boundaries() -> None:
    assert classify_overall_trend(5.1, SufficiencyLevel.SUFFICIENT, 3, 3) == OverallTrend.IMPROVED
    assert classify_overall_trend(5.0, SufficiencyLevel.SUFFICIENT, 3, 3) == OverallTrend.STABLE
    assert classify_overall_trend(-5.0, SufficiencyLevel.SUFFICIENT, 3, 3) == OverallTrend.STABLE
    assert classify_overall_trend(-5.1, SufficiencyLevel.SUFFICIENT, 3, 3) == OverallTrend.DECLINED
    assert classify_overall_trend(20.0, SufficiencyLevel.INSUFFICIENT, 3, 3) == OverallTrend.INSUFFICIENT_DATA
    assert classify_overall_trend(None, SufficiencyLevel.SUFFICIENT, 0, 3) == OverallTrend.INSUFFICIENT_DATA
