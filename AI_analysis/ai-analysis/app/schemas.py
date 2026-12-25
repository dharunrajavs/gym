"""Pydantic v2 input and output API contracts for the AI Analysis module."""

from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.config import DECISION_SUPPORT_DISCLAIMER, DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------


class WorkoutStatus(str, Enum):
    """Canonical normalized workout status values."""

    COMPLETED = "COMPLETED"
    MISSED = "MISSED"
    CANCELLED = "CANCELLED"
    EXCUSED = "EXCUSED"
    UNREPORTED = "UNREPORTED"


class MeasurementType(str, Enum):
    """Supported body measurement types."""

    WEIGHT = "weight"
    WAIST = "waist"
    CHEST = "chest"
    BODY_FAT = "body_fat"
    RESTING_HEART_RATE = "resting_heart_rate"


class GoalDirection(str, Enum):
    """Direction required to progress toward a fitness goal."""

    INCREASE = "INCREASE"
    DECREASE = "DECREASE"


class GoalClassification(str, Enum):
    """Classification of progress against an individual trainee goal."""

    ACHIEVED = "ACHIEVED"
    DIVERGING = "DIVERGING"
    STALLED = "STALLED"
    ON_TRACK = "ON_TRACK"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class MeasurementTrendDirection(str, Enum):
    """Direction of a body measurement series from OLS regression."""

    INCREASING = "INCREASING"
    DECREASING = "DECREASING"
    STABLE = "STABLE"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class OverallTrend(str, Enum):
    """Overall workout adherence trend between current and previous periods."""

    IMPROVED = "IMPROVED"
    DECLINED = "DECLINED"
    STABLE = "STABLE"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class SufficiencyLevel(str, Enum):
    """Data sufficiency assessment levels."""

    INSUFFICIENT = "INSUFFICIENT"
    PARTIAL = "PARTIAL"
    SUFFICIENT = "SUFFICIENT"


class ReviewFlagCategory(str, Enum):
    """Six explainable review flag categories."""

    DECLINING_ADHERENCE = "DECLINING_ADHERENCE"
    REPEATED_MISSED_WORKOUTS = "REPEATED_MISSED_WORKOUTS"
    MISSING_PROGRESS_DATA = "MISSING_PROGRESS_DATA"
    MISSING_MEASUREMENTS = "MISSING_MEASUREMENTS"
    GOAL_PROGRESS_REVIEW = "GOAL_PROGRESS_REVIEW"
    DATA_QUALITY_WARNING = "DATA_QUALITY_WARNING"


class FlagPriority(str, Enum):
    """Priority tiers for trainer review flags."""

    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class WarningSeverity(str, Enum):
    """Severity of data validation warnings."""

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"


class SummaryProvider(str, Enum):
    """Origin of the generated natural-language analysis summary."""

    GEMINI = "gemini"
    FALLBACK = "fallback"


# ---------------------------------------------------------------------------
# Input API Contracts (lenient on raw values so validation module cleans them)
# ---------------------------------------------------------------------------


class WorkoutScheduleInput(BaseModel):
    """Raw scheduled workout entry supplied by the calling platform."""

    model_config = ConfigDict(extra="ignore")

    schedule_id: Optional[str] = Field(default=None, description="Unique schedule identifier.")
    workout_date: Optional[str] = Field(default=None, description="Scheduled date in YYYY-MM-DD format.")
    assigned_workout: Optional[str] = Field(default=None, description="Name of the assigned workout.")
    scheduled_workout_details: Optional[str] = Field(default=None, description="Optional workout details.")
    workout_status: Optional[str] = Field(default=None, description="Status such as COMPLETED, MISSED, CANCELLED, EXCUSED, UNREPORTED.")


class WorkoutLogInput(BaseModel):
    """Raw workout completion log entry."""

    model_config = ConfigDict(extra="ignore")

    workout_log_id: Optional[str] = Field(default=None, description="Unique workout log identifier.")
    schedule_id: Optional[str] = Field(default=None, description="Associated schedule identifier.")
    log_date: Optional[str] = Field(default=None, description="Log date in YYYY-MM-DD format.")
    completion_status: Optional[str] = Field(default=None, description="Completion status reported for the workout.")
    workout_duration: Optional[Any] = Field(default=None, description="Duration in minutes (0 to 360).")


