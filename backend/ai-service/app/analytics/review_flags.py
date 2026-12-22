"""Explainable AI review flag generator with explicit supporting evidence."""
from __future__ import annotations

from typing import Any, Dict, List


def generate_review_flags(
    trainee_id: str,
    period_label: str,
    adherence_result: Dict[str, Any],
    trends_result: Dict[str, Any],
    quality_result: Dict[str, Any],
    validation_warnings: List[str],
    adherence_drop_threshold_pct: float = 15.0,
) -> List[Dict[str, Any]]:
    """Build deterministic, explainable review flags grounded strictly in calculated data."""
    flags: List[Dict[str, Any]] = []
    curr = adherence_result["current"]
    prev = adherence_result["previous"]
    delta = adherence_result["adherence_delta"]
    sufficiency = quality_result["data_sufficiency"]
    drop_threshold = max(5.0, min(50.0, float(adherence_drop_threshold_pct)))

    curr_pct = curr["adherence_percentage"]
    prev_pct = prev["adherence_percentage"]
    eligible = curr["eligible_planned_workouts"]
    completed = curr["completed_workouts"]
    missed = curr["confirmed_missed_workouts"]
    unreported = curr["unreported_workouts"]
    prev_eligible = prev["eligible_planned_workouts"]

    # 1. Declining Adherence (requires multi-period evidence, never raised from 1 noisy point)
    if (
        curr_pct is not None
        and prev_pct is not None
        and delta is not None
        and eligible >= 3
        and prev_eligible >= 3
        and delta <= -drop_threshold
        and quality_result["reported_workouts"] >= 2
    ):
        priority = "HIGH" if (delta <= -(drop_threshold + 10.0) or curr_pct < 65.0) else "MEDIUM"
        flags.append({
            "trainee_id": trainee_id,
            "category": "DECLINING_ADHERENCE",
            "priority": priority,
            "period_label": period_label,
            "supporting_metrics": {
                "current_adherence_pct": curr_pct,
                "previous_adherence_pct": prev_pct,
                "adherence_delta_pct": delta,
                "completed_workouts": completed,
                "eligible_planned_workouts": eligible,
            },
            "supporting_observations": [
                f"Previous period adherence: {prev_pct}% ({prev['completed_workouts']}/{prev_eligible} eligible sessions).",
                f"Current period adherence: {curr_pct}% ({completed}/{eligible} eligible sessions).",
                f"Net change across periods: {delta:+.1f} percentage points.",
            ],
            "rule_triggered": f"MULTI_PERIOD_ADHERENCE_DROP >= {drop_threshold:g}%",
            "explanation": (
                f"Workout adherence decreased from {prev_pct}% in the previous period to {curr_pct}% "
                f"in the current period. The current period contains {completed} completed sessions out of "
                f"{eligible} eligible planned sessions. This pattern has generated a declining-adherence "
                f"review flag. Trainer follow-up is suggested."
            ),
            "data_sufficiency": sufficiency,
            "suggested_action": "Review the Trainee's recent workout consistency and schedule a follow-up check-in.",
        })

    # 2. Repeated Confirmed Missed Workouts
    if missed >= 2 and eligible >= 3:
        priority = "HIGH" if missed >= 3 else "MEDIUM"
        flags.append({
            "trainee_id": trainee_id,
            "category": "REPEATED_MISSED_WORKOUTS",
            "priority": priority,
            "period_label": period_label,
            "supporting_metrics": {
                "confirmed_missed_workouts": missed,
                "eligible_planned_workouts": eligible,
                "completed_workouts": completed,
            },
            "supporting_observations": [
                f"{missed} sessions explicitly logged as MISSED in {period_label}.",
                f"{completed} of {eligible} eligible planned workouts completed.",
            ],
            "rule_triggered": "CONFIRMED_MISSED_SESSIONS >= 2",
            "explanation": (
                f"Trainee recorded {missed} confirmed missed workout sessions out of {eligible} eligible planned "
                f"sessions in {period_label}. Repeated confirmed absences warrant Trainer review of recovery or schedule fit."
            ),
            "data_sufficiency": sufficiency,
            "suggested_action": "Review repeated incomplete workout sessions and confirm whether schedule adjustments are appropriate.",
        })

    # 3. Missing Progress Data / Inconsistent Reporting (unreported logs or missing feedback)
    if eligible > 0 and (unreported >= 2 or quality_result["missing_progress_updates"]):
        if quality_result["reported_workouts"] == 0 and unreported > 0:
            flags.append({
                "trainee_id": trainee_id,
                "category": "MISSING_PROGRESS_DATA",
                "priority": "MEDIUM",
                "period_label": period_label,
                "supporting_metrics": {
                    "unreported_workouts": unreported,
                    "eligible_planned_workouts": eligible,
                    "confirmed_missed_workouts": missed,
                    "feedback_count": quality_result["feedback_in_period_count"],
                },
                "supporting_observations": [
                    f"{unreported} scheduled workouts have status UNREPORTED (not confirmed missed).",
                    f"{quality_result['feedback_in_period_count']} progress feedback submissions in period.",
                ],
                "rule_triggered": "ZERO_WORKOUT_REPORTS_IN_ACTIVE_PERIOD",
                "explanation": (
                    f"No workout completions or absences have been reported across {unreported} eligible planned "
                    f"sessions in {period_label}. Because missing reports are not treated as confirmed missed "
                    f"workouts, this is flagged as missing reporting rather than confirmed low attendance."
                ),
                "data_sufficiency": sufficiency,
                "suggested_action": "Follow up regarding missing workout logs and progress updates.",
            })
        elif unreported >= 2:
            flags.append({
                "trainee_id": trainee_id,
                "category": "INCONSISTENT_REPORTING",
                "priority": "LOW" if unreported == 2 else "MEDIUM",
                "period_label": period_label,
                "supporting_metrics": {
                    "unreported_workouts": unreported,
                    "eligible_planned_workouts": eligible,
                },
                "supporting_observations": [
                    f"{unreported} of {eligible} planned workouts remain UNREPORTED.",
                ],
                "rule_triggered": "UNREPORTED_SESSIONS >= 2",
                "explanation": (
                    f"{unreported} scheduled sessions in {period_label} remain unreported. Prompt logging helps "
                    f"ensure adherence metrics reflect true training participation."
                ),
                "data_sufficiency": sufficiency,
                "suggested_action": "Remind Trainee to log scheduled sessions promptly.",
            })

    # 4. Missing Measurements
    if quality_result["missing_measurements"]:
        flags.append({
            "trainee_id": trainee_id,
            "category": "MISSING_MEASUREMENTS",
            "priority": "MEDIUM" if quality_result["total_measurements_count"] < 2 else "LOW",
            "period_label": period_label,
            "supporting_metrics": {
                "measurements_in_period": quality_result["measurements_in_period_count"],
                "total_historical_measurements": quality_result["total_measurements_count"],
            },
            "supporting_observations": [
                f"0 valid body measurements recorded in {period_label}.",
            ],
            "rule_triggered": "NO_BODY_MEASUREMENTS_IN_PERIOD",
            "explanation": (
                f"No body measurements were submitted during {period_label}. Measurement trend evaluation requires "
                f"periodic observations to compare against baseline and goal targets."
            ),
            "data_sufficiency": sufficiency,
            "suggested_action": "Follow up with Trainee to submit updated body measurements.",
        })

    # 5. Goal Progress Review (without medical diagnosis)
    for dg in trends_result["divergent_goals"]:
        flags.append({
            "trainee_id": trainee_id,
            "category": "GOAL_PROGRESS_REVIEW",
            "priority": "MEDIUM",
            "period_label": period_label,
            "supporting_metrics": {
                "starting_value": dg["starting_value"],
                "current_value": dg["current_value"],
                "target_value": dg["target_value"],
                "progress_percentage": dg["progress_percentage"],
            },
            "supporting_observations": [
                f"Goal '{dg['title']}': start {dg['starting_value']} {dg['unit']}, current {dg['current_value']} {dg['unit']}, target {dg['target_value']} {dg['unit']}.",
                f"Trend classification: {dg['trend_status']}.",
            ],
            "rule_triggered": f"GOAL_TREND_{dg['trend_status']}",
            "explanation": (
                f"Recorded observations for goal '{dg['title']}' show status {dg['trend_status']} "
                f"(current {dg['current_value']} {dg['unit']} vs. target {dg['target_value']} {dg['unit']}). "
                f"Trainer review is suggested to evaluate alignment with the existing workout and nutrition plan."
            ),
            "data_sufficiency": sufficiency,
            "suggested_action": "Check recent goal progress and consider whether the existing plan requires professional review.",
        })

    # 6. Data Quality Warning (duplicates / invalid values / insufficient observations)
    if validation_warnings or sufficiency == "INSUFFICIENT":
        flags.append({
            "trainee_id": trainee_id,
            "category": "DATA_QUALITY_WARNING",
            "priority": "MEDIUM" if sufficiency == "INSUFFICIENT" else "LOW",
            "period_label": period_label,
            "supporting_metrics": {
                "warning_count": len(validation_warnings),
                "eligible_planned_workouts": eligible,
                "reported_workouts": quality_result["reported_workouts"],
                "total_measurements": quality_result["total_measurements_count"],
            },
            "supporting_observations": validation_warnings[:4] if validation_warnings else [
                f"Only {quality_result['reported_workouts']} reported session(s) and {quality_result['total_measurements_count']} measurement(s) available."
            ],
            "rule_triggered": "DATA_SUFFICIENCY_OR_VALIDATION_CHECK",
            "explanation": (
                "Available records contain validation anomalies or insufficient observations for strong trend conclusions. "
                + (" ".join(validation_warnings[:2]) if validation_warnings else "Collect additional logs and measurements before adjusting plans.")
            ),
            "data_sufficiency": sufficiency,
            "suggested_action": "Review measurement consistency and verify reported records before making plan modifications.",
        })

    return flags
