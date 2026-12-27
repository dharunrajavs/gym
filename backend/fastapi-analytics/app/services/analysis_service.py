"""Core AI analysis orchestrator combining adherence, trends, missing data, and review flags."""
from __future__ import annotations

from datetime import date
from typing import Any, Dict, List

from app.analytics.adherence import analyze_adherence
from app.analytics.missing_data import assess_data_quality
from app.analytics.progress_trends import analyze_progress_trends
from app.analytics.review_flags import generate_review_flags
from app.services.gemini_explainer import generate_ai_summary
from app.utils.validation import clean_measurements, clean_workout_logs, parse_iso_date


def run_trainee_analysis(payload: Dict[str, Any], summary_generator=None) -> Dict[str, Any]:
    trainee_id = str(payload["trainee_id"])
    period_start = parse_iso_date(payload.get("period_start"))
    period_end = parse_iso_date(payload.get("period_end"))
    reference_today = parse_iso_date(payload.get("reference_today")) or date.today()

    if period_start is None or period_end is None or period_end < period_start:
        raise ValueError("Invalid analysis period_start / period_end dates.")

    period_label = f"{period_start.isoformat()} to {period_end.isoformat()}"

    cleaned_logs, log_warnings = clean_workout_logs(
        payload.get("workout_logs") or [], period_start, period_end
    )
    cleaned_measurements, meas_warnings = clean_measurements(
        payload.get("measurement_history") or []
    )
    all_warnings = log_warnings + meas_warnings

    adherence_result = analyze_adherence(
        payload.get("workout_schedule") or [],
        cleaned_logs,
        period_start,
        period_end,
        reference_today,
    )
    trends_result = analyze_progress_trends(
        cleaned_measurements,
        payload.get("fitness_goals") or [],
    )
    quality_result = assess_data_quality(
        adherence_result,
        cleaned_measurements,
        payload.get("progress_feedback") or [],
        all_warnings,
        period_start,
        period_end,
        reference_today,
    )
    drop_threshold = float(payload.get("adherence_drop_threshold_pct") or 15.0)
    flags = generate_review_flags(
        trainee_id,
        period_label,
        adherence_result,
        trends_result,
        quality_result,
        all_warnings,
        adherence_drop_threshold_pct=drop_threshold,
    )

    curr = adherence_result["current"]
    prev = adherence_result["previous"]
    curr_pct = curr["adherence_percentage"]
    prev_pct = prev["adherence_percentage"]

    if quality_result["data_sufficiency"] == "INSUFFICIENT":
        trend_summary = (
            f"Insufficient verified observations in {period_label} "
            f"({curr['completed_workouts']} completed, {curr['unreported_workouts']} unreported of "
            f"{curr['eligible_planned_workouts']} eligible planned workouts). No unsupported trend conclusions drawn."
        )
    elif curr_pct is not None and prev_pct is not None:
        delta = adherence_result["adherence_delta"]
        direction = "improved" if (delta or 0) > 5 else ("declined" if (delta or 0) < -5 else "remained stable")
        trend_summary = (
            f"Workout adherence {direction} from {prev_pct}% in the prior window to {curr_pct}% "
            f"({curr['completed_workouts']}/{curr['eligible_planned_workouts']} eligible sessions completed)."
        )
    elif curr_pct is not None:
        trend_summary = (
            f"Current period workout adherence is {curr_pct}% "
            f"({curr['completed_workouts']}/{curr['eligible_planned_workouts']} eligible sessions completed)."
        )
    else:
        trend_summary = "No eligible workouts scheduled in the selected window."

    report = {
        "trainee_id": trainee_id,
        "analysis_period": {
            "start": period_start.isoformat(),
            "end": period_end.isoformat(),
            "label": period_label,
        },
        "adherence_metrics": adherence_result["current"],
        "previous_period_metrics": adherence_result["previous"],
        "adherence_delta": adherence_result["adherence_delta"],
        "historical_trend_data": adherence_result["weekly_series"],
        "progress_trends": trends_result,
        "missing_data_indicators": {
            "missing_measurements": quality_result["missing_measurements"],
            "missing_progress_updates": quality_result["missing_progress_updates"],
            "unreported_workouts": quality_result["unreported_workouts"],
            "data_quality_notes": quality_result["data_quality_notes"],
        },
        "data_sufficiency": quality_result["data_sufficiency"],
        "trend_summary": trend_summary,
        "review_flags": flags,
        "suggested_trainer_actions": list(dict.fromkeys(f["suggested_action"] for f in flags)),
    }
    ai_output = (
        summary_generator(report)
        if summary_generator is not None
        else generate_ai_summary(report)
    )
    report["generative_ai_output"] = ai_output
    if ai_output.get("provider") == "gemini" and ai_output.get("overall_summary"):
        report["trend_summary"] = ai_output["overall_summary"]
    return report
