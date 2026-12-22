"""Validation and preprocessing helpers for trainee fitness records."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple


MEASUREMENT_BOUNDS: Dict[str, Tuple[float, float]] = {
    "WEIGHT": (30.0, 280.0),
    "WAIST": (40.0, 200.0),
    "CHEST": (50.0, 200.0),
    "BODY_FAT": (3.0, 65.0),
    "RESTING_HR": (32.0, 180.0),
}


def parse_iso_date(raw: Optional[str]) -> Optional[date]:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip()[:10]
    try:
        return datetime.strptime(cleaned, "%Y-%m-%d").date()
    except ValueError:
        return None


def clean_workout_logs(
    raw_logs: List[Dict[str, Any]],
    period_start: date,
    period_end: date,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Deduplicate and validate workout logs, surfacing data-quality warnings."""
    warnings: List[str] = []
    seen_keys: set[Tuple[str, str]] = set()
    cleaned: List[Dict[str, Any]] = []
    duplicate_count = 0
    invalid_duration_count = 0

    for row in raw_logs:
        log_date = parse_iso_date(row.get("log_date"))
        if log_date is None:
            warnings.append("Ignored a workout log with an invalid or missing date.")
            continue

        sched_id = str(row.get("schedule_id") or "")
        dedup_key = (sched_id, log_date.isoformat()) if sched_id else ("NOSCHED", f"{log_date.isoformat()}:{row.get('completion_status')}")
        if dedup_key in seen_keys:
            duplicate_count += 1
            continue
        seen_keys.add(dedup_key)

        duration = row.get("duration_min")
        if duration is not None:
            try:
                dur_val = float(duration)
                if dur_val < 0 or dur_val > 360:
                    invalid_duration_count += 1
                    duration = None
            except (TypeError, ValueError):
                invalid_duration_count += 1
                duration = None

        status = str(row.get("completion_status") or "UNREPORTED").upper()
        if status not in {"COMPLETED", "MISSED", "EXCUSED", "UNREPORTED", "NOT_YET_DUE"}:
            status = "UNREPORTED"

        cleaned.append({
            **row,
            "parsed_date": log_date,
            "completion_status": status,
            "duration_min": duration,
        })

    if duplicate_count > 0:
        warnings.append(
            f"Detected and excluded {duplicate_count} duplicate workout log record(s) during preprocessing."
        )
    if invalid_duration_count > 0:
        warnings.append(
            f"Detected {invalid_duration_count} workout log(s) with invalid duration values (outside 0-360 min)."
        )

    return cleaned, warnings


def clean_measurements(
    raw_measurements: List[Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Validate and deduplicate body measurements."""
    warnings: List[str] = []
    seen: set[Tuple[str, str]] = set()
    cleaned: List[Dict[str, Any]] = []
    duplicate_count = 0
    out_of_bounds_count = 0

    for row in raw_measurements:
        m_date = parse_iso_date(row.get("measurement_date"))
        m_type = str(row.get("measurement_type") or "").upper()
        try:
            val = float(row.get("value"))
        except (TypeError, ValueError):
            warnings.append(f"Ignored non-numeric {m_type or 'measurement'} value.")
            continue

        if m_date is None:
            warnings.append(f"Ignored {m_type} measurement with invalid date.")
            continue

        bounds = MEASUREMENT_BOUNDS.get(m_type)
        if bounds and (val < bounds[0] or val > bounds[1]):
            out_of_bounds_count += 1
            warnings.append(
                f"Excluded {m_type} measurement ({val} on {m_date.isoformat()}) outside valid range {bounds[0]}-{bounds[1]}."
            )
            continue

        key = (m_type, m_date.isoformat())
        if key in seen:
            duplicate_count += 1
            continue
        seen.add(key)

        cleaned.append({
            **row,
            "measurement_type": m_type,
            "value": val,
            "parsed_date": m_date,
        })

    if duplicate_count > 0:
        warnings.append(
            f"Detected {duplicate_count} duplicate same-day body measurement entry/entries; kept earliest validated entry."
        )

    cleaned.sort(key=lambda r: r["parsed_date"])
    return cleaned, warnings
