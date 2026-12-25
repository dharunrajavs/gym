"""Unit tests for OLS measurement regression and goal classifications."""

from __future__ import annotations

import pytest

from app.progress import analyze_fitness_progress, analyze_goals, analyze_measurements
from app.schemas import (
    CleanBodyMeasurement,
    CleanFitnessGoal,
    GoalClassification,
    GoalDirection,
    MeasurementPoint,
    MeasurementTrendDirection,
    MeasurementType,
)


def test_ols_regression_exact_weekly_rate() -> None:
    # Exact linear decrease of -0.1 kg/day => -0.7 kg/week
    # Intentionally unsorted input to verify chronological ordering
    measurements = [
        CleanBodyMeasurement(measurement_type=MeasurementType.WEIGHT, measurement_value=78.6, measurement_date="2026-12-15"),
        CleanBodyMeasurement(measurement_type=MeasurementType.WEIGHT, measurement_value=80.0, measurement_date="2026-12-01"),
        CleanBodyMeasurement(measurement_type=MeasurementType.WEIGHT, measurement_value=79.3, measurement_date="2026-12-08"),
        # Future measurement must be excluded
        CleanBodyMeasurement(measurement_type=MeasurementType.WEIGHT, measurement_value=75.0, measurement_date="2026-12-25"),
    ]
    trends, _, future_excluded = analyze_measurements(measurements, effective_end_str="2026-12-16")
    assert future_excluded == 1
    assert len(trends) == 1
    weight = trends[0]
    assert weight.first_value == 80.0
    assert weight.latest_value == 78.6
    assert weight.total_change == pytest.approx(-1.4, abs=1e-4)
    assert weight.ols_slope_per_day == pytest.approx(-0.1, abs=1e-6)
    assert weight.weekly_rate_of_change == pytest.approx(-0.7, abs=1e-4)
    assert weight.r_squared == pytest.approx(1.0, abs=1e-4)
    assert weight.trend_direction == MeasurementTrendDirection.DECREASING


def test_goal_classifications_and_clamping() -> None:
    history = {
        "waist": [
            MeasurementPoint(date="2026-12-01", value=90.0),
            MeasurementPoint(date="2026-12-07", value=90.05),
            MeasurementPoint(date="2026-12-14", value=90.02),
        ]
    }
    goals = [
        # Achieved & clamped at 150%
        CleanFitnessGoal(
            goal_id="G-ACH", goal_type="weight", starting_value=80.0, target_value=70.0, current_value=60.0, goal_direction=GoalDirection.DECREASE
        ),
        # Diverging & clamped at -50%
        CleanFitnessGoal(
            goal_id="G-DIV", goal_type="weight", starting_value=80.0, target_value=70.0, current_value=90.0, goal_direction=GoalDirection.DECREASE
        ),
        # Stalled across 3 measurements with change < 0.2
        CleanFitnessGoal(
            goal_id="G-STALL", goal_type="waist", starting_value=90.5, target_value=82.0, current_value=90.02, goal_direction=GoalDirection.DECREASE
        ),
        # On track (INCREASE direction respected)
        CleanFitnessGoal(
            goal_id="G-INC", goal_type="chest", starting_value=95.0, target_value=105.0, current_value=100.0, goal_direction=GoalDirection.INCREASE
        ),
        # Missing numeric value -> INSUFFICIENT_DATA
        CleanFitnessGoal(
            goal_id="G-MISS", goal_type="body_fat", starting_value=20.0, target_value=None, current_value=18.0, goal_direction=GoalDirection.DECREASE
        ),
    ]
    results = {g.goal_id: g for g in analyze_goals(goals, history)}

    assert results["G-ACH"].classification == GoalClassification.ACHIEVED
    assert results["G-ACH"].progress_pct == 150.0

    assert results["G-DIV"].classification == GoalClassification.DIVERGING
    assert results["G-DIV"].progress_pct == -50.0

    assert results["G-STALL"].classification == GoalClassification.STALLED
    assert results["G-STALL"].measurement_count_used == 3

    assert results["G-INC"].classification == GoalClassification.ON_TRACK
    assert results["G-INC"].progress_pct == 50.0

    assert results["G-MISS"].classification == GoalClassification.INSUFFICIENT_DATA


def test_combined_progress_counts() -> None:
    measurements = [
        CleanBodyMeasurement(measurement_type=MeasurementType.BODY_FAT, measurement_value=20.0, measurement_date="2026-12-01"),
        CleanBodyMeasurement(measurement_type=MeasurementType.BODY_FAT, measurement_value=20.0, measurement_date="2026-12-10"),
    ]
    res = analyze_fitness_progress(measurements, [], effective_end_str="2026-12-14")
    assert res.total_valid_measurements_in_period == 2
    assert res.measurements[0].trend_direction == MeasurementTrendDirection.STABLE
