"""Fitness progress and goal alignment trend analysis."""
from __future__ import annotations

from typing import Any, Dict, List, Optional


def _linear_slope(points: List[tuple[int, float]]) -> Optional[float]:
    if len(points) < 2:
        return None
    n = len(points)
    mx = sum(p[0] for p in points) / n
    my = sum(p[1] for p in points) / n
    denom = sum((p[0] - mx) ** 2 for p in points)
    if denom == 0:
        return 0.0
    numer = sum((p[0] - mx) * (p[1] - my) for p in points)
    return numer / denom


def analyze_progress_trends(
    cleaned_measurements: List[Dict[str, Any]],
    goals: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Analyze body measurement time-series and compare against individual fitness goals."""
    by_type: Dict[str, List[Dict[str, Any]]] = {}
    for m in cleaned_measurements:
        m_type = m["measurement_type"]
        by_type.setdefault(m_type, []).append(m)

    measurement_trends: Dict[str, Any] = {}
    for m_type, rows in by_type.items():
        rows.sort(key=lambda r: r["parsed_date"])
        first = rows[0]
        latest = rows[-1]
        delta = round(latest["value"] - first["value"], 2)
        base_date = first["parsed_date"]
        pts = [((r["parsed_date"] - base_date).days, r["value"]) for r in rows]
        slope_per_day = _linear_slope(pts)
        slope_per_week = round(slope_per_day * 7.0, 2) if slope_per_day is not None else None

        measurement_trends[m_type] = {
            "count": len(rows),
            "unit": latest.get("unit") or "",
            "first_date": first["parsed_date"].isoformat(),
            "first_value": first["value"],
            "latest_date": latest["parsed_date"].isoformat(),
            "latest_value": latest["value"],
            "total_change": delta,
            "weekly_rate": slope_per_week,
            "observations": [
                {"date": r["parsed_date"].isoformat(), "value": r["value"]}
                for r in rows
            ],
        }

    goal_evaluations: List[Dict[str, Any]] = []
    divergent_goals: List[Dict[str, Any]] = []

    for g in goals:
        start_val = g.get("starting_value")
        target_val = g.get("target_value")
        current_val = g.get("current_value")
        unit = str(g.get("unit") or "")

        # Prefer latest recorded measurement if weight/waist/body-fat goal matches
        title_lower = str(g.get("title") or "").lower()
        category = str(g.get("category") or "").upper()
        matched_trend = None
        if "weight" in title_lower or category == "WEIGHT_MANAGEMENT":
            matched_trend = measurement_trends.get("WEIGHT")
        elif "waist" in title_lower:
            matched_trend = measurement_trends.get("WAIST")
        elif "body fat" in title_lower:
            matched_trend = measurement_trends.get("BODY_FAT")

        if matched_trend is not None:
            current_val = matched_trend["latest_value"]

        progress_pct: Optional[float] = None
        direction_status = "ON_TRACK"

        if (
            start_val is not None
            and target_val is not None
            and current_val is not None
            and float(target_val) != float(start_val)
        ):
            s_v = float(start_val)
            t_v = float(target_val)
            c_v = float(current_val)
            raw_pct = ((c_v - s_v) / (t_v - s_v)) * 100.0
            progress_pct = round(max(-50.0, min(150.0, raw_pct)), 1)

            desired_dir = 1 if t_v > s_v else -1
            actual_diff = c_v - s_v
            if (desired_dir < 0 and actual_diff > 0.5) or (desired_dir > 0 and actual_diff < -0.5):
                direction_status = "DIVERGING"
            elif abs(actual_diff) < 0.2 and (matched_trend and matched_trend["count"] >= 3):
                direction_status = "STALLED"
            elif progress_pct >= 100.0:
                direction_status = "ACHIEVED"

        eval_obj = {
            "goal_id": g.get("id"),
            "title": g.get("title"),
            "category": category,
            "starting_value": start_val,
            "target_value": target_val,
            "current_value": current_val,
            "unit": unit,
            "progress_percentage": progress_pct,
            "trend_status": direction_status,
        }
        goal_evaluations.append(eval_obj)
        if direction_status in {"DIVERGING", "STALLED"}:
            divergent_goals.append(eval_obj)

    return {
        "measurement_trends": measurement_trends,
        "goal_evaluations": goal_evaluations,
        "divergent_goals": divergent_goals,
    }
