"""Unit tests covering all 8 AI analytics acceptance criteria."""
from __future__ import annotations

import unittest
from datetime import date, timedelta

from app.services.analysis_service import run_trainee_analysis
from app.services.role_assistant import format_time_12h, run_role_assistant


def make_schedule(start: date, count: int, step_days: int = 2):
    return [
        {
            "id": f"sched-{i}",
            "planned_date": (start + timedelta(days=i * step_days)).isoformat(),
            "schedule_status": "SCHEDULED",
        }
        for i in range(count)
    ]


class TestAnalyticsEngine(unittest.TestCase):
    def test_100_percent_adherence(self):
        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        sched = make_schedule(p_start, 5)
        logs = [
            {"schedule_id": s["id"], "log_date": s["planned_date"], "completion_status": "COMPLETED", "duration_min": 45}
            for s in sched
        ]
        res = run_trainee_analysis({
            "trainee_id": "t-1",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": sched,
            "workout_logs": logs,
            "fitness_goals": [],
            "measurement_history": [
                {"measurement_type": "WEIGHT", "value": 80.0, "unit": "kg", "measurement_date": p_start.isoformat()},
                {"measurement_type": "WEIGHT", "value": 79.4, "unit": "kg", "measurement_date": today.isoformat()},
            ],
            "progress_feedback": [{"feedback_date": today.isoformat(), "comments": "Strong week"}],
        })
        self.assertEqual(res["adherence_metrics"]["adherence_percentage"], 100.0)
        self.assertEqual(res["adherence_metrics"]["completed_workouts"], 5)
        self.assertEqual(res["adherence_metrics"]["eligible_planned_workouts"], 5)

    def test_80_percent_adherence_four_of_five(self):
        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        sched = make_schedule(p_start, 5)
        logs = [
            {"schedule_id": sched[i]["id"], "log_date": sched[i]["planned_date"], "completion_status": "COMPLETED" if i < 4 else "MISSED", "duration_min": 40}
            for i in range(5)
        ]
        res = run_trainee_analysis({
            "trainee_id": "t-2",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": sched,
            "workout_logs": logs,
            "fitness_goals": [],
            "measurement_history": [],
            "progress_feedback": [],
        })
        self.assertEqual(res["adherence_metrics"]["adherence_percentage"], 80.0)
        self.assertEqual(res["adherence_metrics"]["completed_workouts"], 4)
        self.assertEqual(res["adherence_metrics"]["eligible_planned_workouts"], 5)

    def test_declining_adherence_across_periods(self):
        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        prev_start = p_start - timedelta(days=14)
        prev_sched = [
            {"id": f"prev-{i}", "planned_date": (prev_start + timedelta(days=i * 2)).isoformat(), "schedule_status": "SCHEDULED"}
            for i in range(6)
        ]
        curr_sched = [
            {"id": f"curr-{i}", "planned_date": (p_start + timedelta(days=i * 2)).isoformat(), "schedule_status": "SCHEDULED"}
            for i in range(6)
        ]
        logs = (
            [{"schedule_id": s["id"], "log_date": s["planned_date"], "completion_status": "COMPLETED"} for s in prev_sched]
            + [
                {"schedule_id": curr_sched[i]["id"], "log_date": curr_sched[i]["planned_date"], "completion_status": "COMPLETED" if i < 3 else "MISSED"}
                for i in range(6)
            ]
        )
        res = run_trainee_analysis({
            "trainee_id": "t-3",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": prev_sched + curr_sched,
            "workout_logs": logs,
            "fitness_goals": [],
            "measurement_history": [{"measurement_type": "WEIGHT", "value": 75.0, "unit": "kg", "measurement_date": today.isoformat()}],
            "progress_feedback": [{"feedback_date": today.isoformat(), "comments": "Fatigued"}],
        })
        categories = [f["category"] for f in res["review_flags"]]
        self.assertIn("DECLINING_ADHERENCE", categories)
        self.assertEqual(res["previous_period_metrics"]["adherence_percentage"], 100.0)
        self.assertEqual(res["adherence_metrics"]["adherence_percentage"], 50.0)

    def test_unreported_never_treated_as_missed(self):
        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        sched = make_schedule(p_start, 4)
        res = run_trainee_analysis({
            "trainee_id": "t-4",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": sched,
            "workout_logs": [],
            "fitness_goals": [],
            "measurement_history": [],
            "progress_feedback": [],
        })
        self.assertEqual(res["adherence_metrics"]["confirmed_missed_workouts"], 0)
        self.assertEqual(res["adherence_metrics"]["unreported_workouts"], 4)
        categories = [f["category"] for f in res["review_flags"]]
        self.assertIn("MISSING_PROGRESS_DATA", categories)
        self.assertNotIn("REPEATED_MISSED_WORKOUTS", categories)

    def test_duplicates_and_invalid_values_handled(self):
        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        sched = make_schedule(p_start, 4)
        logs = [
            {"schedule_id": sched[0]["id"], "log_date": sched[0]["planned_date"], "completion_status": "COMPLETED", "duration_min": 45},
            {"schedule_id": sched[0]["id"], "log_date": sched[0]["planned_date"], "completion_status": "COMPLETED", "duration_min": 45},
        ]
        res = run_trainee_analysis({
            "trainee_id": "t-5",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": sched,
            "workout_logs": logs,
            "fitness_goals": [],
            "measurement_history": [
                {"measurement_type": "WEIGHT", "value": 999.0, "unit": "kg", "measurement_date": today.isoformat()},
            ],
            "progress_feedback": [],
        })
        categories = [f["category"] for f in res["review_flags"]]
        self.assertIn("DATA_QUALITY_WARNING", categories)
        self.assertEqual(res["adherence_metrics"]["completed_workouts"], 1)

    def test_goal_divergence_and_insufficient_data(self):
        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        res = run_trainee_analysis({
            "trainee_id": "t-6",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": make_schedule(p_start, 1),
            "workout_logs": [],
            "fitness_goals": [
                {"id": "g1", "title": "Weight Management", "category": "WEIGHT_MANAGEMENT", "starting_value": 85.0, "target_value": 78.0, "current_value": 87.2, "unit": "kg"}
            ],
            "measurement_history": [
                {"measurement_type": "WEIGHT", "value": 87.2, "unit": "kg", "measurement_date": today.isoformat()}
            ],
            "progress_feedback": [],
        })
        self.assertEqual(res["data_sufficiency"], "INSUFFICIENT")
        categories = [f["category"] for f in res["review_flags"]]
        self.assertIn("GOAL_PROGRESS_REVIEW", categories)

    def test_format_time_12h_edges(self):
        self.assertEqual(format_time_12h("00:00"), "12:00 AM")
        self.assertEqual(format_time_12h("12:00"), "12:00 PM")
        self.assertEqual(format_time_12h("20:00"), "8:00 PM")
        self.assertEqual(format_time_12h("09:05"), "9:05 AM")

    def test_role_assistant_admin_trainer_trainee(self):
        admin_res = run_role_assistant({
            "role": "admin",
            "actorUid": "admin-1",
            "actorName": "Studio Admin",
            "totalTrainees": 8,
            "activeTrainees": 7,
            "totalTrainers": 3,
            "pendingReviewFlags": 2,
            "auditLogCount": 14,
            "workoutLogs": [
                {"status": "completed"},
                {"status": "completed"},
                {"status": "missed"},
            ],
            "workoutSchedules": [
                {"traineeName": "Kiran", "date": "2026-12-21", "startTime": "20:00", "endTime": "21:00", "status": "missed"},
                {"traineeName": "Kiran", "date": "2026-12-20", "startTime": "08:00", "endTime": "09:00", "status": "missed"},
            ],
        })
        self.assertEqual(admin_res["role"], "admin")
        self.assertEqual(admin_res["gymWideStats"]["activeTrainees"], 7)
        self.assertIn("8:00 PM", admin_res["alerts"][1]["detail"])

        trainer_res = run_role_assistant({
            "role": "trainer",
            "actorUid": "trainer-1",
            "actorName": "Marcus",
            "traineeName": "Kiran",
            "workoutSchedules": [
                {"date": "2026-12-20", "startTime": "20:00", "endTime": "21:00", "status": "missed", "sessionTitle": "Upper"},
                {"date": "2026-12-21", "startTime": "20:00", "endTime": "21:00", "status": "missed", "sessionTitle": "Upper"},
            ],
            "workoutLogs": [
                {
                    "status": "completed",
                    "workoutDate": "2026-12-10",
                    "actualDetails": [{"exerciseName": "Bench Press", "weightKg": 60}],
                },
                {
                    "status": "completed",
                    "workoutDate": "2026-12-17",
                    "actualDetails": [{"exerciseName": "Bench Press", "weightKg": 60}],
                },
            ],
        })
        self.assertEqual(trainer_res["role"], "trainer")
        self.assertIn("read-only", trainer_res["readOnlyStatusNotice"].lower())
        alert_cats = [a["category"] for a in trainer_res["alerts"]]
        self.assertIn("REPEATED_MISSED_SESSIONS", alert_cats)
        self.assertIn("STALLED_LIFT", alert_cats)
        self.assertTrue(any("8:00 PM – 9:00 PM" in d["body"] for d in trainer_res["drafts"]))

        trainee_res = run_role_assistant({
            "role": "trainee",
            "actorUid": "trainee-1",
            "actorName": "Aarav",
            "referenceNowIso": "2026-12-21T14:25:00+00:00",
            "earlyGraceMinutes": 10,
            "workoutSchedules": [
                {
                    "id": "sch-live",
                    "sessionTitle": "Upper Strength",
                    "date": "2026-12-21",
                    "startTime": "20:00",
                    "endTime": "21:00",
                    "startAtMs": 1797863400000,
                    "endAtMs": 1797867000000,
                    "status": "scheduled",
                }
            ],
            "workoutLogs": [
                {"status": "completed", "workoutDate": "2026-12-20"},
                {"status": "completed", "workoutDate": "2026-12-18"},
            ],
            "workoutPlan": {
                "name": "Upper Power",
                "exercises": [{"name": "Bench Press", "muscleGroup": "Chest", "restSeconds": 120}],
            },
        })
        self.assertEqual(trainee_res["role"], "trainee")
        self.assertEqual(trainee_res["countdown"]["phase"], "check_in_open")
        self.assertEqual(trainee_res["countdown"]["timeRange12h"], "8:00 PM – 9:00 PM")
        self.assertEqual(trainee_res["streak"]["currentStreak"], 2)
        self.assertTrue(len(trainee_res["cues"]["warmUp"]) >= 2)
        self.assertTrue(any(d["kind"] == "excuse_note" for d in trainee_res["drafts"]))

    def test_gemini_explainer_missing_key_fallback(self):
        from app.services.gemini_explainer import GeminiSettings, generate_ai_summary

        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        res = run_trainee_analysis({
            "trainee_id": "t-fb",
            "period_start": p_start.isoformat(),
            "period_end": today.isoformat(),
            "reference_today": today.isoformat(),
            "workout_schedule": make_schedule(p_start, 3),
            "workout_logs": [],
            "fitness_goals": [],
            "measurement_history": [],
            "progress_feedback": [],
        })
        ai = generate_ai_summary(
            res,
            settings=GeminiSettings(
                api_key=None,
                model="gemini-4-hydrogen",
                timeout_seconds=5.0,
                endpoint="https://example.invalid/interactions",
            ),
        )
        self.assertEqual(ai["provider"], "deterministic_fallback")
        self.assertEqual(ai["fallback_reason"], "missing_api_key")
        self.assertIn("generative_ai_output", res)
        self.assertIn("disclaimer", ai)
        self.assertTrue(len(ai["main_findings"]) >= 2)

    def test_gemini_explainer_success_and_invalid_json_fallback(self):
        import json

        from app.services.gemini_explainer import GeminiSettings, generate_ai_summary

        today = date(2026, 12, 17)
        p_start = today - timedelta(days=13)
        settings = GeminiSettings(
            api_key="test-key",
            model="gemini-4-hydrogen",
            timeout_seconds=5.0,
            endpoint="https://example.invalid/interactions",
        )
        gemini_json = json.dumps({
            "output_text": json.dumps({
                "overall_summary": "Verified Gemini summary.",
                "main_findings": ["All scheduled sessions accounted for."],
                "progress_explanation": "Weight trend is stable.",
                "potential_issues": [],
                "follow_up_suggestions": ["Optional check-in with trainee."],
                "data_limitations": [],
            })
        })

        def ok_transport(_url, headers, _body, _timeout):
            self.assertEqual(headers.get("x-goog-api-key"), "test-key")
            return 200, gemini_json

        res = run_trainee_analysis(
            {
                "trainee_id": "t-gem",
                "period_start": p_start.isoformat(),
                "period_end": today.isoformat(),
                "reference_today": today.isoformat(),
                "workout_schedule": make_schedule(p_start, 2),
                "workout_logs": [],
                "fitness_goals": [],
                "measurement_history": [],
                "progress_feedback": [],
            },
            summary_generator=lambda report: generate_ai_summary(
                report, settings=settings, transport=ok_transport, max_retries=0
            ),
        )
        self.assertEqual(res["generative_ai_output"]["provider"], "gemini")
        self.assertIsNone(res["generative_ai_output"]["fallback_reason"])
        self.assertEqual(res["trend_summary"], "Verified Gemini summary.")

        bad_ai = generate_ai_summary(
            res,
            settings=settings,
            transport=lambda _u, _h, _b, _t: (200, "{not-valid-json"),
            max_retries=0,
        )
        self.assertEqual(bad_ai["provider"], "deterministic_fallback")
        self.assertEqual(bad_ai["fallback_reason"], "invalid_json")

        err_ai = generate_ai_summary(
            res,
            settings=settings,
            transport=lambda _u, _h, _b, _t: (503, "unavailable"),
            max_retries=0,
        )
        self.assertEqual(err_ai["provider"], "deterministic_fallback")
        self.assertEqual(err_ai["fallback_reason"], "http_error")

    def test_health_endpoint_metadata(self):
        import os
        from unittest.mock import patch

        from app.routers.analytics import health

        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}, clear=False):
            payload = health().model_dump()
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["service"], "pulsetrack-analytics")
        self.assertFalse(payload["gemini_api_key_configured"])
        self.assertNotIn("api_key", payload)

    def test_analyze_progress_request_schema_validation(self):
        from pydantic import ValidationError

        from app.schemas.analytics import AnalyzeProgressRequest

        # Missing required fields must fail validation (HTTP 422 in FastAPI)
        with self.assertRaises(ValidationError):
            AnalyzeProgressRequest.model_validate({})
        with self.assertRaises(ValidationError):
            AnalyzeProgressRequest.model_validate({"trainee_id": "   ", "period_start": "2026-12-01", "period_end": "2026-12-14"})
        with self.assertRaises(ValidationError):
            AnalyzeProgressRequest.model_validate({"trainee_id": "t-1", "period_start": "not-a-date", "period_end": "2026-12-14"})
        with self.assertRaises(ValidationError):
            AnalyzeProgressRequest.model_validate({"trainee_id": "t-1", "period_start": "2026-12-20", "period_end": "2026-12-14"})
        with self.assertRaises(ValidationError):
            AnalyzeProgressRequest.model_validate({
                "trainee_id": "t-1",
                "period_start": "2026-12-01",
                "period_end": "2026-12-14",
                "workout_logs": "not-a-list",
            })

        valid = AnalyzeProgressRequest.model_validate({
            "trainee_id": " t-1 ",
            "period_start": "2026-12-01",
            "period_end": "2026-12-14",
            "unexpected_extra": "dropped",
        })
        dumped = valid.model_dump()
        self.assertEqual(dumped["trainee_id"], "t-1")
        self.assertNotIn("unexpected_extra", dumped)
        self.assertEqual(dumped["workout_logs"], [])

    def test_verify_service_token_env_gating(self):
        import os
        from unittest.mock import patch

        from fastapi import HTTPException

        from app.routers.analytics import verify_service_token

        # Local dev without token stays open
        with patch.dict(os.environ, {"APP_ENV": "development", "AI_SERVICE_TOKEN": ""}, clear=False):
            verify_service_token("")

        # Configured token enforced with 401 on mismatch
        with patch.dict(os.environ, {"APP_ENV": "development", "AI_SERVICE_TOKEN": "secret-tok"}, clear=False):
            verify_service_token("secret-tok")
            with self.assertRaises(HTTPException) as ctx:
                verify_service_token("wrong-tok")
            self.assertEqual(ctx.exception.status_code, 401)

        # Non-local/production without token fails closed with 503
        with patch.dict(os.environ, {"APP_ENV": "production", "AI_SERVICE_TOKEN": ""}, clear=False):
            with self.assertRaises(HTTPException) as ctx:
                verify_service_token("")
            self.assertEqual(ctx.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
