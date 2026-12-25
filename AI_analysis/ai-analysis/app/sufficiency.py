"""Data sufficiency analysis module."""

from __future__ import annotations

from typing import List

from app.config import (
    INSUFFICIENT_MIN_ELIGIBLE_WORKOUTS,
    INSUFFICIENT_MIN_MEASUREMENTS_NO_REPORTS,
    MEASUREMENT_BOUNDS,
    PARTIAL_MIN_ELIGIBLE_WORKOUTS,
    PARTIAL_MIN_TOTAL_MEASUREMENTS,
    PARTIAL_UNREPORTED_RATIO_THRESHOLD,
)
from app.schemas import (
    CleanFitnessGoal,
    CleanProgressFeedback,
    DataSufficiencyAnalytics,
    FitnessProgressAnalytics,
    SufficiencyLevel,
    WorkoutAdherenceAnalytics,
)


def evaluate_data_sufficiency(
    workout_analytics: WorkoutAdherenceAnalytics,
    progress_analytics: FitnessProgressAnalytics,
    goals: List[CleanFitnessGoal],
    feedback: List[CleanProgressFeedback],
) -> DataSufficiencyAnalytics:
    """Evaluate INSUFFICIENT, PARTIAL, or SUFFICIENT with strict precedence.

    Precedence order:
    1. INSUFFICIENT:
       - Fewer than 2 eligible workouts; OR
       - Zero workout reports (completed + confirmed missed == 0) AND fewer than 2 measurements.
    2. PARTIAL:
       - Fewer than 4 eligible workouts; OR
       - At least 40% unreported workouts; OR
       - Missing measurements (0 valid measurements in period); OR
       - Fewer than 2 total measurements.
    3. SUFFICIENT:
       - Enough verified workout and measurement data for reliable analysis.
    """
    eligible = workout_analytics.total_eligible_workouts
    completed = workout_analytics.completed_workouts
    missed = workout_analytics.confirmed_missed_workouts
    unreported = workout_analytics.unreported_workouts
    reported = completed + missed
    unreported_ratio = (unreported / eligible) if eligible > 0 else 0.0
    unreported_pct = round(unreported_ratio * 100.0, 2) if eligible > 0 else 0.0

    total_measurements = progress_analytics.total_valid_measurements_in_period
    measurement_types_present = [
        m.measurement_type.value for m in progress_analytics.measurements
    ]
    has_feedback = len(feedback) > 0

    missing_info: List[str] = []
    if eligible == 0:
        missing_info.append("No eligible non-future workouts recorded.")
    elif unreported > 0:
        missing_info.append(
            f"{unreported} scheduled eligible workout(s) have no completion report (UNREPORTED)."
        )
    if total_measurements == 0:
        missing_info.append("No valid body measurements recorded in the analysis period.")
    elif total_measurements < PARTIAL_MIN_TOTAL_MEASUREMENTS:
        missing_info.append(
            f"Only {total_measurements} valid body measurement recorded; at least 2 are needed for trend analysis."
        )
    if not has_feedback:
        missing_info.append("No trainee progress feedback entries recorded.")

    present_set = set(measurement_types_present)
    for goal in goals:
        if goal.goal_type in MEASUREMENT_BOUNDS and goal.goal_type not in present_set:
            missing_info.append(
                f"Goal '{goal.goal_id}' tracks '{goal.goal_type}', which has no valid measurements in the analysis period."
            )

    insufficient_reasons: List[str] = []
    if eligible < INSUFFICIENT_MIN_ELIGIBLE_WORKOUTS:
        insufficient_reasons.append(
            f"Fewer than {INSUFFICIENT_MIN_ELIGIBLE_WORKOUTS} eligible workouts ({eligible} available)."
        )
    if reported == 0 and total_measurements < INSUFFICIENT_MIN_MEASUREMENTS_NO_REPORTS:
        insufficient_reasons.append(
            f"Zero workout reports and fewer than {INSUFFICIENT_MIN_MEASUREMENTS_NO_REPORTS} "
            f"valid measurements ({total_measurements} available)."
        )

    partial_reasons: List[str] = []
    if eligible < PARTIAL_MIN_ELIGIBLE_WORKOUTS:
        partial_reasons.append(
            f"Fewer than {PARTIAL_MIN_ELIGIBLE_WORKOUTS} eligible workouts ({eligible} available)."
        )
    if eligible > 0 and unreported_ratio >= PARTIAL_UNREPORTED_RATIO_THRESHOLD:
        partial_reasons.append(
            f"At least 40% of eligible workouts are unreported ({unreported_pct:.1f}% unreported: "
            f"{unreported}/{eligible})."
        )
    if total_measurements == 0:
        partial_reasons.append("Missing valid body measurements in the analysis period.")
    elif total_measurements < PARTIAL_MIN_TOTAL_MEASUREMENTS:
        partial_reasons.append(
            f"Fewer than {PARTIAL_MIN_TOTAL_MEASUREMENTS} total valid measurements ({total_measurements} available)."
        )

    if insufficient_reasons:
        level = SufficiencyLevel.INSUFFICIENT
        reasons = insufficient_reasons
    elif partial_reasons:
        level = SufficiencyLevel.PARTIAL
        reasons = partial_reasons
    else:
        level = SufficiencyLevel.SUFFICIENT
        reasons = [
            "Sufficient verified workout reports and body measurements exist for reliable trend analysis."
        ]

    return DataSufficiencyAnalytics(
        level=level,
        reasons=reasons,
        missing_information=missing_info,
        metrics={
            "eligible_workouts": eligible,
            "reported_workouts": reported,
            "completed_workouts": completed,
            "confirmed_missed_workouts": missed,
            "unreported_workouts": unreported,
            "unreported_pct": unreported_pct,
            "total_measurements": total_measurements,
            "measurement_types_present": measurement_types_present,
            "feedback_count": len(feedback),
            "has_progress_feedback": has_feedback,
        },
        note=(
            "Missing information is not treated as poor performance. "
            "Unsupported conclusions are withheld when data is insufficient."
        ),
    )