class FitnessGoalInput(BaseModel):
    """Raw trainee fitness goal entry."""

    model_config = ConfigDict(extra="ignore")

    goal_id: Optional[str] = Field(default=None, description="Unique goal identifier.")
    goal_type: Optional[str] = Field(default=None, description="Metric or goal type (e.g., weight, waist, strength).")
    starting_value: Optional[Any] = Field(default=None, description="Starting baseline value.")
    target_value: Optional[Any] = Field(default=None, description="Target value to reach.")
    current_value: Optional[Any] = Field(default=None, description="Latest recorded value.")
    goal_direction: Optional[str] = Field(default=None, description="INCREASE or DECREASE.")
    start_date: Optional[str] = Field(default=None, description="Goal start date in YYYY-MM-DD format.")
    target_date: Optional[str] = Field(default=None, description="Goal target date in YYYY-MM-DD format.")


class BodyMeasurementInput(BaseModel):
    """Raw body measurement record."""

    model_config = ConfigDict(extra="ignore")

    measurement_type: Optional[str] = Field(
        default=None,
        description="One of: weight, waist, chest, body_fat, resting_heart_rate.",
    )
    measurement_value: Optional[Any] = Field(default=None, description="Numeric measurement value.")
    measurement_date: Optional[str] = Field(default=None, description="Measurement date in YYYY-MM-DD format.")


class ProgressFeedbackInput(BaseModel):
    """Raw trainee progress feedback record."""

    model_config = ConfigDict(extra="ignore")

    feedback_date: Optional[str] = Field(default=None, description="Feedback date in YYYY-MM-DD format.")
    progress_comments: Optional[str] = Field(default=None, description="Progress comments from trainee or check-in.")
    workout_difficulty: Optional[Any] = Field(default=None, description="Perceived difficulty label or score.")
    trainee_feedback: Optional[str] = Field(default=None, description="Additional trainee notes/feedback.")


class AnalysisConfigInput(BaseModel):
    """Configurable thresholds for the analysis engine."""

    model_config = ConfigDict(extra="ignore")

    adherence_drop_threshold_pct: Optional[float] = Field(
        default=DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT,
        description="Threshold in percentage points for DECLINING_ADHERENCE (clamped to 5-50%).",
    )


class AnalysisRequest(BaseModel):
    """Top-level API input contract for POST /analyze."""

    model_config = ConfigDict(extra="ignore")

    trainee_id: Optional[str] = Field(default=None, description="Optional external trainee identifier.")
    analysis_start_date: Optional[str] = Field(default=None, description="Optional start date (YYYY-MM-DD).")
    analysis_end_date: Optional[str] = Field(default=None, description="Optional end date (YYYY-MM-DD); capped at as_of_date/today.")
    as_of_date: Optional[str] = Field(default=None, description="Optional reference 'today' date (YYYY-MM-DD) for reproducible analysis.")
    workout_schedule: List[WorkoutScheduleInput] = Field(default_factory=list)
    workout_logs: List[WorkoutLogInput] = Field(default_factory=list)
    fitness_goals: List[FitnessGoalInput] = Field(default_factory=list)
    body_measurements: List[BodyMeasurementInput] = Field(default_factory=list)
    progress_feedback: List[ProgressFeedbackInput] = Field(default_factory=list)
    config: AnalysisConfigInput = Field(default_factory=AnalysisConfigInput)


# ---------------------------------------------------------------------------
# Cleaned Internal Records (strictly typed after validation)
# ---------------------------------------------------------------------------


class CleanWorkoutSchedule(BaseModel):
    schedule_id: str
    workout_date: str
    assigned_workout: str
    scheduled_workout_details: Optional[str] = None
    workout_status: WorkoutStatus


