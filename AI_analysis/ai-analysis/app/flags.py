"""Explainable six-category rule-based review flag engine."""

from __future__ import annotations

from typing import List

from app.config import (
    DECLINING_ADHERENCE_HIGH_CURRENT_LT_PCT,
    DECLINING_ADHERENCE_HIGH_DROP_EXTRA_PCT,
    MISSING_REPORT_MIN_UNREPORTED,
    PARTIAL_UNREPORTED_RATIO_THRESHOLD,
    REPEATED_MISSED_HIGH_COUNT,
    REPEATED_MISSED_MIN_ELIGIBLE,
    REPEATED_MISSED_MIN_MISSED,
)
from app.schemas import (
    CleanFitnessGoal,
    CleanProgressFeedback,
    DataSufficiencyAnalytics,
    FitnessProgressAnalytics,
    FlagPriority,
    GoalClassification,
    ReviewFlag,
    ReviewFlagCategory,
    SufficiencyLevel,
    ValidationWarning,
    WarningSeverity,
    WorkoutAdherenceAnalytics,
)

_CATEGORY_LABELS = {
    ReviewFlagCategory.DECLINING_ADHERENCE: "Declining Adherence",
    ReviewFlagCategory.REPEATED_MISSED_WORKOUTS: "Repeated Missed Workouts",
    ReviewFlagCategory.MISSING_PROGRESS_DATA: "Missing Progress Data / Inconsistent Reporting",
    ReviewFlagCategory.MISSING_MEASUREMENTS: "Missing Measurements",
    ReviewFlagCategory.GOAL_PROGRESS_REVIEW: "Goal Progress Review",
    ReviewFlagCategory.DATA_QUALITY_WARNING: "Data Quality Warning",
}

_PRIORITY_ORDER = {
    FlagPriority.HIGH: 0,
    FlagPriority.MEDIUM: 1,
    FlagPriority.LOW: 2,
}


