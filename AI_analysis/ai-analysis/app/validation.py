"""Data validation, normalization, deduplication, and cleaning module."""

from __future__ import annotations

import math
import re
from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple

from app.config import (
    MAX_WORKOUT_DURATION_MINUTES,
    MEASUREMENT_ALIASES,
    MEASUREMENT_BOUNDS,
    MIN_WORKOUT_DURATION_MINUTES,
    WORKOUT_STATUS_ALIASES,
    clamp_adherence_threshold,
)
from app.schemas import (
    AnalysisRequest,
    CleanBodyMeasurement,
    CleanedDataset,
    CleanFitnessGoal,
    CleanProgressFeedback,
    CleanWorkoutLog,
    CleanWorkoutSchedule,
    GoalDirection,
    MeasurementType,
    ReportingConsistency,
    ValidationResult,
    ValidationWarning,
    WarningSeverity,
    WorkoutStatus,
)

_DATE_REGEX = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def parse_iso_date(raw: Any) -> Optional[date]:
    """Strictly parse a YYYY-MM-DD date string; return None if invalid."""
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not _DATE_REGEX.match(text):
        return None
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError:
        return None


def parse_finite_float(raw: Any) -> Optional[float]:
    """Parse a finite float value, rejecting booleans, NaN, and infinity."""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val if math.isfinite(val) else None
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return None
        try:
            val = float(text)
        except ValueError:
            return None
        return val if math.isfinite(val) else None
    return None


def normalize_workout_status(raw: Any) -> Tuple[WorkoutStatus, bool]:
    """Normalize raw status strings to WorkoutStatus.

    Returns (normalized_status, was_unknown).
    Blank/None statuses become UNREPORTED without being treated as invalid tokens.
    Non-empty unrecognized statuses become UNREPORTED with was_unknown=True.
    """
    if raw is None:
        return WorkoutStatus.UNREPORTED, False
    if not isinstance(raw, str):
        return WorkoutStatus.UNREPORTED, True
    token = raw.strip().upper().replace("-", "_").replace(" ", "_")
    if not token:
        return WorkoutStatus.UNREPORTED, False
    mapped = WORKOUT_STATUS_ALIASES.get(token)
    if mapped is not None:
        return WorkoutStatus(mapped), False
    return WorkoutStatus.UNREPORTED, True


def normalize_measurement_type(raw: Any) -> Optional[MeasurementType]:
    """Map raw measurement type labels to supported MeasurementType enums."""
    if not isinstance(raw, str):
        return None
    token = raw.strip().lower().replace("-", "_").replace(" ", "_")
    canonical = MEASUREMENT_ALIASES.get(token)
    if canonical is None:
        return None
    return MeasurementType(canonical)


def normalize_goal_direction(raw: Any) -> Tuple[Optional[GoalDirection], bool]:
    """Normalize goal direction strings. Returns (direction, was_invalid)."""
    if raw is None:
        return None, False
    if not isinstance(raw, str):
        return None, True
    token = raw.strip().upper().replace("-", "_").replace(" ", "_")
    if not token:
        return None, False
    if token in {"INCREASE", "UP", "GAIN", "HIGHER", "MAXIMIZE"}:
        return GoalDirection.INCREASE, False
    if token in {"DECREASE", "DOWN", "LOSS", "LOSE", "LOWER", "REDUCE", "MINIMIZE"}:
        return GoalDirection.DECREASE, False
    return None, True


