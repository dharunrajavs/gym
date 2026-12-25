"""Orchestrator executing the complete 13-stage hybrid AI fitness analysis pipeline."""

from __future__ import annotations

from typing import Any, Dict, Optional

from app.adherence import analyze_workout_adherence, classify_overall_trend
from app.config import ENGINE_TITLE, ENGINE_VERSION, RuntimeSettings
from app.flags import generate_review_flags
from app.gemini_client import GeminiSummaryGenerator
from app.progress import analyze_fitness_progress
from app.schemas import (
    AnalysisMetadata,
    AnalysisReport,
    AnalysisRequest,
    DataQualityAnalytics,
)
from app.sufficiency import evaluate_data_sufficiency
from app.validation import validate_and_clean


def build_verified_analytics_payload(
    request: AnalysisRequest,
    metadata: AnalysisMetadata,
    workout_analytics_dict: Dict[str, Any],
    progress_analytics_dict: Dict[str, Any],
    data_quality_dict: Dict[str, Any],
    review_flags_list: list[Dict[str, Any]],
    clean_feedback: list[Dict[str, Any]],
) -> Dict[str, Any]:
    """Build the verified, immutable analytics JSON payload supplied to Gemini."""
    return {
        "engine_title": metadata.engine_title,
        "trainee_id": request.trainee_id,
        "analysis_window": {
            "start_date": metadata.analysis_start_date,
            "end_date": metadata.analysis_end_date,
            "as_of_date": metadata.as_of_date,
            "adherence_drop_threshold_pct": metadata.adherence_drop_threshold_pct,
        },
        "overall_workout_trend": metadata.overall_trend.value,
        "workout_analytics": workout_analytics_dict,
        "fitness_progress_analytics": progress_analytics_dict,
        "data_quality_analytics": data_quality_dict,
        "review_flags": review_flags_list,
        "verified_progress_feedback": clean_feedback,
    }


def run_analysis(
    request: AnalysisRequest,
    summary_generator: Optional[GeminiSummaryGenerator] = None,
    settings: Optional[RuntimeSettings] = None,
) -> AnalysisReport:
    """Execute the full 13-step hybrid AI fitness analysis workflow."""
    runtime = settings or RuntimeSettings.from_env()
    stages: list[str] = []

    # Step 1: Receive trainee fitness information
    stages.append("1_receive_input")

    # Step 2: Validate and clean incoming data
    validation_result = validate_and_clean(request)
    cleaned = validation_result.cleaned
    stages.append("2_validate_and_clean")

    # Step 3: Analyse workout adherence
    workout_analytics = analyze_workout_adherence(
        schedules=cleaned.workout_schedule,
        logs=cleaned.workout_logs,
        effective_end_str=validation_result.effective_end_date,
        explicit_start_str=validation_result.effective_start_date,
    )
    stages.append("3_workout_adherence_analysis")

    # Step 4 & 5: Analyse body measurement OLS trends & evaluate fitness goal progress
    progress_analytics = analyze_fitness_progress(
        measurements=cleaned.body_measurements,
        goals=cleaned.fitness_goals,
        effective_end_str=validation_result.effective_end_date,
    )
    stages.append("4_body_measurement_ols_trends")
    stages.append("5_goal_progress_evaluation")

    # Step 6: Check data sufficiency
    sufficiency = evaluate_data_sufficiency(
        workout_analytics=workout_analytics,
        progress_analytics=progress_analytics,
        goals=cleaned.fitness_goals,
        feedback=cleaned.progress_feedback,
    )
    stages.append("6_data_sufficiency_check")

    # Step 7: Combine verified analytical results and finalize overall workout trend
    final_overall_trend = classify_overall_trend(
        adherence_change_pct_points=workout_analytics.adherence_change_pct_points,
        sufficiency_level=sufficiency.level,
        previous_eligible_workouts=workout_analytics.previous_period.total_eligible,
        current_eligible_workouts=workout_analytics.current_period.total_eligible,
    )
    workout_analytics = workout_analytics.model_copy(
        update={"overall_trend": final_overall_trend}
    )
    data_quality = DataQualityAnalytics(
        sufficiency=sufficiency,
        validation_warnings=validation_result.warnings,
        missing_information=sufficiency.missing_information,
        reporting_consistency=validation_result.reporting_consistency,
    )
    stages.append("7_combine_verified_analytics")

    # Step 8: Execute six rule-based review checks
    review_flags = generate_review_flags(
        workout_analytics=workout_analytics,
        progress_analytics=progress_analytics,
        sufficiency=sufficiency,
        validation_warnings=validation_result.warnings,
        goals=cleaned.fitness_goals,
        feedback=cleaned.progress_feedback,
        adherence_drop_threshold_pct=validation_result.effective_adherence_drop_threshold_pct,
    )
    stages.append("8_rule_based_review_flags")

    # Step 9: Generate structured verified analytics JSON
    metadata = AnalysisMetadata(
        engine_title=ENGINE_TITLE,
        engine_version=ENGINE_VERSION,
        trainee_id=request.trainee_id,
        analysis_start_date=validation_result.effective_start_date
        or workout_analytics.current_period.start_date,
        analysis_end_date=validation_result.effective_end_date,
        as_of_date=validation_result.effective_as_of_date,
        adherence_drop_threshold_pct=validation_result.effective_adherence_drop_threshold_pct,
        overall_trend=final_overall_trend,
        pipeline_stages_completed=[],
    )
    verified_payload = build_verified_analytics_payload(
        request=request,
        metadata=metadata,
        workout_analytics_dict=workout_analytics.model_dump(mode="json"),
        progress_analytics_dict=progress_analytics.model_dump(mode="json"),
        data_quality_dict=data_quality.model_dump(mode="json"),
        review_flags_list=[flag.model_dump(mode="json") for flag in review_flags],
        clean_feedback=[fb.model_dump(mode="json") for fb in cleaned.progress_feedback],
    )
    stages.append("9_build_verified_analytics_json")

    # Steps 10, 11, 12: Gemini AI explanation with automatic deterministic fallback
    generator = summary_generator or GeminiSummaryGenerator(
        api_key=runtime.gemini_api_key,
        model=runtime.gemini_model,
        timeout_seconds=runtime.gemini_timeout_seconds,
    )
    stages.append("10_send_to_gemini")
    summary = generator.generate_summary(
        verified_analytics_payload=verified_payload,
        workout_analytics=workout_analytics,
        progress_analytics=progress_analytics,
        data_quality=data_quality,
        review_flags=review_flags,
    )
    if summary.provider.value == "gemini":
        stages.append("11_gemini_summary_generated")
    else:
        stages.append("12_deterministic_fallback_summary_generated")

    # Step 13: Produce final Pydantic-validated AnalysisReport
    stages.append("13_finalize_analysis_report")
    metadata = metadata.model_copy(update={"pipeline_stages_completed": stages})

    return AnalysisReport(
        metadata=metadata,
        workout_analytics=workout_analytics,
        fitness_progress_analytics=progress_analytics,
        data_quality_analytics=data_quality,
        review_flags=review_flags,
        generative_ai_output=summary,
    )