def generate_review_flags(
    workout_analytics: WorkoutAdherenceAnalytics,
    progress_analytics: FitnessProgressAnalytics,
    sufficiency: DataSufficiencyAnalytics,
    validation_warnings: List[ValidationWarning],
    goals: List[CleanFitnessGoal],
    feedback: List[CleanProgressFeedback],
    adherence_drop_threshold_pct: float,
) -> List[ReviewFlag]:
    """Evaluate all six explainable rule-based review categories.

    No flag is ever generated without concrete supporting metrics and evidence.
    """
    flags: List[ReviewFlag] = []

    # ------------------------------------------------------------------
    # 1. DECLINING_ADHERENCE
    # ------------------------------------------------------------------
    change = workout_analytics.adherence_change_pct_points
    curr_pct = workout_analytics.current_adherence_pct
    prev_pct = workout_analytics.previous_adherence_pct
    curr_eligible = workout_analytics.current_period.total_eligible
    prev_eligible = workout_analytics.previous_period.total_eligible

    if (
        sufficiency.level != SufficiencyLevel.INSUFFICIENT
        and change is not None
        and curr_pct is not None
        and prev_pct is not None
        and curr_eligible >= 2
        and prev_eligible >= 2
    ):
        drop_pct_points = round(-change, 2)
        if drop_pct_points >= adherence_drop_threshold_pct:
            is_high = (
                drop_pct_points >= adherence_drop_threshold_pct + DECLINING_ADHERENCE_HIGH_DROP_EXTRA_PCT
                or curr_pct < DECLINING_ADHERENCE_HIGH_CURRENT_LT_PCT
            )
            priority = FlagPriority.HIGH if is_high else FlagPriority.MEDIUM
            flags.append(
                ReviewFlag(
                    flag_id="flag-declining-adherence",
                    category=ReviewFlagCategory.DECLINING_ADHERENCE,
                    category_label=_CATEGORY_LABELS[ReviewFlagCategory.DECLINING_ADHERENCE],
                    priority=priority,
                    triggered_rule=(
                        f"adherence_drop >= {adherence_drop_threshold_pct:.1f} pp with sufficient "
                        "workout data (>= 2 eligible workouts in both comparison periods)"
                    ),
                    supporting_metrics={
                        "current_adherence_pct": curr_pct,
                        "previous_adherence_pct": prev_pct,
                        "adherence_change_pct_points": change,
                        "adherence_drop_pct_points": drop_pct_points,
                        "configured_threshold_pct": adherence_drop_threshold_pct,
                        "current_eligible_workouts": curr_eligible,
                        "previous_eligible_workouts": prev_eligible,
                    },
                    evidence=[
                        (
                            f"Current period ({workout_analytics.current_period.start_date} to "
                            f"{workout_analytics.current_period.end_date}): {curr_pct:.1f}% "
                            f"({workout_analytics.current_period.completed_workouts}/{curr_eligible} eligible)."
                        ),
                        (
                            f"Previous period ({workout_analytics.previous_period.start_date} to "
                            f"{workout_analytics.previous_period.end_date}): {prev_pct:.1f}% "
                            f"({workout_analytics.previous_period.completed_workouts}/{prev_eligible} eligible)."
                        ),
                        f"Decline of {drop_pct_points:.1f} percentage points meets/exceeds threshold of {adherence_drop_threshold_pct:.1f} pp.",
                    ],
                    explanation=(
                        f"Workout adherence declined by {drop_pct_points:.1f} percentage points "
                        f"from {prev_pct:.1f}% to {curr_pct:.1f}%. "
                        + (
                            f"Priority is HIGH because {'current adherence is below 65%' if curr_pct < DECLINING_ADHERENCE_HIGH_CURRENT_LT_PCT else 'the drop is at least threshold + 10 pp'}."
                            if is_high
                            else "Priority is MEDIUM based on the configured threshold."
                        )
                    ),
                    suggested_trainer_action=(
                        "Check in with the trainee to understand scheduling, fatigue, recovery, "
                        "or adherence barriers before making any trainer-approved adjustments."
                    ),
                )
            )

    # ------------------------------------------------------------------
    # 2. REPEATED_MISSED_WORKOUTS (confirmed MISSED only, never UNREPORTED)
    # ------------------------------------------------------------------
    confirmed_missed = workout_analytics.confirmed_missed_workouts
    total_eligible = workout_analytics.total_eligible_workouts
    if (
        confirmed_missed >= REPEATED_MISSED_MIN_MISSED
        and total_eligible >= REPEATED_MISSED_MIN_ELIGIBLE
    ):
        priority = (
            FlagPriority.HIGH
            if confirmed_missed >= REPEATED_MISSED_HIGH_COUNT
            else FlagPriority.MEDIUM
        )
        flags.append(
            ReviewFlag(
                flag_id="flag-repeated-missed-workouts",
                category=ReviewFlagCategory.REPEATED_MISSED_WORKOUTS,
                category_label=_CATEGORY_LABELS[ReviewFlagCategory.REPEATED_MISSED_WORKOUTS],
                priority=priority,
                triggered_rule=(
                    f"confirmed_missed_workouts >= {REPEATED_MISSED_MIN_MISSED} "
                    f"and total_eligible_workouts >= {REPEATED_MISSED_MIN_ELIGIBLE}"
                ),
                supporting_metrics={
                    "confirmed_missed_workouts": confirmed_missed,
                    "total_eligible_workouts": total_eligible,
                    "completed_workouts": workout_analytics.completed_workouts,
                    "unreported_workouts": workout_analytics.unreported_workouts,
                },
                evidence=[
                    f"{confirmed_missed} confirmed MISSED workout(s) recorded among {total_eligible} eligible scheduled workouts.",
                    f"Unreported workouts ({workout_analytics.unreported_workouts}) are excluded from confirmed missed count.",
                ],
                explanation=(
                    f"The trainee has {confirmed_missed} confirmed missed workouts out of "
                    f"{total_eligible} eligible workouts in the analysis window."
                ),
                suggested_trainer_action=(
                    "Schedule a supportive follow-up to discuss the reasons for the confirmed missed sessions "
                    "and confirm whether workout days or times remain realistic."
                ),
            )
        )

    # ------------------------------------------------------------------
    # 3. MISSING_PROGRESS_DATA / INCONSISTENT_REPORTING
    # ------------------------------------------------------------------
    unreported = workout_analytics.unreported_workouts
    feedback_count = len(feedback)
    unreported_ratio = (unreported / total_eligible) if total_eligible > 0 else 0.0
    missing_progress_evidence: List[str] = []

    if unreported >= MISSING_REPORT_MIN_UNREPORTED:
        missing_progress_evidence.append(
            f"{unreported} eligible scheduled workout(s) are UNREPORTED (not classified as missed)."
        )
    if feedback_count == 0:
        missing_progress_evidence.append("No progress feedback entries were recorded.")

    if missing_progress_evidence:
        is_medium = (
            (unreported >= MISSING_REPORT_MIN_UNREPORTED and feedback_count == 0)
            or unreported_ratio >= PARTIAL_UNREPORTED_RATIO_THRESHOLD
            or unreported >= 4
        )
        priority = FlagPriority.MEDIUM if is_medium else FlagPriority.LOW
        flags.append(
            ReviewFlag(
                flag_id="flag-missing-progress-data",
                category=ReviewFlagCategory.MISSING_PROGRESS_DATA,
                category_label=_CATEGORY_LABELS[ReviewFlagCategory.MISSING_PROGRESS_DATA],
                priority=priority,
                triggered_rule="unreported_workouts >= 2 OR progress_feedback_count == 0",
                supporting_metrics={
                    "unreported_workouts": unreported,
                    "total_eligible_workouts": total_eligible,
                    "unreported_pct": round(unreported_ratio * 100.0, 2) if total_eligible > 0 else 0.0,
                    "progress_feedback_count": feedback_count,
                },
                evidence=missing_progress_evidence,
                explanation=(
                    "Progress reporting is incomplete or inconsistent. Unreported sessions indicate missing "
                    "check-ins and are not treated as confirmed missed workouts or poor performance."
                ),
                suggested_trainer_action=(
                    "Request missing workout completion logs and a brief progress check-in "
                    "(difficulty and general feedback) from the trainee."
                ),
            )
        )

    # ------------------------------------------------------------------
    # 4. MISSING_MEASUREMENTS
    # ------------------------------------------------------------------
    valid_measurements = progress_analytics.total_valid_measurements_in_period
    if valid_measurements == 0:
        priority = (
            FlagPriority.MEDIUM
            if (len(goals) > 0 or total_eligible >= 4)
            else FlagPriority.LOW
        )
        evidence = ["Zero valid body measurements exist within the analysis period."]
        if progress_analytics.future_measurements_excluded > 0:
            evidence.append(
                f"{progress_analytics.future_measurements_excluded} future-dated measurement(s) were excluded."
            )
        if goals:
            evidence.append(
                f"{len(goals)} fitness goal(s) are defined without in-period body measurement records."
            )
        flags.append(
            ReviewFlag(
                flag_id="flag-missing-measurements",
                category=ReviewFlagCategory.MISSING_MEASUREMENTS,
                category_label=_CATEGORY_LABELS[ReviewFlagCategory.MISSING_MEASUREMENTS],
                priority=priority,
                triggered_rule="total_valid_measurements_in_period == 0",
                supporting_metrics={
                    "total_valid_measurements_in_period": valid_measurements,
                    "future_measurements_excluded": progress_analytics.future_measurements_excluded,
                    "defined_goals_count": len(goals),
                },
                evidence=evidence,
                explanation=(
                    "No valid body measurements were recorded during the analysis period, "
                    "so OLS measurement trends cannot be computed."
                ),
                suggested_trainer_action=(
                    "Remind the trainee to record baseline or periodic measurements relevant to their goals "
                    "if measurement tracking is part of their monitoring plan."
                ),
            )
        )

    # ------------------------------------------------------------------
    # 5. GOAL_PROGRESS_REVIEW (STALLED or DIVERGING)
    # ------------------------------------------------------------------
    for goal_result in progress_analytics.goals:
        if goal_result.classification in (
            GoalClassification.STALLED,
            GoalClassification.DIVERGING,
        ):
            flags.append(
                ReviewFlag(
                    flag_id=f"flag-goal-progress-{goal_result.goal_id}",
                    category=ReviewFlagCategory.GOAL_PROGRESS_REVIEW,
                    category_label=_CATEGORY_LABELS[ReviewFlagCategory.GOAL_PROGRESS_REVIEW],
                    priority=FlagPriority.MEDIUM,
                    triggered_rule=f"goal_classification in (STALLED, DIVERGING) -> {goal_result.classification.value}",
                    supporting_metrics={
                        "goal_id": goal_result.goal_id,
                        "goal_type": goal_result.goal_type,
                        "goal_direction": goal_result.goal_direction.value if goal_result.goal_direction else None,
                        "classification": goal_result.classification.value,
                        "progress_pct": goal_result.progress_pct,
                        "raw_progress_pct": goal_result.raw_progress_pct,
                        "starting_value": goal_result.starting_value,
                        "current_value": goal_result.current_value,
                        "target_value": goal_result.target_value,
                        "measurement_count_used": goal_result.measurement_count_used,
                        "measurement_change": goal_result.measurement_change,
                    },
                    evidence=[goal_result.explanation],
                    explanation=(
                        f"Fitness goal '{goal_result.goal_id}' ({goal_result.goal_type}) is classified as "
                        f"{goal_result.classification.value} and warrants trainer review. "
                        "No medical conclusions or automatic goal changes are made."
                    ),
                    suggested_trainer_action=(
                        f"Review goal '{goal_result.goal_id}' ({goal_result.goal_type}) with the trainee "
                        "to verify measurement accuracy, adherence context, and whether the trainer wants to keep or revise expectations."
                    ),
                )
            )

    # ------------------------------------------------------------------
    # 6. DATA_QUALITY_WARNING
    # ------------------------------------------------------------------
    has_warnings = len(validation_warnings) > 0
    is_insufficient = sufficiency.level == SufficiencyLevel.INSUFFICIENT
    if has_warnings or is_insufficient:
        high_severity_count = sum(
            1 for w in validation_warnings if w.severity == WarningSeverity.HIGH
        )
        medium_severity_count = sum(
            1 for w in validation_warnings if w.severity == WarningSeverity.MEDIUM
        )
        priority = (
            FlagPriority.MEDIUM
            if (is_insufficient or high_severity_count > 0 or len(validation_warnings) >= 3)
            else FlagPriority.LOW
        )
        evidence: List[str] = []
        if is_insufficient:
            evidence.extend(
                [f"Data sufficiency is INSUFFICIENT: {reason}" for reason in sufficiency.reasons]
            )
        if has_warnings:
            evidence.append(
                f"{len(validation_warnings)} validation warning(s) detected "
                f"({high_severity_count} high, {medium_severity_count} medium)."
            )
            for warning in validation_warnings[:3]:
                evidence.append(f"[{warning.code}] {warning.message}")
            if len(validation_warnings) > 3:
                evidence.append(
                    f"...and {len(validation_warnings) - 3} additional validation warning(s)."
                )

        flags.append(
            ReviewFlag(
                flag_id="flag-data-quality-warning",
                category=ReviewFlagCategory.DATA_QUALITY_WARNING,
                category_label=_CATEGORY_LABELS[ReviewFlagCategory.DATA_QUALITY_WARNING],
                priority=priority,
                triggered_rule="validation_warnings_count > 0 OR data_sufficiency == INSUFFICIENT",
                supporting_metrics={
                    "validation_warning_count": len(validation_warnings),
                    "high_severity_warnings": high_severity_count,
                    "medium_severity_warnings": medium_severity_count,
                    "data_sufficiency": sufficiency.level.value,
                },
                evidence=evidence,
                explanation=(
                    "Data quality or sufficiency limitations affect confidence in the automated analysis. "
                    "Invalid or duplicate entries were cleaned or excluded before running analytics."
                ),
                suggested_trainer_action=(
                    "Review flagged data-entry warnings and collect additional verified records "
                    "before drawing strong conclusions about trainee progress."
                ),
            )
        )

    flags.sort(key=lambda flag: (_PRIORITY_ORDER[flag.priority], flag.flag_id))
    return flags
