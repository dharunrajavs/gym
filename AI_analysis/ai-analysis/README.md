# FITNESS PROGRESS & TRAINER FOLLOW-UP INTELLIGENCE

Standalone Python Hybrid AI analysis engine that transforms raw trainee fitness records into verified workout adherence metrics, Ordinary Least Squares (OLS) measurement trends, goal classifications, data sufficiency assessments, explainable trainer review flags, and natural-language summaries (Google Gemini `gemini-4-hydrogen` with automatic deterministic Python fallback).

> **Core Architecture**
>
> Python calculates. Statistical analysis identifies trends. Rule-based intelligence detects issues. Gemini explains. The trainer makes the final decision.
>
> This module acts strictly as a fitness monitoring and decision-support engine. It never diagnoses medical conditions and never modifies workout plans, nutrition plans, or goals automatically.

---

## Folder Structure

```text
ai-analysis/
├── README.md
├── requirements.txt
├── .env.example
├── pytest.ini
├── app/
│   ├── __init__.py
│   ├── config.py          # Thresholds, software validation bounds, environment settings
│   ├── schemas.py         # Pydantic v2 input/output API contracts & enums
│   ├── validation.py      # Date/number/status validation, deduplication, warnings
│   ├── adherence.py       # Period adherence, exclusions, weekly trends, overall trend
│   ├── progress.py        # OLS linear regression (scikit-learn) & goal tracking
│   ├── sufficiency.py     # INSUFFICIENT / PARTIAL / SUFFICIENT evaluation
│   ├── flags.py           # 6-category explainable rule-based review flag engine
│   ├── fallback.py        # Deterministic Python fallback summary generator
│   ├── gemini_client.py   # Google Gemini Interactions API client (gemini-4-hydrogen)
│   ├── engine.py          # 13-stage pipeline orchestrator
│   └── main.py            # FastAPI service (/health, /contracts, /analyze)
├── examples/
│   ├── sample_request.json
│   └── sample_minimal_request.json
└── tests/
    ├── __init__.py
    ├── conftest.py
    ├── test_validation.py
    ├── test_adherence.py
    ├── test_progress.py
    ├── test_sufficiency.py
    ├── test_flags.py
    ├── test_gemini_and_fallback.py
    └── test_engine_and_api.py
```

---

## Installation & Running

```bash
cd ai-analysis
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Configure optional environment variables (never commit real secrets):

```bash
cp .env.example .env
export GEMINI_API_KEY="your-gemini-api-key"   # Optional; fallback runs automatically if unset
export GEMINI_MODEL="gemini-4-hydrogen"       # Default configured model
```

Start the FastAPI service:

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Run the test suite:

```bash
pytest
```

Test with the sample request:

```bash
curl -X POST http://localhost:8000/analyze \
  -H "Content-Type: application/json" \
  -d @examples/sample_request.json