class CleanWorkoutLog(BaseModel):
    workout_log_id: str
    schedule_id: Optional[str] = None
    log_date: str
    completion_status: WorkoutStatus
    workout_duration: Optional[float] = None


class CleanFitnessGoal(BaseModel):
    goal_id: str
    goal_type: str
    starting_value: Optional[float] = None
    target_value: Optional[float] = None
    current_value: Optional[float] = None
    goal_direction: Optional[GoalDirection] = None
    start_date: Optional[str] = None
    target_date: Optional[str] = None


class CleanBodyMeasurement(BaseModel):
    measurement_type: MeasurementType
    measurement_value: float
    measurement_date: str


class CleanProgressFeedback(BaseModel):
    feedback_date: str
    progress_comments: Optional[str] = None
    workout_difficulty: Optional[str] = None
    trainee_feedback: Optional[str] = None


class ValidationWarning(BaseModel):
    """Structured data-quality warning emitted during validation and cleaning."""

    code: str
    severity: WarningSeverity
    entity: str
    record_id: Optional[str] = None
    field: Optional[str] = None
    message: str
    raw_value: Optional[Any] = None


class ReportingConsistency(BaseModel):
    """Summary of reporting consistency across schedule, logs, and feedback."""

    total_raw_schedules: int = 0
    total_clean_schedules: int = 0
    total_raw_logs: int = 0
    total_clean_logs: int = 0
    total_raw_measurements: int = 0
    total_clean_measurements: int = 0
    total_raw_goals: int = 0
    total_clean_goals: int = 0
    total_raw_feedback: int = 0
    total_clean_feedback: int = 0
    duplicate_records_removed: int = 0
    invalid_records_removed: int = 0
    unknown_statuses_normalized: int = 0
    invalid_durations_cleared: int = 0
    orphan_workout_logs: int = 0
    schedules_without_logs: int = 0


class CleanedDataset(BaseModel):
    workout_schedule: List[CleanWorkoutSchedule] = Field(default_factory=list)
    workout_logs: List[CleanWorkoutLog] = Field(default_factory=list)
    fitness_goals: List[CleanFitnessGoal] = Field(default_factory=list)
    body_measurements: List[CleanBodyMeasurement] = Field(default_factory=list)
    progress_feedback: List[CleanProgressFeedback] = Field(default_factory=list)


class ValidationResult(BaseModel):
    cleaned: CleanedDataset
    warnings: List[ValidationWarning] = Field(default_factory=list)
    reporting_consistency: ReportingConsistency
    effective_adherence_drop_threshold_pct: float = DEFAULT_ADHERENCE_DROP_THRESHOLD_PCT
    effective_as_of_date: str
    effective_end_date: str
    effective_start_date: Optional[str] = None


# ---------------------------------------------------------------------------
# Output Analytics Contracts
# ---------------------------------------------------------------------------


class PeriodWindowMetrics(BaseModel):
    start_date: str
    end_date: str
    period_days: int
    total_scheduled: int
    total_eligible: int
    completed_workouts: int
    confirmed_missed_workouts: int
    unreported_workouts: int
    cancelled_excluded: int
    excused_excluded: int
    future_excluded: int
    adherence_pct: Optional[float] = None


class WeeklyAdherenceTrend(BaseModel):
    week_start: str
    week_end: str
    eligible_workouts: int
    completed_workouts: int
    confirmed_missed_workouts: int
    unreported_workouts: int
    adherence_pct: Optional[float] = None
    delta_from_prior_week_pct_points: Optional[float] = None
    pattern: str


class WorkoutAdherenceAnalytics(BaseModel):
    analysis_end_date: str
    comparison_period_days: int
    current_period: PeriodWindowMetrics
    previous_period: PeriodWindowMetrics
    current_adherence_pct: Optional[float] = None
    previous_adherence_pct: Optional[float] = None
    adherence_change_pct_points: Optional[float] = None
    completed_workouts: int
    confirmed_missed_workouts: int
    unreported_workouts: int
    cancelled_excluded: int
    excused_excluded: int
    future_excluded: int
    total_eligible_workouts: int
    overall_period_adherence_pct: Optional[float] = None
    average_workout_duration_minutes: Optional[float] = None
    weekly_trends: List[WeeklyAdherenceTrend] = Field(default_factory=list)
    weekly_pattern: str
    overall_trend: OverallTrend


