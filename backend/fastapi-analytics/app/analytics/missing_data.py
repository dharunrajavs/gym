"""Missing observation and data-quality assessment module."""
from __future__ import annotations

from datetime import date
from typing import Any, Dict, List


def assess_data_quality(
    adherence_result: Dict[str, Any],
    cleaned_measurements: List[Dict[str, Any]],
    progress_feedback: List[Dict[str, Any]],
    validation_warnings: List[str],
    period_start: date,
    period_end: date,
    reference_today: date,
) -> Dict[str, Any]:
    """Evaluate data sufficiency and separate missing records from poor performance."""
    curr = adherence_result["current"]
    eligible = curr["eligible_planned_workouts"]
    completed = curr["completed_workouts"]
    missed = curr["confirmed_missed_workouts"]
    unreported = curr["unreported_workouts"]
    reported_count = completed + missed

    effective_end = min(period_end, reference_today)
    notes: List[str] = list(validation_warnings)

    measurements_in_period = [
        m for m in cleaned_measurements
        if period_start <= m["parsed_date"] <= effective_end
    ]
    feedback_in_period = [
        f for f in progress_feedback
        if period_start.isoformat() <= str(f.get("feedback_date") or "")[:10] <= effective_end.isoformat()
    ]

    missing_measurements = len(measurements_in_period) == 0
    missing_progress_updates = len(feedback_in_period) == 0
    high_unreported_ratio = (eligible > 0 and (unreported / eligible) >= 0.4)

    if eligible == 0:
        notes.append(
            "No eligible planned workouts were scheduled in the selected analysis window."
        )
    elif reported_count == 0 and unreported > 0:
        notes.append(
            f"All {unreported} eligible scheduled workout(s) remain UNREPORTED. "
            "Unreported sessions are distinguished from confirmed MISSED sessions and do not indicate confirmed non-attendance."
        )
    elif unreported > 0:
        notes.append(
            f"{unreported} of {eligible} eligible workout(s) are UNREPORTED and have not been treated as confirmed missed workouts."
        )

    if missing_measurements:
        notes.append(
            f"No body measurements were recorded between {period_start.isoformat()} and {effective_end.isoformat()}."
        )
    if missing_progress_updates:
        notes.append(
            f"No trainee progress or nutrition feedback notes were submitted in this period."
        )

    # Determine overall data sufficiency
    if eligible < 2 or (reported_count == 0 and len(cleaned_measurements) < 2):
        sufficiency = "INSUFFICIENT"
    elif (
        eligible < 4
        or high_unreported_ratio
        or missing_measurements
        or len(cleaned_measurements) < 2
    ):
        sufficiency = "PARTIAL"
    else:
        sufficiency = "SUFFICIENT"

    return {
        "data_sufficiency": sufficiency,
        "missing_measurements": missing_measurements,
        "missing_progress_updates": missing_progress_updates,
        "unreported_workouts": unreported,
        "reported_workouts": reported_count,
        "measurements_in_period_count": len(measurements_in_period),
        "total_measurements_count": len(cleaned_measurements),
        "feedback_in_period_count": len(feedback_in_period),
        "data_quality_notes": notes,
    }
