"""Body measurement OLS trend regression and fitness goal tracking module."""

from __future__ import annotations

from datetime import date
from typing import Dict, List, Optional, Tuple

import numpy as np
from sklearn.linear_model import LinearRegression

from app.config import (
    GOAL_ACHIEVED_THRESHOLD_PCT,
    GOAL_DIVERGING_THRESHOLD,
    GOAL_PROGRESS_MAX_PCT,
    GOAL_PROGRESS_MIN_PCT,
    GOAL_STALLED_DELTA_THRESHOLD,
    GOAL_STALLED_MIN_MEASUREMENTS,
    MEASUREMENT_UNITS,
)
from app.schemas import (
    CleanBodyMeasurement,
    CleanFitnessGoal,
    FitnessProgressAnalytics,
    GoalClassification,
    GoalDirection,
    GoalProgressResult,
    MeasurementPoint,
    MeasurementTrend,
    MeasurementTrendDirection,
    MeasurementType,
)
from app.validation import parse_iso_date

_STABLE_WEEKLY_RATE_EPS = 0.01
_STABLE_TOTAL_CHANGE_EPS = 0.05


def _fit_ols_trend(
    points: List[Tuple[date, float]],
) -> Tuple[Optional[float], Optional[float], Optional[float], MeasurementTrendDirection]:
    """Run Ordinary Least Squares linear regression using elapsed days as x.

    Weekly Rate = Regression Slope * 7.
    """
    if len(points) < 2:
        return None, None, None, MeasurementTrendDirection.INSUFFICIENT_DATA

    origin = points[0][0]
    x_days = np.array([(dt - origin).days for dt, _ in points], dtype=np.float64).reshape(-1, 1)
    y_vals = np.array([val for _, val in points], dtype=np.float64)

    if np.ptp(x_days) == 0:
        return None, None, None, MeasurementTrendDirection.INSUFFICIENT_DATA

    model = LinearRegression()
    model.fit(x_days, y_vals)

    slope_per_day = float(model.coef_[0])
    weekly_rate = slope_per_day * 7.0
    total_change = float(y_vals[-1] - y_vals[0])

    ss_tot = float(np.sum((y_vals - np.mean(y_vals)) ** 2))
    if ss_tot == 0.0:
        r_squared = 1.0
    else:
        r_squared = max(0.0, min(1.0, float(model.score(x_days, y_vals))))

    if abs(weekly_rate) < _STABLE_WEEKLY_RATE_EPS or abs(total_change) < _STABLE_TOTAL_CHANGE_EPS:
        direction = MeasurementTrendDirection.STABLE
    elif weekly_rate > 0:
        direction = MeasurementTrendDirection.INCREASING
    else:
        direction = MeasurementTrendDirection.DECREASING

    return (
        round(slope_per_day, 6),
        round(weekly_rate, 4),
        round(r_squared, 4),
        direction,
    )


def analyze_measurements(
    measurements: List[CleanBodyMeasurement],
    effective_end_str: str,
) -> Tuple[List[MeasurementTrend], Dict[str, List[MeasurementPoint]], int]:
    """Analyze chronologically ordered body measurements using OLS regression."""
    effective_end = parse_iso_date(effective_end_str)
    assert effective_end is not None, "effective_end_str must be a valid YYYY-MM-DD date"

    grouped: Dict[MeasurementType, List[Tuple[date, float]]] = {}
    future_excluded = 0

    for item in measurements:
        dt = parse_iso_date(item.measurement_date)
        if dt is None:
            continue
        if dt > effective_end:
            future_excluded += 1
            continue
        grouped.setdefault(item.measurement_type, []).append((dt, item.measurement_value))

    trends: List[MeasurementTrend] = []
    history_by_type: Dict[str, List[MeasurementPoint]] = {}

    for m_type in sorted(grouped.keys(), key=lambda t: t.value):
        ordered = sorted(grouped[m_type], key=lambda pair: pair[0])
        first_dt, first_val = ordered[0]
        latest_dt, latest_val = ordered[-1]
        total_change = round(latest_val - first_val, 4)

        slope_day, weekly_rate, r_squared, trend_direction = _fit_ols_trend(ordered)
        points = [
            MeasurementPoint(date=dt.isoformat(), value=val)
            for dt, val in ordered
        ]
        history_by_type[m_type.value] = points

        trends.append(
            MeasurementTrend(
                measurement_type=m_type,
                unit=MEASUREMENT_UNITS.get(m_type.value, ""),
                measurement_count=len(ordered),
                first_date=first_dt.isoformat(),
                first_value=first_val,
                latest_date=latest_dt.isoformat(),
                latest_value=latest_val,
                total_change=total_change,
                ols_slope_per_day=slope_day,
                weekly_rate_of_change=weekly_rate,
                r_squared=r_squared,
                trend_direction=trend_direction,
                history=points,
            )
        )

    return trends, history_by_type, future_excluded


def _clamp_goal_progress(raw_pct: float) -> float:
    return round(max(GOAL_PROGRESS_MIN_PCT, min(GOAL_PROGRESS_MAX_PCT, raw_pct)), 2)


