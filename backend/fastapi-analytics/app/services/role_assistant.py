"""Role-scoped deterministic AI assistant for Admin, Trainer, and Trainee views."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import re
from typing import Any, Dict, List, Optional, Tuple


CLOCK_RE = re.compile(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$")


def format_time_12h(raw: Optional[str]) -> str:
    """Format HH:mm / HH:mm:ss / ISO timestamps into explicit 12-hour AM/PM."""
    if not raw or not isinstance(raw, str):
        return "—"
    text = raw.strip()
    if not text:
        return "—"

    match = CLOCK_RE.match(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2))
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            suffix = "PM" if hour >= 12 else "AM"
            h12 = 12 if (hour % 12 == 0) else (hour % 12)
            return f"{h12}:{minute:02d} {suffix}"
        return text

    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        suffix = "PM" if parsed.hour >= 12 else "AM"
        h12 = 12 if (parsed.hour % 12 == 0) else (parsed.hour % 12)
        return f"{h12}:{parsed.minute:02d} {suffix}"
    except ValueError:
        return text


def format_time_range_12h(start: Optional[str], end: Optional[str]) -> str:
    s = format_time_12h(start)
    e = format_time_12h(end)
    if s == "—" and e == "—":
        return "—"
    if e == "—":
        return s
    if s == "—":
        return e
    return f"{s} – {e}"


def _format_duration_short(seconds: int) -> str:
    safe = max(0, int(seconds))
    if safe < 60:
        return "less than 1m"
    days = safe // 86400
    hours = (safe % 86400) // 3600
    minutes = (safe % 3600) // 60
    if days > 0:
        return f"{days}d {hours}h"
    if hours > 0:
        return f"{hours}h {minutes}m" if minutes > 0 else f"{hours}h"
    return f"{minutes}m"


def _parse_iso_ms(raw: Optional[str]) -> Optional[float]:
    if not raw or not isinstance(raw, str):
        return None
    try:
        dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp() * 1000.0
    except ValueError:
        return None


def _build_stalled_lifts(logs: List[Dict[str, Any]]) -> List[Tuple[str, float, int]]:
    """Detect exercises with >= 2 completed logs showing flat or declining load."""
    history: Dict[str, List[Tuple[str, float]]] = defaultdict(list)
    for log in logs:
        if str(log.get("status") or "").lower() != "completed":
            continue
        w_date = str(log.get("workoutDate") or "")
        for item in log.get("actualDetails") or []:
            name = str(item.get("exerciseName") or "").strip()
            weight = item.get("weightKg")
            if name and isinstance(weight, (int, float)) and float(weight) > 0:
                history[name].append((w_date, float(weight)))

    stalled: List[Tuple[str, float, int]] = []
    for name, entries in history.items():
        if len(entries) < 2:
            continue
        entries.sort(key=lambda pair: pair[0])
        weights = [w for _, w in entries[-3:]]
        if len(weights) >= 2 and weights[-1] <= weights[0]:
            stalled.append((name, weights[-1], len(weights)))
    return stalled


def _build_cues_for_plan(
    session_title: str,
    time_range_12h: str,
    workout_plan: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    exercises = (workout_plan or {}).get("exercises") or []
    muscle_groups = " ".join(str(ex.get("muscleGroup") or "").lower() for ex in exercises)
    plan_title = str((workout_plan or {}).get("name") or session_title or "Workout Session")

    if any(k in muscle_groups for k in ("leg", "quad", "glute", "hamstring", "lower")):
        warm_up = [
            "5 min brisk incline walk or cycling to elevate core temperature",
            "2 x 10 bodyweight squats + hip flexor dynamic lunges per side",
            "1 light ramp-up set (~50% load) on the first compound lift",
        ]
        form_cues = [
            "Brace the core before every rep and keep knees tracking over mid-foot",
            "Control the lowering phase (2–3s eccentric) before driving through full foot",
            "Maintain neutral spine on hinges and squats; avoid bouncing at the bottom",
        ]
        cool_down = [
            "3 min easy walk until heart rate settles",
            "45s per side quad, hamstring, and pigeon/hip stretch",
        ]
    elif any(k in muscle_groups for k in ("chest", "back", "shoulder", "arm", "upper", "push", "pull")):
        warm_up = [
            "4 min light rowing or arm circles + band pull-aparts (2 x 15)",
            "Scapular push-ups or dead hangs (2 x 20s) to prep shoulder stability",
            "1 controlled warm-up set on the opening pressing or pulling movement",
        ]
        form_cues = [
            "Pack shoulder blades down and back before pressing or pulling",
            "Keep wrists stacked directly over elbows and pause briefly at peak contraction",
            "Avoid shrugging or excessive lower-back arch on overhead movements",
        ]
        cool_down = [
            "60s doorway chest stretch + 45s per side lat stretch",
            "Slow nasal breathing (5 deep breaths) to kick-start recovery",
        ]
    else:
        warm_up = [
            "5 min easy cardio (walk, bike, or jump rope light cadence)",
            "Dynamic thoracic rotations, hip circles, and bodyweight squats (10 each)",
        ]
        form_cues = [
            "Prioritize smooth tempo and full pain-free range of motion",
            "Log completed sets, reps, and perceived exertion (RPE) right after finishing",
        ]
        cool_down = [
            "3–5 min light walk and gentle full-body static stretching",
            "Hydrate and refuel with protein within 60–90 minutes",
        ]

    rest_values = [
        int(ex["restSeconds"])
        for ex in exercises
        if isinstance(ex.get("restSeconds"), (int, float)) and ex["restSeconds"] > 0
    ]
    if rest_values:
        avg_rest = round(sum(rest_values) / len(rest_values))
        rest_pacing = f"Target ~{avg_rest}s rest between working sets ({min(rest_values)}–{max(rest_values)}s plan range)."
    else:
        rest_pacing = "Target 60–90s rest between accessory sets and 90–150s on heavy compounds."

    return {
        "sessionTitle": plan_title,
        "timeRange12h": time_range_12h,
        "warmUp": warm_up,
        "formCues": form_cues,
        "restPacing": rest_pacing,
        "coolDown": cool_down,
    }


def _compute_streak(logs: List[Dict[str, Any]], schedules: List[Dict[str, Any]]) -> Dict[str, Any]:
    by_date: Dict[str, str] = {}
    completed = 0
    missed = 0
    excused = 0
    for log in logs:
        st = str(log.get("status") or "").lower()
        d = str(log.get("workoutDate") or "")
        if st == "completed":
            completed += 1
            by_date[d] = "completed"
        elif st == "missed":
            missed += 1
            by_date.setdefault(d, "missed")
        elif st == "excused":
            excused += 1
            by_date.setdefault(d, "excused")

    for sch in schedules:
        st = str(sch.get("status") or "").lower()
        d = str(sch.get("date") or "")
        if st == "completed" and by_date.get(d) != "completed":
            completed += 1
            by_date[d] = "completed"
        elif st == "missed" and d not in by_date:
            missed += 1
            by_date[d] = "missed"
        elif st == "excused" and d not in by_date:
            excused += 1
            by_date[d] = "excused"

    streak = 0
    for d in sorted(by_date.keys(), reverse=True):
        if by_date[d] == "completed":
            streak += 1
        elif by_date[d] == "excused":
            continue
        else:
            break

    denom = completed + missed
    completion_rate = round((completed / denom) * 100.0, 1) if denom > 0 else None
    return {
        "currentStreak": streak,
        "completedLast30Days": completed,
        "missedLast30Days": missed,
        "excusedLast30Days": excused,
        "completionRatePct": completion_rate,
    }


def _run_admin_assistant(payload: Dict[str, Any], generated_at: str) -> Dict[str, Any]:
    logs = payload.get("workoutLogs") or []
    schedules = payload.get("workoutSchedules") or []
    total_trainees = int(payload.get("totalTrainees") or 0)
    active_trainees = int(payload.get("activeTrainees") or 0)
    total_trainers = int(payload.get("totalTrainers") or 0)
    pending_flags = int(payload.get("pendingReviewFlags") or 0)
    audit_count = int(payload.get("auditLogCount") or 0)

    completed_logs = sum(1 for l in logs if str(l.get("status") or "").lower() == "completed")
    missed_logs = sum(1 for l in logs if str(l.get("status") or "").lower() == "missed")
    excused_logs = sum(1 for l in logs if str(l.get("status") or "").lower() == "excused")
    unreported_logs = sum(1 for l in logs if str(l.get("status") or "").lower() == "unreported")
    denom = completed_logs + missed_logs
    rate = round((completed_logs / denom) * 100.0, 1) if denom > 0 else None

    missed_schedules = sorted(
        [s for s in schedules if str(s.get("status") or "").lower() == "missed"],
        key=lambda s: (str(s.get("date") or ""), str(s.get("startTime") or "")),
    )
    alerts: List[Dict[str, Any]] = []
    if pending_flags > 0:
        alerts.append({
            "severity": "HIGH" if pending_flags >= 3 else "MEDIUM",
            "category": "PENDING_FLAGS",
            "title": f"{pending_flags} review flag(s) awaiting coaching decision",
            "detail": "AI suggestions never auto-edit approved plans; verify trainer follow-through in AI Insights.",
        })
    if len(missed_schedules) >= 2:
        latest_range = format_time_range_12h(
            missed_schedules[-1].get("startTime"), missed_schedules[-1].get("endTime")
        )
        alerts.append({
            "severity": "MEDIUM",
            "category": "MISSED_SESSIONS",
            "title": f"{len(missed_schedules)} missed scheduled session(s) across studio",
            "detail": f"Most recent missed slot: {missed_schedules[-1].get('traineeName', 'Trainee')} ({missed_schedules[-1].get('date', '')} {latest_range}).",
        })

    sufficiency = "SUFFICIENT" if len(logs) >= 5 else ("PARTIAL" if len(logs) > 0 else "INSUFFICIENT")
    summary = (
        f"Studio tracks {active_trainees}/{total_trainees} active trainees across {total_trainers} trainer(s). "
        f"Workout completion sits at {f'{rate}%' if rate is not None else 'N/A'} "
        f"({completed_logs} completed, {missed_logs} missed, {excused_logs} excused, {unreported_logs} unreported), "
        f"with {pending_flags} pending review flag(s) and {audit_count} audited action(s)."
    )

    drafts = [{
        "id": "admin-digest",
        "kind": "admin_summary",
        "title": "Admin Operations Digest",
        "body": (
            f"PulseTrack Studio Check-In: {active_trainees} active trainees, {total_trainers} coaches, "
            f"{completed_logs} completed workouts, {missed_logs} missed, {pending_flags} open review flags."
        ),
    }]

    return {
        "role": "admin",
        "headline": "Studio-Wide AI Operations Brief",
        "summary": summary,
        "highlights": [
            f"Active trainee ratio: {active_trainees}/{total_trainees}",
            f"Recorded audit events: {audit_count}",
            f"Missed schedule slots needing follow-up: {len(missed_schedules)}",
        ],
        "alerts": alerts,
        "drafts": drafts,
        "gymWideStats": {
            "totalTrainees": total_trainees,
            "activeTrainees": active_trainees,
            "totalTrainers": total_trainers,
            "completedLogs": completed_logs,
            "missedLogs": missed_logs,
            "excusedLogs": excused_logs,
            "unreportedLogs": unreported_logs,
            "completionRatePct": rate,
            "pendingReviewFlags": pending_flags,
            "auditLogCount": audit_count,
        },
        "dataSufficiency": sufficiency,
        "generatedAt": generated_at,
        "source": "fastapi",
    }


def _run_trainer_assistant(payload: Dict[str, Any], generated_at: str) -> Dict[str, Any]:
    logs = payload.get("workoutLogs") or []
    schedules = payload.get("workoutSchedules") or []
    trainee_name = str(payload.get("traineeName") or "Assigned Roster")
    read_only_notice = (
        "Attendance status is strictly read-only for trainers and updates automatically from "
        "trainee check-ins or scheduled end times."
    )

    completed = sum(1 for l in logs if str(l.get("status") or "").lower() == "completed")
    missed_logs = [l for l in logs if str(l.get("status") or "").lower() == "missed"]
    excused = sum(1 for l in logs if str(l.get("status") or "").lower() == "excused")
    unreported = sum(1 for l in logs if str(l.get("status") or "").lower() == "unreported")

    missed_schedules = sorted(
        [s for s in schedules if str(s.get("status") or "").lower() == "missed"],
        key=lambda s: (str(s.get("date") or ""), str(s.get("startTime") or "")),
    )
    stalled_lifts = _build_stalled_lifts(logs)

    alerts: List[Dict[str, Any]] = []
    drafts: List[Dict[str, Any]] = []

    if len(missed_schedules) >= 2 or len(missed_logs) >= 2:
        sample_slot = missed_schedules[-1] if missed_schedules else None
        slot_text = (
            f"{sample_slot.get('date', '')} {format_time_range_12h(sample_slot.get('startTime'), sample_slot.get('endTime'))}"
            if sample_slot
            else "recent sessions"
        )
        alerts.append({
            "severity": "HIGH" if (len(missed_schedules) >= 3 or len(missed_logs) >= 3) else "MEDIUM",
            "category": "REPEATED_MISSED_SESSIONS",
            "title": f"Repeated missed sessions detected ({max(len(missed_schedules), len(missed_logs))})",
            "detail": f"Most recent missed slot: {slot_text}. Check recovery and schedule timing.",
            "readOnlyNotice": read_only_notice,
        })
        drafts.append({
            "id": "trainer-missed-followup",
            "kind": "follow_up",
            "title": "Follow-Up Message Draft (12-hour AM/PM)",
            "timeRange12h": format_time_range_12h(
                sample_slot.get("startTime"), sample_slot.get("endTime")
            )
            if sample_slot
            else None,
            "body": (
                f"Hi {trainee_name}, I noticed the recent missed workout ({slot_text}). "
                "Let me know if we should adjust your session window to better fit your week."
            ),
        })

    if stalled_lifts:
        for lift_name, last_weight, count in stalled_lifts[:3]:
            alerts.append({
                "severity": "LOW",
                "category": "STALLED_LIFT",
                "title": f"Possible plateau on {lift_name}",
                "detail": f"Last {count} logged sessions stayed at or below {last_weight:g} kg.",
                "readOnlyNotice": read_only_notice,
            })
        top_lift, top_weight, _ = stalled_lifts[0]
        drafts.append({
            "id": "trainer-progression-note",
            "kind": "progression_note",
            "title": f"Progression Note Draft — {top_lift}",
            "body": (
                f"Maintain {top_weight:g} kg on {top_lift} with crisp tempo and add 1 rep per set "
                "before stepping up load by +2.5 kg next week."
            ),
        })
    elif completed >= 1:
        drafts.append({
            "id": "trainer-progression-default",
            "kind": "progression_note",
            "title": "Coaching Progression Note Draft",
            "body": (
                f"Solid logging across {completed} completed session(s) for {trainee_name}. "
                "Confirm RPE stays around 7–8 before adding volume or load next cycle."
            ),
        })

    upcoming = [
        s
        for s in schedules
        if str(s.get("status") or "").lower() in ("scheduled", "in_progress")
    ]
    if upcoming and not drafts:
        nxt = upcoming[0]
        slot_12h = format_time_range_12h(nxt.get("startTime"), nxt.get("endTime"))
        drafts.append({
            "id": "trainer-checkin-followup",
            "kind": "follow_up",
            "title": "Upcoming Session Check-In Draft",
            "timeRange12h": slot_12h,
            "body": (
                f"Hi {trainee_name}, looking forward to your upcoming session "
                f"\"{nxt.get('sessionTitle', 'Workout')}\" on {nxt.get('date', '')} ({slot_12h})."
            ),
        })

    sufficiency = "SUFFICIENT" if len(logs) >= 4 else ("PARTIAL" if len(logs) > 0 else "INSUFFICIENT")
    summary = (
        f"Reviewed {len(logs)} workout log(s) for {trainee_name}: {completed} completed, "
        f"{len(missed_logs)} missed, {excused} excused, {unreported} unreported. "
        f"Detected {len(missed_schedules)} missed schedule slot(s) and {len(stalled_lifts)} stalled lift(s)."
    )

    highlights = [
        f"Completed logs: {completed} • Missed logs: {len(missed_logs)}",
        f"Unreported logs (kept separate from missed): {unreported}",
        f"Stalled lifts flagged: {len(stalled_lifts)}",
    ]

    return {
        "role": "trainer",
        "headline": f"Trainer Log Assistant — {trainee_name}",
        "summary": summary,
        "highlights": highlights,
        "alerts": alerts,
        "drafts": drafts,
        "readOnlyStatusNotice": read_only_notice,
        "dataSufficiency": sufficiency,
        "generatedAt": generated_at,
        "source": "fastapi",
    }


def _run_trainee_assistant(payload: Dict[str, Any], generated_at: str) -> Dict[str, Any]:
    schedules = payload.get("workoutSchedules") or []
    logs = payload.get("workoutLogs") or []
    workout_plan = payload.get("workoutPlan")
    grace_minutes = int(payload.get("earlyGraceMinutes") or 10)
    now_ms = _parse_iso_ms(payload.get("referenceNowIso")) or (
        datetime.now(timezone.utc).timestamp() * 1000.0
    )

    priority_rank = {"in_progress": 0, "scheduled": 1, "completed": 2, "excused": 3, "missed": 4}
    ordered = sorted(
        schedules,
        key=lambda s: (
            priority_rank.get(str(s.get("status") or "scheduled").lower(), 5),
            str(s.get("date") or ""),
            str(s.get("startTime") or ""),
        ),
    )
    target = ordered[0] if ordered else None

    countdown = None
    cues = None
    drafts: List[Dict[str, Any]] = []
    alerts: List[Dict[str, Any]] = []
    if target:
        slot_12h = format_time_range_12h(target.get("startTime"), target.get("endTime"))
        start_12h = format_time_12h(target.get("startTime"))
        end_12h = format_time_12h(target.get("endTime"))
        start_ms = target.get("startAtMs")
        end_ms = target.get("endAtMs")
        st = str(target.get("status") or "scheduled").lower()

        sec_to_start: Optional[int] = None
        sec_to_open: Optional[int] = None
        sec_to_end: Optional[int] = None
        if isinstance(start_ms, (int, float)) and isinstance(end_ms, (int, float)):
            window_open_ms = start_ms - (grace_minutes * 60_000)
            sec_to_start = max(0, int(round((start_ms - now_ms) / 1000.0)))
            sec_to_open = max(0, int(round((window_open_ms - now_ms) / 1000.0)))
            sec_to_end = max(0, int(round((end_ms - now_ms) / 1000.0)))

            if st == "completed":
                phase, label, text = "completed", "Completed", f"Completed ({slot_12h})."
            elif st == "excused":
                phase, label, text = "excused", "Excused", f"Excused for {slot_12h}."
            elif st == "in_progress":
                phase = "in_progress"
                label = "In Progress"
                text = (
                    f"Session active · {_format_duration_short(sec_to_end)} left until {end_12h}."
                    if sec_to_end > 0
                    else f"Session active past {end_12h} — tap Complete Workout when done."
                )
            elif st == "missed" or now_ms > end_ms:
                phase, label, text = (
                    "ended_missed",
                    "Missed",
                    f"Scheduled window ended at {end_12h} without check-in.",
                )
            elif now_ms < window_open_ms:
                phase = "early_wait"
                label = "Upcoming"
                open_str = format_time_12h(
                    datetime.fromtimestamp(window_open_ms / 1000.0, tz=timezone.utc).isoformat()
                )
                text = f"Starts in {_format_duration_short(sec_to_start)} ({start_12h}). Check-in opens {grace_minutes} min early ({open_str} UTC)."
            else:
                phase = "check_in_open"
                label = "Check-In Open"
                text = f"Check-in is open now for {slot_12h} ({_format_duration_short(sec_to_end)} remaining)."
        else:
            phase = "completed" if st == "completed" else ("excused" if st == "excused" else "early_wait")
            label = st.replace("_", " ").title()
            text = f"Scheduled for {target.get('date', '')} ({slot_12h})."

        countdown = {
            "scheduleId": str(target.get("id") or ""),
            "sessionTitle": str(target.get("sessionTitle") or "Workout Session"),
            "date": str(target.get("date") or ""),
            "timeRange12h": slot_12h,
            "phase": phase,
            "statusLabel": label,
            "secondsToStart": sec_to_start,
            "secondsToWindowOpen": sec_to_open,
            "secondsToEnd": sec_to_end,
            "summary": text,
        }
        cues = _build_cues_for_plan(str(target.get("sessionTitle") or ""), slot_12h, workout_plan)

        if phase in ("early_wait", "check_in_open"):
            drafts.append({
                "id": "trainee-excuse-draft",
                "kind": "excuse_note",
                "title": "Excuse Note Draft (if you cannot attend)",
                "timeRange12h": slot_12h,
                "body": (
                    f"Unable to attend \"{target.get('sessionTitle', 'workout')}\" on {target.get('date', '')} "
                    f"({slot_12h}) due to a scheduling conflict. Planning to resume next session."
                ),
            })
        if phase == "ended_missed":
            alerts.append({
                "severity": "MEDIUM",
                "category": "MISSED_WINDOW",
                "title": "Session check-in window closed",
                "detail": f"Your {slot_12h} session ended without a Start Workout check-in.",
            })

    streak = _compute_streak(logs, schedules)
    rate_text = (
        f"{streak['completionRatePct']}%"
        if streak["completionRatePct"] is not None
        else "N/A"
    )
    summary = (
        f"Current streak: {streak['currentStreak']} consecutive session(s) "
        f"({streak['completedLast30Days']} completed, {streak['missedLast30Days']} missed, "
        f"{streak['excusedLast30Days']} excused)."
    )
    if countdown:
        summary = f"{countdown['sessionTitle']} ({countdown['timeRange12h']}): {countdown['summary']} {summary}"

    sufficiency = "SUFFICIENT" if len(logs) >= 3 else ("PARTIAL" if (logs or schedules) else "INSUFFICIENT")

    return {
        "role": "trainee",
        "headline": "Personal Session Coach & Check-In Prep",
        "summary": summary,
        "highlights": [
            f"Streak: {streak['currentStreak']} session(s)",
            f"Completion rate: {rate_text}",
            f"Next window: {countdown['timeRange12h']}" if countdown else "No session scheduled yet",
        ],
        "alerts": alerts,
        "drafts": drafts,
        "cues": cues,
        "countdown": countdown,
        "streak": streak,
        "dataSufficiency": sufficiency,
        "generatedAt": generated_at,
        "source": "fastapi",
    }


def run_role_assistant(payload: Dict[str, Any]) -> Dict[str, Any]:
    role = str(payload.get("role") or "").strip().lower()
    if role not in {"admin", "trainer", "trainee"}:
        raise ValueError("Invalid role. Expected 'admin', 'trainer', or 'trainee'.")
    generated_at = datetime.now(timezone.utc).isoformat()
    if role == "admin":
        return _run_admin_assistant(payload, generated_at)
    if role == "trainer":
        return _run_trainer_assistant(payload, generated_at)
    return _run_trainee_assistant(payload, generated_at)
