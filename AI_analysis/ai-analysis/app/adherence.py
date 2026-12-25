"""Workout adherence analytics module using pandas."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import pandas as pd

from app.config import (
    MIN_COMPARISON_PERIOD_DAYS,
    TREND_DECLINED_THRESHOLD_PCT,
    TREND_IMPROVED_THRESHOLD_PCT,
)
from app.schemas import (
    CleanWorkoutLog,
    CleanWorkoutSchedule,
    OverallTrend,
    PeriodWindowMetrics,
    SufficiencyLevel,
    WeeklyAdherenceTrend,
    WorkoutAdherenceAnalytics,
    WorkoutStatus,
)
from app.validation import parse_iso_date


def _resolve_period_windows(
    non_future_dates: List[date],
    effective_end: date,
    explicit_start: Optional[date],
) -> Tuple[date, date, date, date, int]:
    """Compute equal-length current and previous comparison windows (>= 7 days)."""
    if explicit_start is not None:
        raw_days = (effective_end - explicit_start).days + 1
        period_days = max(MIN_COMPARISON_PERIOD_DAYS, raw_days)
    elif non_future_dates:
        earliest = min(non_future_dates)
        span_days = (effective_end - earliest).days + 1
        if span_days >= MIN_COMPARISON_PERIOD_DAYS * 2:
            period_days = max(MIN_COMPARISON_PERIOD_DAYS, span_days // 2)
        else:
            period_days = MIN_COMPARISON_PERIOD_DAYS
    else:
        period_days = MIN_COMPARISON_PERIOD_DAYS

    current_end = effective_end
    current_start = current_end - timedelta(days=period_days - 1)
    previous_end = current_start - timedelta(days=1)
    previous_start = previous_end - timedelta(days=period_days - 1)
    return current_start, current_end, previous_start, previous_end, period_days


def _build_resolved_schedule_df(
    schedules: List[CleanWorkoutSchedule],
    logs: List[CleanWorkoutLog],
    effective_end: date,
) -> pd.DataFrame:
    """Merge scheduled workouts with valid non-future completion logs."""
    if not schedules:
        return pd.DataFrame(
            columns=[
                "schedule_id",
                "workout_date",
                "effective_status",
                "duration",
                "is_future",
                "is_eligible",
            ]
        )

    # Index latest non-future log per schedule_id
    latest_log_by_schedule: Dict[str, CleanWorkoutLog] = {}
    for log in sorted(logs, key=lambda item: (item.log_date, item.workout_log_id)):
        log_dt = parse_iso_date(log.log_date)
        if not log.schedule_id or log_dt is None or log_dt > effective_end:
            continue
        latest_log_by_schedule[log.schedule_id] = log

    rows = []
    for sched in schedules:
        sched_dt = parse_iso_date(sched.workout_date)
        if sched_dt is None:
            continue
        is_future = sched_dt > effective_end
        status = sched.workout_status
        duration: Optional[float] = None

        matched_log = latest_log_by_schedule.get(sched.schedule_id)
        if not is_future and matched_log is not None:
            duration = matched_log.workout_duration
            # Preserve CANCELLED / EXCUSED exclusions declared on schedule
            if status not in (WorkoutStatus.CANCELLED, WorkoutStatus.EXCUSED):
                if matched_log.completion_status != WorkoutStatus.UNREPORTED:
                    status = matched_log.completion_status

        is_eligible = (not is_future) and (
            status not in (WorkoutStatus.CANCELLED, WorkoutStatus.EXCUSED)
        )
        rows.append(
            {
                "schedule_id": sched.schedule_id,
                "workout_date": sched_dt,
                "effective_status": status.value,
                "duration": duration,
                "is_future": is_future,
                "is_eligible": is_eligible,
            }
        )

    return pd.DataFrame(rows)


def _compute_window_metrics(
    df: pd.DataFrame,
    start_dt: date,
    end_dt: date,
    period_days: int,
) -> PeriodWindowMetrics:
    if df.empty:
        return PeriodWindowMetrics(
            start_date=start_dt.isoformat(),
            end_date=end_dt.isoformat(),
            period_days=period_days,
            total_scheduled=0,
            total_eligible=0,
            completed_workouts=0,
            confirmed_missed_workouts=0,
            unreported_workouts=0,
            cancelled_excluded=0,
            excused_excluded=0,
            future_excluded=0,
            adherence_pct=None,
        )

    window_df = df[(df["workout_date"] >= start_dt) & (df["workout_date"] <= end_dt)]
    if window_df.empty:
        return PeriodWindowMetrics(
            start_date=start_dt.isoformat(),
            end_date=end_dt.isoformat(),
            period_days=period_days,
            total_scheduled=0,
            total_eligible=0,
            completed_workouts=0,
            confirmed_missed_workouts=0,
            unreported_workouts=0,
            cancelled_excluded=0,
            excused_excluded=0,
            future_excluded=0,
            adherence_pct=None,
        )

    future_count = int(window_df["is_future"].sum())
    non_future = window_df[~window_df["is_future"]]
    cancelled_count = int((non_future["effective_status"] == WorkoutStatus.CANCELLED.value).sum())
    excused_count = int((non_future["effective_status"] == WorkoutStatus.EXCUSED.value).sum())

    eligible_df = non_future[non_future["is_eligible"]]
    completed = int((eligible_df["effective_status"] == WorkoutStatus.COMPLETED.value).sum())
    missed = int((eligible_df["effective_status"] == WorkoutStatus.MISSED.value).sum())
    unreported = int((eligible_df["effective_status"] == WorkoutStatus.UNREPORTED.value).sum())
    total_eligible = completed + missed + unreported

    adherence_pct = round((completed / total_eligible) * 100.0, 2) if total_eligible > 0 else None

    return PeriodWindowMetrics(
        start_date=start_dt.isoformat(),
        end_date=end_dt.isoformat(),
        period_days=period_days,
        total_scheduled=int(len(window_df)),
        total_eligible=total_eligible,
        completed_workouts=completed,
        confirmed_missed_workouts=missed,
        unreported_workouts=unreported,
        cancelled_excluded=cancelled_count,
        excused_excluded=excused_count,
        future_excluded=future_count,
        adherence_pct=adherence_pct,
    )


def _compute_weekly_trends(df: pd.DataFrame) -> Tuple[List[WeeklyAdherenceTrend], str]:
    """Aggregate eligible workouts into ISO weeks and classify the weekly pattern."""
    eligible_df = df[df["is_eligible"]].copy() if not df.empty else pd.DataFrame()
    if eligible_df.empty:
        return [], "insufficient_data"

    eligible_df["week_start"] = eligible_df["workout_date"].apply(
        lambda d: d - timedelta(days=d.weekday())
    )

    trends: List[WeeklyAdherenceTrend] = []
    prev_pct: Optional[float] = None
    for week_start, group in eligible_df.groupby("week_start", sort=True):
        week_end = week_start + timedelta(days=6)
        completed = int((group["effective_status"] == WorkoutStatus.COMPLETED.value).sum())
        missed = int((group["effective_status"] == WorkoutStatus.MISSED.value).sum())
        unreported = int((group["effective_status"] == WorkoutStatus.UNREPORTED.value).sum())
        eligible = completed + missed + unreported
        pct = round((completed / eligible) * 100.0, 2) if eligible > 0 else None

        delta: Optional[float] = None
        pattern = "baseline"
        if pct is not None and prev_pct is not None:
            delta = round(pct - prev_pct, 2)
            if delta > TREND_IMPROVED_THRESHOLD_PCT:
                pattern = "improving"
            elif delta < TREND_DECLINED_THRESHOLD_PCT:
                pattern = "declining"
            else:
                pattern = "stable"

        trends.append(
            WeeklyAdherenceTrend(
                week_start=week_start.isoformat(),
                week_end=week_end.isoformat(),
                eligible_workouts=eligible,
                completed_workouts=completed,
                confirmed_missed_workouts=missed,
                unreported_workouts=unreported,
                adherence_pct=pct,
                delta_from_prior_week_pct_points=delta,
                pattern=pattern,
            )
        )
        prev_pct = pct

    valid_pcts = [t.adherence_pct for t in trends if t.adherence_pct is not None]
    if len(valid_pcts) < 2:
        overall_pattern = "insufficient_data"
    else:
        net_delta = valid_pcts[-1] - valid_pcts[0]
        if net_delta > TREND_IMPROVED_THRESHOLD_PCT:
            overall_pattern = "improving"
        elif net_delta < TREND_DECLINED_THRESHOLD_PCT:
            overall_pattern = "declining"
        else:
            overall_pattern = "stable"

    return trends, overall_pattern


def classify_overall_trend(
    adherence_change_pct_points: Optional[float],
    sufficiency_level: SufficiencyLevel,
    previous_eligible_workouts: int,
    current_eligible_workouts: int,
) -> OverallTrend:
    """Classify overall workout adherence trend with strict sufficiency guards."""
    if (
        sufficiency_level == SufficiencyLevel.INSUFFICIENT
        or adherence_change_pct_points is None
        or previous_eligible_workouts < 1
        or current_eligible_workouts < 1
    ):
        return OverallTrend.INSUFFICIENT_DATA

    if adherence_change_pct_points > TREND_IMPROVED_THRESHOLD_PCT:
        return OverallTrend.IMPROVED
    if adherence_change_pct_points < TREND_DECLINED_THRESHOLD_PCT:
        return OverallTrend.DECLINED
    return OverallTrend.STABLE


def analyze_workout_adherence(
    schedules: List[CleanWorkoutSchedule],
    logs: List[CleanWorkoutLog],
    effective_end_str: str,
    explicit_start_str: Optional[str] = None,
) -> WorkoutAdherenceAnalytics:
    """Compute workout adherence, equal-period comparisons, and weekly trends."""
    effective_end = parse_iso_date(effective_end_str)
    assert effective_end is not None, "effective_end_str must be a valid YYYY-MM-DD date"
    explicit_start = parse_iso_date(explicit_start_str) if explicit_start_str else None

    df = _build_resolved_schedule_df(schedules, logs, effective_end)
    non_future_dates = (
        df[~df["is_future"]]["workout_date"].tolist() if not df.empty else []
    )
    current_start, current_end, previous_start, previous_end, period_days = (
        _resolve_period_windows(non_future_dates, effective_end, explicit_start)
    )

    current_metrics = _compute_window_metrics(df, current_start, current_end, period_days)
    previous_metrics = _compute_window_metrics(df, previous_start, previous_end, period_days)

    adherence_change: Optional[float] = None
    if (
        current_metrics.adherence_pct is not None
        and previous_metrics.adherence_pct is not None
    ):
        adherence_change = round(
            current_metrics.adherence_pct - previous_metrics.adherence_pct, 2
        )

    # Aggregate totals across all non-future records up to effective_end
    if not df.empty:
        future_excluded_total = int(df["is_future"].sum())
        non_future_df = df[~df["is_future"]]
        cancelled_total = int(
            (non_future_df["effective_status"] == WorkoutStatus.CANCELLED.value).sum()
        )
        excused_total = int(
            (non_future_df["effective_status"] == WorkoutStatus.EXCUSED.value).sum()
        )
        eligible_df = non_future_df[non_future_df["is_eligible"]]
        completed_total = int(
            (eligible_df["effective_status"] == WorkoutStatus.COMPLETED.value).sum()
        )
        missed_total = int(
            (eligible_df["effective_status"] == WorkoutStatus.MISSED.value).sum()
        )
        unreported_total = int(
            (eligible_df["effective_status"] == WorkoutStatus.UNREPORTED.value).sum()
        )
        total_eligible = completed_total + missed_total + unreported_total
        overall_adherence = (
            round((completed_total / total_eligible) * 100.0, 2)
            if total_eligible > 0
            else None
        )
        durations = pd.to_numeric(
            eligible_df["duration"], errors="coerce"
        ).dropna()
        avg_duration = round(float(durations.mean()), 2) if not durations.empty else None
    else:
        future_excluded_total = 0
        cancelled_total = 0
        excused_total = 0
        completed_total = 0
        missed_total = 0
        unreported_total = 0
        total_eligible = 0
        overall_adherence = None
        avg_duration = None

    # Weekly trends over the combined analysis span up to effective_end
    weekly_df = (
        df[df["workout_date"] >= previous_start]
        if not df.empty and not explicit_start
        else df
    )
    weekly_trends, weekly_pattern = _compute_weekly_trends(weekly_df)

    # Initial trend classification (finalized with data sufficiency in orchestrator)
    provisional_trend = classify_overall_trend(
        adherence_change_pct_points=adherence_change,
        sufficiency_level=SufficiencyLevel.SUFFICIENT,
        previous_eligible_workouts=previous_metrics.total_eligible,
        current_eligible_workouts=current_metrics.total_eligible,
    )

    return WorkoutAdherenceAnalytics(
        analysis_end_date=effective_end.isoformat(),
        comparison_period_days=period_days,
        current_period=current_metrics,
        previous_period=previous_metrics,
        current_adherence_pct=current_metrics.adherence_pct,
        previous_adherence_pct=previous_metrics.adherence_pct,
        adherence_change_pct_points=adherence_change,
        completed_workouts=completed_total,
        confirmed_missed_workouts=missed_total,
        unreported_workouts=unreported_total,
        cancelled_excluded=cancelled_total,
        excused_excluded=excused_total,
        future_excluded=future_excluded_total,
        total_eligible_workouts=total_eligible,
        overall_period_adherence_pct=overall_adherence,
        average_workout_duration_minutes=avg_duration,
        weekly_trends=weekly_trends,
        weekly_pattern=weekly_pattern,
        overall_trend=provisional_trend,
    )
