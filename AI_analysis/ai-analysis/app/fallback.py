"""Deterministic Python fallback summary generator.

Produces a complete, readable AISummaryOutput strictly from verified Python
analytics when Gemini is unavailable, empty, times out, or returns an error.
"""

from __future__ import annotations

from typing import List, Optional

from app.config import DECISION_SUPPORT_DISCLAIMER
from app.schemas import (
    AISummaryOutput,
    DataQualityAnalytics,
    FitnessProgressAnalytics,
    FlagPriority,
    OverallTrend,
    ReviewFlag,
    SummaryProvider,
    WorkoutAdherenceAnalytics,
)


def _format_pct(value: Optional[float]) -> str:
    return f"{value:.1f}%" if value is not None else "N/A"


def generate_fallback_summary(
    workout_analytics: WorkoutAdherenceAnalytics,
    progress_analytics: FitnessProgressAnalytics,
    data_quality: DataQualityAnalytics,
    review_flags: List[ReviewFlag],
    fallback_reason: str = "gemini_unavailable",
) -> AISummaryOutput:
    """Generate a deterministic, evidence-backed summary without external LLM calls."""
    curr_pct = workout_analytics.current_adherence_pct
    prev_pct = workout_analytics.previous_adherence_pct
    change = workout_analytics.adherence_change_pct_points
    trend = workout_analytics.overall_trend
    sufficiency = data_quality.sufficiency

    # 1. Overall summary
    adherence_sentence = (
        f"Current workout adherence is {_format_pct(curr_pct)} "
        f"compared with {_format_pct(prev_pct)} in the previous {workout_analytics.comparison_period_days}-day period"
    )
    if change is not None:
        adherence_sentence += f" ({change:+.1f} percentage points)."
    else:
        adherence_sentence += " (period comparison unavailable)."

    if trend == OverallTrend.INSUFFICIENT_DATA:
        trend_sentence = (
            "Overall workout adherence trend is INSUFFICIENT_DATA because there is not enough "
            "verified workout data for a reliable comparison."
        )
    else:
        trend_sentence = f"Overall workout adherence trend is classified as {trend.value}."

    high_flags = [f for f in review_flags if f.priority == FlagPriority.HIGH]
    med_flags = [f for f in review_flags if f.priority == FlagPriority.MEDIUM]
    flag_sentence = (
        f"{len(review_flags)} trainer review flag(s) were raised "
        f"({len(high_flags)} HIGH, {len(med_flags)} MEDIUM, "
        f"{len(review_flags) - len(high_flags) - len(med_flags)} LOW)."
        if review_flags
        else "No trainer review flags were triggered for this period."
    )

    overall_summary = (
        f"Data sufficiency is {sufficiency.level.value}. "
        f"{adherence_sentence} {trend_sentence} {flag_sentence}"
    )

    # 2. Main findings (observed verified facts only)
    main_findings: List[str] = [
        (
            f"Observed workout counts across {workout_analytics.total_eligible_workouts} eligible "
            f"session(s): {workout_analytics.completed_workouts} completed, "
            f"{workout_analytics.confirmed_missed_workouts} confirmed missed, and "
            f"{workout_analytics.unreported_workouts} unreported (unreported is not classified as missed)."
        )
    ]
    if (
        workout_analytics.cancelled_excluded > 0
        or workout_analytics.excused_excluded > 0
        or workout_analytics.future_excluded > 0
    ):
        main_findings.append(
            f"Excluded from adherence denominator: {workout_analytics.cancelled_excluded} cancelled, "
            f"{workout_analytics.excused_excluded} excused, and {workout_analytics.future_excluded} future session(s)."
        )
    if workout_analytics.average_workout_duration_minutes is not None:
        main_findings.append(
            f"Average valid logged workout duration is {workout_analytics.average_workout_duration_minutes:.1f} minutes."
        )
    if progress_analytics.measurements:
        for m in progress_analytics.measurements:
            rate_text = (
                f", weekly OLS rate {m.weekly_rate_of_change:+.3f} {m.unit}/week"
                if m.weekly_rate_of_change is not None
                else ""
            )
            main_findings.append(
                f"Measurement '{m.measurement_type.value}': {m.first_value} -> {m.latest_value} {m.unit} "
                f"(change {m.total_change:+.3f} {m.unit}, trend {m.trend_direction.value}{rate_text})."
            )
    if progress_analytics.goals:
        for g in progress_analytics.goals:
            pct_text = f"{g.progress_pct:.1f}%" if g.progress_pct is not None else "N/A"
            main_findings.append(
                f"Goal '{g.goal_id}' ({g.goal_type}): {g.classification.value} at {pct_text} progress."
            )

    # 3. Progress explanation (measurements + goals, strictly non-medical)
    progress_parts: List[str] = []
    if progress_analytics.measurements:
        m_descriptions = []
        for m in progress_analytics.measurements:
            if m.weekly_rate_of_change is not None:
                m_descriptions.append(
                    f"{m.measurement_type.value} moved from {m.first_value} to {m.latest_value} {m.unit} "
                    f"({m.trend_direction.value}, {m.weekly_rate_of_change:+.3f} {m.unit}/week via OLS across {m.measurement_count} readings)"
                )
            else:
                m_descriptions.append(
                    f"{m.measurement_type.value} has {m.measurement_count} reading(s) at {m.latest_value} {m.unit} "
                    "(insufficient points for OLS trend)"
                )
        progress_parts.append(
            "Observed measurement trends (statistical software output only, not medical conclusions): "
            + "; ".join(m_descriptions)
            + "."
        )
    else:
        progress_parts.append(
            "No valid body measurements were available in the analysis period to compute statistical trends."
        )

    if progress_analytics.goals:
        g_descriptions = [
            f"{g.goal_id} ({g.goal_type}) is {g.classification.value}"
            + (f" ({g.progress_pct:.1f}%)" if g.progress_pct is not None else "")
            for g in progress_analytics.goals
        ]
        progress_parts.append("Goal evaluations: " + "; ".join(g_descriptions) + ".")
    else:
        progress_parts.append("No fitness goals were supplied for evaluation.")

    progress_explanation = " ".join(progress_parts)

    # 4. Potential issues (from review flags only)
    potential_issues: List[str] = [
        f"[{flag.priority.value}] {flag.category_label}: {flag.explanation}"
        for flag in review_flags
    ]

    # 5. Follow-up suggestions (distinct from observed facts; trainer decides)
    follow_up_suggestions: List[str] = []
    seen_actions = set()
    for flag in review_flags:
        if flag.suggested_trainer_action not in seen_actions:
            follow_up_suggestions.append(flag.suggested_trainer_action)
            seen_actions.add(flag.suggested_trainer_action)
    if not follow_up_suggestions:
        follow_up_suggestions.append(
            "Continue routine trainer check-ins and keep collecting verified workout logs and measurements."
        )

    # 6. Data limitations
    data_limitations: List[str] = list(sufficiency.missing_information)
    if data_quality.validation_warnings:
        data_limitations.append(
            f"{len(data_quality.validation_warnings)} validation warning(s) occurred during data cleaning."
        )

    return AISummaryOutput(
        overall_summary=overall_summary,
        main_findings=main_findings,
        progress_explanation=progress_explanation,
        potential_issues=potential_issues,
        follow_up_suggestions=follow_up_suggestions,
        data_limitations=data_limitations,
        provider=SummaryProvider.FALLBACK,
        model=None,
        fallback_reason=fallback_reason,
        disclaimer=DECISION_SUPPORT_DISCLAIMER,
    )
