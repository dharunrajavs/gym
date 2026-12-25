"""Unit tests for data validation, normalization, deduplication, and bounds."""

from __future__ import annotations

from app.schemas import AnalysisRequest, MeasurementType, WorkoutStatus
from app.validation import parse_iso_date, validate_and_clean


def test_parse_iso_date_strict() -> None:
    assert parse_iso_date("2026-12-14") is not None
    assert parse_iso_date("2026-2-5") is None
    assert parse_iso_date("2026/12/14") is None
    assert parse_iso_date("2026-02-30") is None
    assert parse_iso_date("not-a-date") is None
    assert parse_iso_date(None) is None


def test_deduplication_and_unknown_status_normalization() -> None:
    req = AnalysisRequest(
        as_of_date="2026-12-14",
        workout_schedule=[
            {"schedule_id": "S1", "workout_date": "2026-12-10", "assigned_workout": "Run", "workout_status": "COMPLETED"},
            {"schedule_id": "S1", "workout_date": "2026-12-10", "assigned_workout": "Run", "workout_status": "COMPLETED"},
            {"schedule_id": "S2", "workout_date": "2026-12-11", "assigned_workout": "Lift", "workout_status": "MYSTERY_STATUS"},
            {"schedule_id": "S3", "workout_date": "2026-99-99", "assigned_workout": "Bad Date", "workout_status": "COMPLETED"},
        ],
        workout_logs=[
            {"workout_log_id": "L1", "schedule_id": "S1", "log_date": "2026-12-10", "completion_status": "COMPLETED", "workout_duration": 45},
            {"workout_log_id": "L2", "schedule_id": "S1", "log_date": "2026-12-10", "completion_status": "COMPLETED", "workout_duration": 50},
            {"workout_log_id": "L3", "schedule_id": None, "log_date": "2026-12-11", "completion_status": "DONE", "workout_duration": 30},
            {"workout_log_id": "L3", "schedule_id": None, "log_date": "2026-12-11", "completion_status": "DONE", "workout_duration": 35},
        ],
    )
    res = validate_and_clean(req)
    assert len(res.cleaned.workout_schedule) == 2
    assert res.cleaned.workout_schedule[1].workout_status == WorkoutStatus.UNREPORTED
    assert len(res.cleaned.workout_logs) == 2
    assert res.cleaned.workout_logs[0].workout_duration == 50.0
    assert res.cleaned.workout_logs[1].workout_duration == 35.0
    assert res.reporting_consistency.duplicate_records_removed == 3
    assert res.reporting_consistency.invalid_records_removed == 1
    assert res.reporting_consistency.unknown_statuses_normalized == 1

    codes = {w.code for w in res.warnings}
    assert "DUPLICATE_SCHEDULE_RECORD" in codes
    assert "DUPLICATE_WORKOUT_LOG" in codes
    assert "UNKNOWN_WORKOUT_STATUS" in codes
    assert "INVALID_DATE" in codes


def test_invalid_workout_durations_cleared() -> None:
    req = AnalysisRequest(
        as_of_date="2026-12-14",
        workout_schedule=[
            {"schedule_id": f"S{i}", "workout_date": f"2026-12-0{i}", "assigned_workout": "W", "workout_status": "COMPLETED"}
            for i in range(1, 6)
        ],
        workout_logs=[
            {"workout_log_id": "L1", "schedule_id": "S1", "log_date": "2026-12-01", "completion_status": "COMPLETED", "workout_duration": -5},
            {"workout_log_id": "L2", "schedule_id": "S2", "log_date": "2026-12-02", "completion_status": "COMPLETED", "workout_duration": 361},
            {"workout_log_id": "L3", "schedule_id": "S3", "log_date": "2026-12-03", "completion_status": "COMPLETED", "workout_duration": "abc"},
            {"workout_log_id": "L4", "schedule_id": "S4", "log_date": "2026-12-04", "completion_status": "COMPLETED", "workout_duration": 0},
            {"workout_log_id": "L5", "schedule_id": "S5", "log_date": "2026-12-05", "completion_status": "COMPLETED", "workout_duration": 360},
        ],
    )
    res = validate_and_clean(req)
    by_id = {l.workout_log_id: l.workout_duration for l in res.cleaned.workout_logs}
    assert by_id["L1"] is None
    assert by_id["L2"] is None
    assert by_id["L3"] is None
    assert by_id["L4"] == 0.0
    assert by_id["L5"] == 360.0
    assert res.reporting_consistency.invalid_durations_cleared == 3


def test_measurement_bounds_and_invalid_values() -> None:
    req = AnalysisRequest(
        as_of_date="2026-12-14",
        body_measurements=[
            # Valid inclusive boundaries
            {"measurement_type": "weight", "measurement_value": 30, "measurement_date": "2026-12-01"},
            {"measurement_type": "weight", "measurement_value": 280, "measurement_date": "2026-12-02"},
            {"measurement_type": "waist", "measurement_value": 40, "measurement_date": "2026-12-01"},
            {"measurement_type": "chest", "measurement_value": 200, "measurement_date": "2026-12-01"},
            {"measurement_type": "body fat", "measurement_value": 3, "measurement_date": "2026-12-01"},
            {"measurement_type": "resting heart rate", "measurement_value": 180, "measurement_date": "2026-12-01"},
            # Invalid / out-of-bounds
            {"measurement_type": "weight", "measurement_value": 29.9, "measurement_date": "2026-12-03"},
            {"measurement_type": "waist", "measurement_value": 201, "measurement_date": "2026-12-03"},
            {"measurement_type": "chest", "measurement_value": 49, "measurement_date": "2026-12-03"},
            {"measurement_type": "body_fat", "measurement_value": 66, "measurement_date": "2026-12-03"},
            {"measurement_type": "resting_heart_rate", "measurement_value": 31, "measurement_date": "2026-12-03"},
            {"measurement_type": "weight", "measurement_value": "not-num", "measurement_date": "2026-12-04"},
            {"measurement_type": "bicep", "measurement_value": 35, "measurement_date": "2026-12-04"},
            {"measurement_type": "weight", "measurement_value": True, "measurement_date": "2026-12-05"},
        ],
    )
    res = validate_and_clean(req)
    assert len(res.cleaned.body_measurements) == 6
    assert {m.measurement_type for m in res.cleaned.body_measurements} == {
        MeasurementType.WEIGHT,
        MeasurementType.WAIST,
        MeasurementType.CHEST,
        MeasurementType.BODY_FAT,
        MeasurementType.RESTING_HEART_RATE,
    }
    codes = {w.code for w in res.warnings}
    assert "OUT_OF_BOUNDS_MEASUREMENT" in codes
    assert "INVALID_MEASUREMENT_VALUE" in codes
    assert "UNSUPPORTED_MEASUREMENT_TYPE" in codes


def test_adherence_threshold_clamping_warning() -> None:
    req_low = AnalysisRequest(as_of_date="2026-12-14", config={"adherence_drop_threshold_pct": 1})
    res_low = validate_and_clean(req_low)
    assert res_low.effective_adherence_drop_threshold_pct == 5.0
    assert any(w.code == "ADHERENCE_THRESHOLD_CLAMPED" for w in res_low.warnings)

    req_high = AnalysisRequest(as_of_date="2026-12-14", config={"adherence_drop_threshold_pct": 90})
    res_high = validate_and_clean(req_high)
    assert res_high.effective_adherence_drop_threshold_pct == 50.0
    assert any(w.code == "ADHERENCE_THRESHOLD_CLAMPED" for w in res_high.warnings)