class MeasurementPoint(BaseModel):
    date: str
    value: float


class MeasurementTrend(BaseModel):
    measurement_type: MeasurementType
    unit: str
    measurement_count: int
    first_date: str
    first_value: float
    latest_date: str
    latest_value: float
    total_change: float
    ols_slope_per_day: Optional[float] = None
    weekly_rate_of_change: Optional[float] = None
    r_squared: Optional[float] = None
    trend_direction: MeasurementTrendDirection
    history: List[MeasurementPoint] = Field(default_factory=list)
    note: str = "Software statistical trend only; not a medical assessment."


class GoalProgressResult(BaseModel):
    goal_id: str
    goal_type: str
    goal_direction: Optional[GoalDirection] = None
    starting_value: Optional[float] = None
    target_value: Optional[float] = None
    current_value: Optional[float] = None
    current_value_source: Optional[str] = None
    start_date: Optional[str] = None
    target_date: Optional[str] = None
    measurement_count_used: int = 0
    measurement_change: Optional[float] = None
    raw_progress_pct: Optional[float] = None
    progress_pct: Optional[float] = None
    classification: GoalClassification
    explanation: str


class FitnessProgressAnalytics(BaseModel):
    measurements: List[MeasurementTrend] = Field(default_factory=list)
    goals: List[GoalProgressResult] = Field(default_factory=list)
    total_valid_measurements_in_period: int = 0
    future_measurements_excluded: int = 0


class DataSufficiencyAnalytics(BaseModel):
    level: SufficiencyLevel
    reasons: List[str] = Field(default_factory=list)
    missing_information: List[str] = Field(default_factory=list)
    metrics: Dict[str, Any] = Field(default_factory=dict)
    note: str = "Missing information is not treated as poor performance."


class DataQualityAnalytics(BaseModel):
    sufficiency: DataSufficiencyAnalytics
    validation_warnings: List[ValidationWarning] = Field(default_factory=list)
    missing_information: List[str] = Field(default_factory=list)
    reporting_consistency: ReportingConsistency


class ReviewFlag(BaseModel):
    """Explainable rule-based trainer review flag."""

    flag_id: str
    category: ReviewFlagCategory
    category_label: str
    priority: FlagPriority
    triggered_rule: str
    supporting_metrics: Dict[str, Any]
    evidence: List[str]
    explanation: str
    suggested_trainer_action: str
    review_status: str = "NEEDS_REVIEW"


class AISummaryOutput(BaseModel):
    """Structured generative or fallback natural-language summary."""

    overall_summary: str
    main_findings: List[str] = Field(default_factory=list)
    progress_explanation: str
    potential_issues: List[str] = Field(default_factory=list)
    follow_up_suggestions: List[str] = Field(default_factory=list)
    data_limitations: List[str] = Field(default_factory=list)
    provider: SummaryProvider
    model: Optional[str] = None
    fallback_reason: Optional[str] = None
    disclaimer: str = DECISION_SUPPORT_DISCLAIMER


class AnalysisMetadata(BaseModel):
    engine_title: str
    engine_version: str
    trainee_id: Optional[str] = None
    analysis_start_date: Optional[str] = None
    analysis_end_date: str
    as_of_date: str
    adherence_drop_threshold_pct: float
    overall_trend: OverallTrend
    pipeline_stages_completed: List[str] = Field(default_factory=list)


class AnalysisReport(BaseModel):
    """Top-level API output contract returned by POST /analyze."""

    metadata: AnalysisMetadata
    workout_analytics: WorkoutAdherenceAnalytics
    fitness_progress_analytics: FitnessProgressAnalytics
    data_quality_analytics: DataQualityAnalytics
    review_flags: List[ReviewFlag] = Field(default_factory=list)
    generative_ai_output: AISummaryOutput
