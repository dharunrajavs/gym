"""Workout adherence and multi-period decline analysis."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from app.utils.validation import parse_iso_date


def _compute_window_adherence(
    schedule_rows: List[Dict[str, Any]],
    logs_by_schedule: Dict[str, Dict[str, Any]],
    window_start: date,
    window_end: date,
    reference_today: date,
) -> Dict[str, Any]:
    effective_end = min(window_end, reference_today)

    planned_in_window: List[Dict[str, Any]] = []
    future_excluded = 0
    cancelled_excluded = 0

    for row in schedule_rows:
        p_date = parse_iso_date(row.get("planned_date"))
        if p_date is None:
            continue
        if p_date < window_start or p_date > window_end:
            continue
        if p_date > effective_end:
            future_excluded += 1
            continue
        if str(row.get("schedule_status") or "SCHEDULED").upper() == "CANCELLED":
            cancelled_excluded += 1
            continue
        planned_in_window.append({**row, "parsed_date": p_date})

    completed = 0
    confirmed_missed = 0
    excused = 0
    unreported = 0
    eligible_planned = 0
    completed_durations: List[float] = []

    for sched in planned_in_window:
        sid = str(sched.get("id"))
        log = logs_by_schedule.get(sid)
        status = str(log.get("completion_status") if log else "UNREPORTED").upper()

        if status == "EXCUSED":
            excused += 1
            continue

        eligible_planned += 1
        if status == "COMPLETED":
            completed += 1
            if log and log.get("duration_min") is not None:
                completed_durations.append(float(log["duration_min"]))
        elif status == "MISSED":
            confirmed_missed += 1
        else:
            # UNREPORTED or NOT_YET_DUE past due date: NEVER silently labeled as MISSED
            unreported += 1

    adherence_pct: Optional[float] = None
    if eligible_planned > 0:
        adherence_pct = round((completed / eligible_planned) * 100.0, 1)

    avg_duration = (
        round(sum(completed_durations) / len(completed_durations), 1)
        if completed_durations
        else None
    )

    return {
        "window_start": window_start.isoformat(),
        "window_end": effective_end.isoformat(),
        "eligible_planned_workouts": eligible_planned,
        "completed_workouts": completed,
        "confirmed_missed_workouts": confirmed_missed,
        "excused_workouts": excused,
        "unreported_workouts": unreported,
        "future_workouts_excluded": future_excluded,
        "cancelled_workouts_excluded": cancelled_excluded,
        "adherence_percentage": adherence_pct,
        "average_completed_duration_min": avg_duration,
    }


def analyze_adherence(
    schedule_rows: List[Dict[str, Any]],
    cleaned_logs: List[Dict[str, Any]],
    period_start: date,
    period_end: date,
    reference_today: date,
) -> Dict[str, Any]:
    """Calculate current period, previous comparison period, and weekly adherence breakdown."""
    logs_by_schedule: Dict[str, Dict[str, Any]] = {}
    for log in cleaned_logs:
        sid = str(log.get("schedule_id") or "")
        if sid:
            logs_by_schedule[sid] = log

    current = _compute_window_adherence(
        schedule_rows, logs_by_schedule, period_start, period_end, reference_today
    )

    span_days = max(7, (period_end - period_start).days + 1)
    prev_end = period_start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span_days - 1)
    previous = _compute_window_adherence(
        schedule_rows, logs_by_schedule, prev_start, prev_end, reference_today
    )

    # Weekly buckets across previous + current periods for trend visualization
    weekly_series: List[Dict[str, Any]] = []
    cursor = prev_start
    week_idx = 1
    while cursor <= min(period_end, reference_today):
        w_end = min(cursor + timedelta(days=6), period_end)
        bucket = _compute_window_adherence(
            schedule_rows, logs_by_schedule, cursor, w_end, reference_today
        )
        if bucket["eligible_planned_workouts"] > 0 or bucket["excused_workouts"] > 0:
            weekly_series.append({
                "label": f"W{week_idx} ({cursor.strftime('%b %d')})",
                "week_start": cursor.isoformat(),
                "week_end": w_end.isoformat(),
                "adherence": bucket["adherence_percentage"] or 0.0,
                "completed": bucket["completed_workouts"],
                "eligible": bucket["eligible_planned_workouts"],
                "missed": bucket["confirmed_missed_workouts"],
                "unreported": bucket["unreported_workouts"],
            })
        cursor += timedelta(days=7)
        week_idx += 1

    curr_pct = current["adherence_percentage"]
    prev_pct = previous["adherence_percentage"]
    delta: Optional[float] = None
    if curr_pct is not None and prev_pct is not None:
        delta = round(curr_pct - prev_pct, 1)

    return {
        "current": current,
        "previous": previous,
        "adherence_delta": delta,
        "weekly_series": weekly_series,
    }