def _clean_text(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    if not isinstance(raw, str):
        return str(raw).strip() or None
    text = raw.strip()
    return text if text else None


def validate_and_clean(request: AnalysisRequest) -> ValidationResult:
    """Validate, normalize, deduplicate, and clean all incoming trainee data."""
    warnings: List[ValidationWarning] = []
    consistency = ReportingConsistency(
        total_raw_schedules=len(request.workout_schedule),
        total_raw_logs=len(request.workout_logs),
        total_raw_measurements=len(request.body_measurements),
        total_raw_goals=len(request.fitness_goals),
        total_raw_feedback=len(request.progress_feedback),
    )

    # 1. Threshold clamping
    raw_threshold = request.config.adherence_drop_threshold_pct if request.config else None
    effective_threshold, threshold_clamped = clamp_adherence_threshold(raw_threshold)
    if threshold_clamped:
        warnings.append(
            ValidationWarning(
                code="ADHERENCE_THRESHOLD_CLAMPED",
                severity=WarningSeverity.LOW,
                entity="config",
                field="adherence_drop_threshold_pct",
                message=(
                    f"Configured adherence drop threshold ({raw_threshold}) was clamped "
                    f"to {effective_threshold:.1f}% (allowed range: 5% to 50%)."
                ),
                raw_value=raw_threshold,
            )
        )

    # 2. Reference date boundaries
    parsed_as_of = parse_iso_date(request.as_of_date) if request.as_of_date else None
    if request.as_of_date and parsed_as_of is None:
        warnings.append(
            ValidationWarning(
                code="INVALID_AS_OF_DATE",
                severity=WarningSeverity.MEDIUM,
                entity="request",
                field="as_of_date",
                message="Invalid as_of_date; expected YYYY-MM-DD. Defaulted to system today.",
                raw_value=request.as_of_date,
            )
        )
    effective_as_of = parsed_as_of or date.today()

    parsed_end = parse_iso_date(request.analysis_end_date) if request.analysis_end_date else None
    if request.analysis_end_date and parsed_end is None:
        warnings.append(
            ValidationWarning(
                code="INVALID_ANALYSIS_END_DATE",
                severity=WarningSeverity.MEDIUM,
                entity="request",
                field="analysis_end_date",
                message="Invalid analysis_end_date; expected YYYY-MM-DD. Defaulted to as_of_date.",
                raw_value=request.analysis_end_date,
            )
        )
    effective_end = min(parsed_end, effective_as_of) if parsed_end else effective_as_of

    parsed_start = (
        parse_iso_date(request.analysis_start_date) if request.analysis_start_date else None
    )
    if request.analysis_start_date and parsed_start is None:
        warnings.append(
            ValidationWarning(
                code="INVALID_ANALYSIS_START_DATE",
                severity=WarningSeverity.MEDIUM,
                entity="request",
                field="analysis_start_date",
                message="Invalid analysis_start_date; expected YYYY-MM-DD. Period start will be inferred.",
                raw_value=request.analysis_start_date,
            )
        )
    elif parsed_start and parsed_start > effective_end:
        warnings.append(
            ValidationWarning(
                code="INVALID_DATE_RANGE",
                severity=WarningSeverity.MEDIUM,
                entity="request",
                field="analysis_start_date",
                message=(
                    f"analysis_start_date ({parsed_start.isoformat()}) is after "
                    f"effective end date ({effective_end.isoformat()}). Period start ignored."
                ),
                raw_value=request.analysis_start_date,
            )
        )
        parsed_start = None

    # 3. Clean & deduplicate workout schedule
    schedules_by_key: Dict[str, CleanWorkoutSchedule] = {}
    for idx, item in enumerate(request.workout_schedule):
        raw_id = _clean_text(item.schedule_id)
        parsed_date = parse_iso_date(item.workout_date)
        if parsed_date is None:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="INVALID_DATE",
                    severity=WarningSeverity.MEDIUM,
                    entity="workout_schedule",
                    record_id=raw_id or f"index:{idx}",
                    field="workout_date",
                    message="Workout schedule removed due to invalid or missing YYYY-MM-DD workout_date.",
                    raw_value=item.workout_date,
                )
            )
            continue

        assigned = _clean_text(item.assigned_workout) or "Unspecified Workout"
        if not _clean_text(item.assigned_workout):
            warnings.append(
                ValidationWarning(
                    code="MISSING_ASSIGNED_WORKOUT",
                    severity=WarningSeverity.LOW,
                    entity="workout_schedule",
                    record_id=raw_id or f"index:{idx}",
                    field="assigned_workout",
                    message="Workout schedule is missing assigned_workout; labeled 'Unspecified Workout'.",
                    raw_value=item.assigned_workout,
                )
            )

        status, was_unknown = normalize_workout_status(item.workout_status)
        if was_unknown:
            consistency.unknown_statuses_normalized += 1
            warnings.append(
                ValidationWarning(
                    code="UNKNOWN_WORKOUT_STATUS",
                    severity=WarningSeverity.LOW,
                    entity="workout_schedule",
                    record_id=raw_id or f"index:{idx}",
                    field="workout_status",
                    message=(
                        f"Unknown workout_status '{item.workout_status}' converted to UNREPORTED."
                    ),
                    raw_value=item.workout_status,
                )
            )

        dedup_key = raw_id if raw_id else f"fallback:{parsed_date.isoformat()}:{assigned.lower()}"
        schedule_id = raw_id if raw_id else f"auto-sched-{idx}"
        if not raw_id:
            warnings.append(
                ValidationWarning(
                    code="MISSING_SCHEDULE_ID",
                    severity=WarningSeverity.LOW,
                    entity="workout_schedule",
                    record_id=schedule_id,
                    field="schedule_id",
                    message=f"Missing schedule_id; assigned fallback identifier '{schedule_id}'.",
                    raw_value=item.schedule_id,
                )
            )

        cleaned_item = CleanWorkoutSchedule(
            schedule_id=schedule_id,
            workout_date=parsed_date.isoformat(),
            assigned_workout=assigned,
            scheduled_workout_details=_clean_text(item.scheduled_workout_details),
            workout_status=status,
        )
        if dedup_key in schedules_by_key:
            consistency.duplicate_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="DUPLICATE_SCHEDULE_RECORD",
                    severity=WarningSeverity.LOW,
                    entity="workout_schedule",
                    record_id=schedule_id,
                    field="schedule_id",
                    message=f"Duplicate workout schedule detected for key '{dedup_key}'; kept latest entry.",
                    raw_value=schedule_id,
                )
            )
        schedules_by_key[dedup_key] = cleaned_item

    clean_schedules = sorted(
        schedules_by_key.values(),
        key=lambda s: (s.workout_date, s.schedule_id),
    )

    # 4. Clean & deduplicate workout logs using (schedule_id, log_date) or fallback key
    logs_by_key: Dict[Tuple[str, ...], CleanWorkoutLog] = {}
    for idx, item in enumerate(request.workout_logs):
        raw_log_id = _clean_text(item.workout_log_id)
        log_id = raw_log_id if raw_log_id else f"auto-log-{idx}"
        sched_id = _clean_text(item.schedule_id)
        parsed_log_date = parse_iso_date(item.log_date)

        if parsed_log_date is None:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="INVALID_DATE",
                    severity=WarningSeverity.MEDIUM,
                    entity="workout_logs",
                    record_id=log_id,
                    field="log_date",
                    message="Workout log removed due to invalid or missing YYYY-MM-DD log_date.",
                    raw_value=item.log_date,
                )
            )
            continue

        status, was_unknown = normalize_workout_status(item.completion_status)
        if was_unknown:
            consistency.unknown_statuses_normalized += 1
            warnings.append(
                ValidationWarning(
                    code="UNKNOWN_WORKOUT_STATUS",
                    severity=WarningSeverity.LOW,
                    entity="workout_logs",
                    record_id=log_id,
                    field="completion_status",
                    message=(
                        f"Unknown completion_status '{item.completion_status}' converted to UNREPORTED."
                    ),
                    raw_value=item.completion_status,
                )
            )

        clean_duration: Optional[float] = None
        if item.workout_duration is not None and str(item.workout_duration).strip() != "":
            parsed_duration = parse_finite_float(item.workout_duration)
            if (
                parsed_duration is None
                or parsed_duration < MIN_WORKOUT_DURATION_MINUTES
                or parsed_duration > MAX_WORKOUT_DURATION_MINUTES
            ):
                consistency.invalid_durations_cleared += 1
                warnings.append(
                    ValidationWarning(
                        code="INVALID_WORKOUT_DURATION",
                        severity=WarningSeverity.MEDIUM,
                        entity="workout_logs",
                        record_id=log_id,
                        field="workout_duration",
                        message=(
                            f"Invalid workout_duration '{item.workout_duration}' cleared "
                            f"(allowed range: {int(MIN_WORKOUT_DURATION_MINUTES)} to "
                            f"{int(MAX_WORKOUT_DURATION_MINUTES)} minutes)."
                        ),
                        raw_value=item.workout_duration,
                    )
                )
            else:
                clean_duration = round(parsed_duration, 2)

        dedup_key = (
            ("sched", sched_id, parsed_log_date.isoformat())
            if sched_id
            else (
                ("log_id", raw_log_id, parsed_log_date.isoformat())
                if raw_log_id
                else ("fallback", parsed_log_date.isoformat(), status.value, str(clean_duration))
            )
        )

        cleaned_log = CleanWorkoutLog(
            workout_log_id=log_id,
            schedule_id=sched_id,
            log_date=parsed_log_date.isoformat(),
            completion_status=status,
            workout_duration=clean_duration,
        )
        if dedup_key in logs_by_key:
            consistency.duplicate_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="DUPLICATE_WORKOUT_LOG",
                    severity=WarningSeverity.LOW,
                    entity="workout_logs",
                    record_id=log_id,
                    field="schedule_id,log_date",
                    message=(
                        f"Duplicate workout log detected for ({sched_id or log_id}, "
                        f"{parsed_log_date.isoformat()}); kept latest entry."
                    ),
                    raw_value={"schedule_id": sched_id, "log_date": parsed_log_date.isoformat()},
                )
            )
        logs_by_key[dedup_key] = cleaned_log

    clean_logs = sorted(
        logs_by_key.values(),
        key=lambda log: (log.log_date, log.workout_log_id),
    )

    # Check schedule-log consistency
    schedule_ids = {s.schedule_id for s in clean_schedules}
    logged_schedule_ids = {log.schedule_id for log in clean_logs if log.schedule_id}
    orphan_logs = [
        log for log in clean_logs if log.schedule_id and log.schedule_id not in schedule_ids
    ]
    consistency.orphan_workout_logs = len(orphan_logs)
    for orphan in orphan_logs:
        warnings.append(
            ValidationWarning(
                code="ORPHAN_WORKOUT_LOG",
                severity=WarningSeverity.LOW,
                entity="workout_logs",
                record_id=orphan.workout_log_id,
                field="schedule_id",
                message=(
                    f"Workout log '{orphan.workout_log_id}' references schedule_id "
                    f"'{orphan.schedule_id}' which is absent from workout_schedule."
                ),
                raw_value=orphan.schedule_id,
            )
        )

    non_future_schedule_ids = {
        s.schedule_id
        for s in clean_schedules
        if parse_iso_date(s.workout_date) <= effective_end  # type: ignore[operator]
    }
    consistency.schedules_without_logs = len(non_future_schedule_ids - logged_schedule_ids)

    # 5. Clean & deduplicate body measurements
    measurements_by_key: Dict[Tuple[str, str], CleanBodyMeasurement] = {}
    for idx, item in enumerate(request.body_measurements):
        m_type = normalize_measurement_type(item.measurement_type)
        if m_type is None:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="UNSUPPORTED_MEASUREMENT_TYPE",
                    severity=WarningSeverity.MEDIUM,
                    entity="body_measurements",
                    record_id=f"index:{idx}",
                    field="measurement_type",
                    message=(
                        f"Measurement removed due to unsupported type '{item.measurement_type}'. "
                        f"Supported types: {', '.join(MEASUREMENT_BOUNDS.keys())}."
                    ),
                    raw_value=item.measurement_type,
                )
            )
            continue

        parsed_date = parse_iso_date(item.measurement_date)
        if parsed_date is None:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="INVALID_DATE",
                    severity=WarningSeverity.MEDIUM,
                    entity="body_measurements",
                    record_id=f"{m_type.value}:{idx}",
                    field="measurement_date",
                    message="Measurement removed due to invalid or missing YYYY-MM-DD measurement_date.",
                    raw_value=item.measurement_date,
                )
            )
            continue

        val = parse_finite_float(item.measurement_value)
        if val is None:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="INVALID_MEASUREMENT_VALUE",
                    severity=WarningSeverity.MEDIUM,
                    entity="body_measurements",
                    record_id=f"{m_type.value}:{parsed_date.isoformat()}",
                    field="measurement_value",
                    message=(
                        f"Measurement '{m_type.value}' on {parsed_date.isoformat()} removed "
                        f"because value '{item.measurement_value}' is not a valid finite number."
                    ),
                    raw_value=item.measurement_value,
                )
            )
            continue

        min_bound, max_bound = MEASUREMENT_BOUNDS[m_type.value]
        if val < min_bound or val > max_bound:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="OUT_OF_BOUNDS_MEASUREMENT",
                    severity=WarningSeverity.HIGH,
                    entity="body_measurements",
                    record_id=f"{m_type.value}:{parsed_date.isoformat()}",
                    field="measurement_value",
                    message=(
                        f"Measurement '{m_type.value}' value {val} on {parsed_date.isoformat()} "
                        f"removed because it falls outside software data-quality bounds "
                        f"[{min_bound}, {max_bound}]."
                    ),
                    raw_value=item.measurement_value,
                )
            )
            continue

        dedup_key = (m_type.value, parsed_date.isoformat())
        cleaned_measurement = CleanBodyMeasurement(
            measurement_type=m_type,
            measurement_value=round(val, 4),
            measurement_date=parsed_date.isoformat(),
        )
        if dedup_key in measurements_by_key:
            consistency.duplicate_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="DUPLICATE_MEASUREMENT",
                    severity=WarningSeverity.LOW,
                    entity="body_measurements",
                    record_id=f"{m_type.value}:{parsed_date.isoformat()}",
                    field="measurement_type,measurement_date",
                    message=(
                        f"Duplicate '{m_type.value}' measurement on {parsed_date.isoformat()}; "
                        "kept latest entry."
                    ),
                    raw_value={"type": m_type.value, "date": parsed_date.isoformat()},
                )
            )
        measurements_by_key[dedup_key] = cleaned_measurement

    clean_measurements = sorted(
        measurements_by_key.values(),
        key=lambda m: (m.measurement_type.value, m.measurement_date),
    )

    # 6. Clean & deduplicate fitness goals
    goals_by_key: Dict[str, CleanFitnessGoal] = {}
    for idx, item in enumerate(request.fitness_goals):
        raw_goal_id = _clean_text(item.goal_id)
        goal_id = raw_goal_id if raw_goal_id else f"auto-goal-{idx}"
        raw_type = _clean_text(item.goal_type)
        if not raw_type:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="MISSING_GOAL_TYPE",
                    severity=WarningSeverity.MEDIUM,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="goal_type",
                    message="Fitness goal removed due to missing goal_type.",
                    raw_value=item.goal_type,
                )
            )
            continue

        norm_mtype = normalize_measurement_type(raw_type)
        goal_type = norm_mtype.value if norm_mtype is not None else raw_type.lower().replace(" ", "_")

        start_val = parse_finite_float(item.starting_value)
        target_val = parse_finite_float(item.target_value)
        current_val = parse_finite_float(item.current_value)

        if item.starting_value is not None and start_val is None:
            warnings.append(
                ValidationWarning(
                    code="INVALID_GOAL_VALUE",
                    severity=WarningSeverity.MEDIUM,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="starting_value",
                    message=f"Invalid starting_value '{item.starting_value}' ignored for goal '{goal_id}'.",
                    raw_value=item.starting_value,
                )
            )
        if item.target_value is not None and target_val is None:
            warnings.append(
                ValidationWarning(
                    code="INVALID_GOAL_VALUE",
                    severity=WarningSeverity.MEDIUM,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="target_value",
                    message=f"Invalid target_value '{item.target_value}' ignored for goal '{goal_id}'.",
                    raw_value=item.target_value,
                )
            )
        if item.current_value is not None and current_val is None:
            warnings.append(
                ValidationWarning(
                    code="INVALID_GOAL_VALUE",
                    severity=WarningSeverity.MEDIUM,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="current_value",
                    message=f"Invalid current_value '{item.current_value}' ignored for goal '{goal_id}'.",
                    raw_value=item.current_value,
                )
            )

        direction, dir_invalid = normalize_goal_direction(item.goal_direction)
        if dir_invalid:
            warnings.append(
                ValidationWarning(
                    code="INVALID_GOAL_DIRECTION",
                    severity=WarningSeverity.LOW,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="goal_direction",
                    message=(
                        f"Unrecognized goal_direction '{item.goal_direction}' for goal '{goal_id}'; "
                        "will infer from starting and target values if available."
                    ),
                    raw_value=item.goal_direction,
                )
            )

        s_date = parse_iso_date(item.start_date) if item.start_date else None
        if item.start_date and s_date is None:
            warnings.append(
                ValidationWarning(
                    code="INVALID_DATE",
                    severity=WarningSeverity.LOW,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="start_date",
                    message=f"Invalid goal start_date '{item.start_date}'; cleared.",
                    raw_value=item.start_date,
                )
            )

        t_date = parse_iso_date(item.target_date) if item.target_date else None
        if item.target_date and t_date is None:
            warnings.append(
                ValidationWarning(
                    code="INVALID_DATE",
                    severity=WarningSeverity.LOW,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="target_date",
                    message=f"Invalid goal target_date '{item.target_date}'; cleared.",
                    raw_value=item.target_date,
                )
            )

        if s_date and t_date and t_date < s_date:
            warnings.append(
                ValidationWarning(
                    code="INVALID_GOAL_DATE_RANGE",
                    severity=WarningSeverity.LOW,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="target_date",
                    message=f"Goal target_date ({t_date.isoformat()}) precedes start_date ({s_date.isoformat()}).",
                    raw_value=item.target_date,
                )
            )

        dedup_key = (
            raw_goal_id
            if raw_goal_id
            else f"fallback:{goal_type}:{s_date.isoformat() if s_date else ''}:{t_date.isoformat() if t_date else ''}"
        )
        cleaned_goal = CleanFitnessGoal(
            goal_id=goal_id,
            goal_type=goal_type,
            starting_value=round(start_val, 4) if start_val is not None else None,
            target_value=round(target_val, 4) if target_val is not None else None,
            current_value=round(current_val, 4) if current_val is not None else None,
            goal_direction=direction,
            start_date=s_date.isoformat() if s_date else None,
            target_date=t_date.isoformat() if t_date else None,
        )
        if dedup_key in goals_by_key:
            consistency.duplicate_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="DUPLICATE_GOAL",
                    severity=WarningSeverity.LOW,
                    entity="fitness_goals",
                    record_id=goal_id,
                    field="goal_id",
                    message=f"Duplicate fitness goal '{goal_id}'; kept latest entry.",
                    raw_value=goal_id,
                )
            )
        goals_by_key[dedup_key] = cleaned_goal

    clean_goals = list(goals_by_key.values())

    # 7. Clean & deduplicate progress feedback
    feedback_by_key: Dict[Tuple[str, str, str], CleanProgressFeedback] = {}
    for idx, item in enumerate(request.progress_feedback):
        parsed_date = parse_iso_date(item.feedback_date)
        if parsed_date is None:
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="INVALID_DATE",
                    severity=WarningSeverity.LOW,
                    entity="progress_feedback",
                    record_id=f"index:{idx}",
                    field="feedback_date",
                    message="Progress feedback removed due to invalid or missing YYYY-MM-DD feedback_date.",
                    raw_value=item.feedback_date,
                )
            )
            continue

        comments = _clean_text(item.progress_comments)
        difficulty = _clean_text(item.workout_difficulty)
        t_feedback = _clean_text(item.trainee_feedback)
        if not any([comments, difficulty, t_feedback]):
            consistency.invalid_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="EMPTY_FEEDBACK",
                    severity=WarningSeverity.LOW,
                    entity="progress_feedback",
                    record_id=parsed_date.isoformat(),
                    field="progress_comments",
                    message="Progress feedback removed because all text/difficulty fields were empty.",
                    raw_value=None,
                )
            )
            continue

        dedup_key = (
            parsed_date.isoformat(),
            (comments or "").lower(),
            (t_feedback or "").lower(),
        )
        cleaned_fb = CleanProgressFeedback(
            feedback_date=parsed_date.isoformat(),
            progress_comments=comments,
            workout_difficulty=difficulty,
            trainee_feedback=t_feedback,
        )
        if dedup_key in feedback_by_key:
            consistency.duplicate_records_removed += 1
            warnings.append(
                ValidationWarning(
                    code="DUPLICATE_FEEDBACK",
                    severity=WarningSeverity.LOW,
                    entity="progress_feedback",
                    record_id=parsed_date.isoformat(),
                    field="feedback_date",
                    message=f"Duplicate progress feedback on {parsed_date.isoformat()}; kept latest entry.",
                    raw_value=parsed_date.isoformat(),
                )
            )
        feedback_by_key[dedup_key] = cleaned_fb

    clean_feedback = sorted(
        feedback_by_key.values(),
        key=lambda f: f.feedback_date,
    )

    consistency.total_clean_schedules = len(clean_schedules)
    consistency.total_clean_logs = len(clean_logs)
    consistency.total_clean_measurements = len(clean_measurements)
    consistency.total_clean_goals = len(clean_goals)
    consistency.total_clean_feedback = len(clean_feedback)

    return ValidationResult(
        cleaned=CleanedDataset(
            workout_schedule=clean_schedules,
            workout_logs=clean_logs,
            fitness_goals=clean_goals,
            body_measurements=clean_measurements,
            progress_feedback=clean_feedback,
        ),
        warnings=warnings,
        reporting_consistency=consistency,
        effective_adherence_drop_threshold_pct=effective_threshold,
        effective_as_of_date=effective_as_of.isoformat(),
        effective_end_date=effective_end.isoformat(),
        effective_start_date=parsed_start.isoformat() if parsed_start else None,
    )