def analyze_goals(
    goals: List[CleanFitnessGoal],
    measurement_history_by_type: Dict[str, List[MeasurementPoint]],
) -> List[GoalProgressResult]:
    """Evaluate progress and classify each trainee fitness goal."""
    results: List[GoalProgressResult] = []

    for goal in goals:
        matching_points = measurement_history_by_type.get(goal.goal_type, [])
        if goal.start_date:
            filtered = [p for p in matching_points if p.date >= goal.start_date]
            if filtered:
                matching_points = filtered

        measurement_count = len(matching_points)
        measurement_change: Optional[float] = (
            round(matching_points[-1].value - matching_points[0].value, 4)
            if measurement_count >= 2
            else None
        )

        # Resolve starting, target, and current values
        start_val = goal.starting_value
        if start_val is None and matching_points:
            start_val = matching_points[0].value

        target_val = goal.target_value

        current_val = goal.current_value
        current_source: Optional[str] = "goal_record" if current_val is not None else None
        if current_val is None and matching_points:
            current_val = matching_points[-1].value
            current_source = "latest_measurement"

        # Resolve goal direction (respect explicit direction first)
        direction = goal.goal_direction
        if direction is None and start_val is not None and target_val is not None:
            if target_val > start_val:
                direction = GoalDirection.INCREASE
            elif target_val < start_val:
                direction = GoalDirection.DECREASE

        if (
            start_val is None
            or target_val is None
            or current_val is None
            or direction is None
        ):
            results.append(
                GoalProgressResult(
                    goal_id=goal.goal_id,
                    goal_type=goal.goal_type,
                    goal_direction=direction,
                    starting_value=start_val,
                    target_value=target_val,
                    current_value=current_val,
                    current_value_source=current_source,
                    start_date=goal.start_date,
                    target_date=goal.target_date,
                    measurement_count_used=measurement_count,
                    measurement_change=measurement_change,
                    raw_progress_pct=None,
                    progress_pct=None,
                    classification=GoalClassification.INSUFFICIENT_DATA,
                    explanation=(
                        f"Goal '{goal.goal_id}' ({goal.goal_type}) lacks sufficient numeric "
                        "values or direction to calculate progress reliably."
                    ),
                )
            )
            continue

        if direction == GoalDirection.DECREASE:
            denominator = start_val - target_val
            numerator = start_val - current_val
        else:
            denominator = target_val - start_val
            numerator = current_val - start_val

        if denominator == 0:
            raw_pct = 100.0 if current_val == target_val else 0.0
        elif denominator < 0:
            # Explicit direction conflicts with start vs. target configuration
            results.append(
                GoalProgressResult(
                    goal_id=goal.goal_id,
                    goal_type=goal.goal_type,
                    goal_direction=direction,
                    starting_value=start_val,
                    target_value=target_val,
                    current_value=current_val,
                    current_value_source=current_source,
                    start_date=goal.start_date,
                    target_date=goal.target_date,
                    measurement_count_used=measurement_count,
                    measurement_change=measurement_change,
                    raw_progress_pct=None,
                    progress_pct=None,
                    classification=GoalClassification.INSUFFICIENT_DATA,
                    explanation=(
                        f"Goal '{goal.goal_id}' has direction {direction.value}, which conflicts "
                        f"with starting_value ({start_val}) and target_value ({target_val})."
                    ),
                )
            )
            continue
        else:
            raw_pct = (numerator / denominator) * 100.0

        progress_pct = _clamp_goal_progress(raw_pct)

        # Change used for stalled evaluation across at least 3 measurements
        observed_change = (
            abs(measurement_change)
            if measurement_change is not None
            else abs(current_val - start_val)
        )

        # Exact classification precedence: ACHIEVED -> DIVERGING -> STALLED -> ON_TRACK
        if progress_pct >= GOAL_ACHIEVED_THRESHOLD_PCT:
            classification = GoalClassification.ACHIEVED
            explanation = (
                f"Goal '{goal.goal_id}' ({goal.goal_type}) reached {progress_pct:.1f}% progress "
                f"(current {current_val} vs. target {target_val})."
            )
        elif raw_pct < GOAL_DIVERGING_THRESHOLD:
            classification = GoalClassification.DIVERGING
            explanation = (
                f"Goal '{goal.goal_id}' ({goal.goal_type}) is moving away from its target "
                f"(progress {progress_pct:.1f}%, direction {direction.value}, "
                f"start {start_val}, current {current_val}, target {target_val})."
            )
        elif (
            measurement_count >= GOAL_STALLED_MIN_MEASUREMENTS
            and observed_change < GOAL_STALLED_DELTA_THRESHOLD
        ):
            classification = GoalClassification.STALLED
            explanation = (
                f"Goal '{goal.goal_id}' ({goal.goal_type}) shows minimal net change "
                f"({observed_change:.3f} < {GOAL_STALLED_DELTA_THRESHOLD}) across "
                f"{measurement_count} measurements."
            )
        else:
            classification = GoalClassification.ON_TRACK
            explanation = (
                f"Goal '{goal.goal_id}' ({goal.goal_type}) is at {progress_pct:.1f}% progress "
                f"toward target {target_val} ({direction.value})."
            )

        results.append(
            GoalProgressResult(
                goal_id=goal.goal_id,
                goal_type=goal.goal_type,
                goal_direction=direction,
                starting_value=start_val,
                target_value=target_val,
                current_value=current_val,
                current_value_source=current_source,
                start_date=goal.start_date,
                target_date=goal.target_date,
                measurement_count_used=measurement_count,
                measurement_change=measurement_change,
                raw_progress_pct=round(raw_pct, 2),
                progress_pct=progress_pct,
                classification=classification,
                explanation=explanation,
            )
        )

    return results


def analyze_fitness_progress(
    measurements: List[CleanBodyMeasurement],
    goals: List[CleanFitnessGoal],
    effective_end_str: str,
) -> FitnessProgressAnalytics:
    """Combine OLS body measurement trend analysis with fitness goal evaluation."""
    trends, history_by_type, future_excluded = analyze_measurements(
        measurements, effective_end_str
    )
    goal_results = analyze_goals(goals, history_by_type)
    total_valid_in_period = sum(t.measurement_count for t in trends)

    return FitnessProgressAnalytics(
        measurements=trends,
        goals=goal_results,
        total_valid_measurements_in_period=total_valid_in_period,
        future_measurements_excluded=future_excluded,
    )