```

---

## 13-Stage Execution Flow

1. Receive trainee fitness data (`AnalysisRequest`).
2. Validate and clean dates (`YYYY-MM-DD`), deduplicate records, normalize unknown statuses to `UNREPORTED`, validate workout durations (`0..360` min), enforce software measurement bounds, and emit warnings.
3. Calculate workout adherence for equal-length current and previous periods (minimum 7 days), excluding future, cancelled, and excused sessions, keeping `UNREPORTED` distinct from confirmed `MISSED`, and generating weekly adherence trends.
4. Fit OLS linear regression (`scikit-learn` `LinearRegression`) per measurement type ordered chronologically (`weekly_rate = slope * 7`).
5. Evaluate goal progress (clamped to `[-50%, 150%]`) respecting goal direction (`INCREASE` / `DECREASE`), classifying goals as `ACHIEVED`, `DIVERGING`, `STALLED`, or `ON_TRACK` (`INSUFFICIENT_DATA` when required numeric inputs are missing).
6. Evaluate data sufficiency (`INSUFFICIENT`, `PARTIAL`, `SUFFICIENT`).
7. Combine verified analytics and classify overall workout adherence trend (`IMPROVED`, `DECLINED`, `STABLE`, `INSUFFICIENT_DATA`).
8. Execute six explainable rule-based review flag checks.
9. Serialize verified analytics JSON.
10. Send verified JSON to Google Gemini (`gemini-4-hydrogen`) via the Interactions API with strict anti-hallucination instructions and JSON Schema `response_format`.
11. Extract and validate Gemini's natural-language summary.
12. If Gemini is unconfigured, empty, times out, errors, or returns malformed JSON, generate a deterministic Python fallback summary.
13. Return the validated `AnalysisReport`.

---

## API Contracts

### `GET /health`
Returns service status, engine title, version, configured Gemini model, default threshold, and a boolean `gemini_api_key_configured` (never exposes secrets).

### `GET /contracts`
Returns the full JSON Schemas for `AnalysisRequest` and `AnalysisReport` for direct integration with any backend or website.

### `POST /analyze`

#### Request (`AnalysisRequest`)
| Field | Type | Description |
|---|---|---|
| `trainee_id` | `string \| null` | Optional external trainee ID |
| `analysis_start_date` | `string \| null` | Optional start date (`YYYY-MM-DD`) |
| `analysis_end_date` | `string \| null` | Optional end date (`YYYY-MM-DD`, capped at `as_of_date`/today) |
| `as_of_date` | `string \| null` | Optional reference date (`YYYY-MM-DD`) for reproducible analysis |
| `workout_schedule` | `WorkoutScheduleInput[]` | `schedule_id`, `workout_date`, `assigned_workout`, `scheduled_workout_details`, `workout_status` |
| `workout_logs` | `WorkoutLogInput[]` | `workout_log_id`, `schedule_id`, `log_date`, `completion_status`, `workout_duration` |
| `fitness_goals` | `FitnessGoalInput[]` | `goal_id`, `goal_type`, `starting_value`, `target_value`, `current_value`, `goal_direction`, `start_date`, `target_date` |
| `body_measurements` | `BodyMeasurementInput[]` | `measurement_type`, `measurement_value`, `measurement_date` |
| `progress_feedback` | `ProgressFeedbackInput[]` | `feedback_date`, `progress_comments`, `workout_difficulty`, `trainee_feedback` |
| `config` | `AnalysisConfigInput` | `adherence_drop_threshold_pct` (default `15`, clamped to `5..50`) |

#### Response (`AnalysisReport`)
| Section | Contents |
|---|---|
| `metadata` | Title, version, dates, threshold, `overall_trend`, `pipeline_stages_completed` |
| `workout_analytics` | Current/previous adherence, percentage-point change, completed/missed/unreported counts, exclusions, average duration, weekly trends, overall trend |
| `fitness_progress_analytics` | Per-measurement history, first/latest values, total change, OLS slope & weekly rate, `r_squared`, trend direction, goal progress & classifications |
| `data_quality_analytics` | Data sufficiency (`INSUFFICIENT` / `PARTIAL` / `SUFFICIENT`), validation warnings, missing information, reporting consistency |
| `review_flags` | Explainable flags across all 6 categories with `priority`, `triggered_rule`, `supporting_metrics`, `evidence`, `explanation`, `suggested_trainer_action`, `review_status` |
| `generative_ai_output` | `overall_summary`, `main_findings`, `progress_explanation`, `potential_issues`, `follow_up_suggestions`, `data_limitations`, `provider` (`gemini` \| `fallback`), `model`, `fallback_reason`, `disclaimer` |

---

## Software Validation Bounds (Non-Medical)

| Measurement | Minimum | Maximum | Unit |
|---|---:|---:|---|
| `weight` | 30 | 280 | kg |
| `waist` | 40 | 200 | cm |
| `chest` | 50 | 200 | cm |
| `body_fat` | 3 | 65 | % |
| `resting_heart_rate` | 32 | 180 | bpm |

Workout duration valid range: `0` to `360` minutes.

---

## Six Review Flag Categories

1. **`DECLINING_ADHERENCE`** — Triggered when adherence drop ≥ threshold (clamped `5–50%`, default `15%`) with sufficient workout data (`HIGH` if drop ≥ threshold + 10 pp or current adherence < 65%; else `MEDIUM`).
2. **`REPEATED_MISSED_WORKOUTS`** — Triggered when confirmed missed workouts ≥ 2 among ≥ 3 eligible workouts (`HIGH` if ≥ 3 missed; else `MEDIUM`). Never counts `UNREPORTED` as missed.
3. **`MISSING_PROGRESS_DATA`** — Triggered when unreported workouts ≥ 2 or progress feedback is missing (`LOW` or `MEDIUM` based on evidence).
4. **`MISSING_MEASUREMENTS`** — Triggered when zero valid body measurements exist in the analysis period (`LOW` or `MEDIUM`).
5. **`GOAL_PROGRESS_REVIEW`** — Triggered when a goal is classified as `STALLED` or `DIVERGING` (`MEDIUM`).
6. **`DATA_QUALITY_WARNING`** — Triggered when validation warnings exist or data sufficiency is `INSUFFICIENT` (`LOW` or `MEDIUM`).

---

## Python Library Integration (Without HTTP)

```python
from app.engine import run_analysis
from app.schemas import AnalysisRequest

payload = AnalysisRequest.model_validate({...})
report = run_analysis(payload)
print(report.model_dump_json(indent=2))
```
