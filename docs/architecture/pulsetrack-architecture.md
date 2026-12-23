# PulseTrack Architecture Overview

This document describes the system architecture, role-based routing, time-gated workout session lifecycle, real-time Cloud Firestore synchronization, and advisory FastAPI AI boundary for **PulseTrack** (Fitness Progress & Trainer Follow-Up Intelligence).

> A printable diagram (`PulseTrack_FSD_Flowchart.pdf`) is maintained locally as an untracked reference artifact and excluded from Git via `.gitignore`.

## System Flow

```mermaid
flowchart TD
    User["User Browser (React + Vite + Tailwind)"] --> Auth["Firebase Authentication (Email/Password or Google Sign-In)"]
    Auth --> RoleCheck["Role Resolution (Custom Claims + Firestore Profile)"]

    RoleCheck --> Admin["Admin Workspace (/admin/dashboard)"]
    RoleCheck --> Trainer["Trainer Workspace (/trainer/dashboard)"]
    RoleCheck --> Trainee["Trainee Workspace (/trainee/dashboard)"]

    Admin --> AdminRoutes["Trainees, Trainers, Workout Schedule, Feedback, Audit & Access, Settings"]
    Trainer --> TrainerRoutes["Trainees (Measurements & Progress Tabs), Workout Plans (+ Logs), Nutrition Plans (+ Logs), Workout Schedule, AI Insights, Settings"]
    Trainee --> TraineeRoutes["Workouts (Plans + Logs + Start/Finish), Nutrition (Plans + Meal Logs), Workout Schedule, AI Insights, Settings"]

    TrainerRoutes --> ScheduleGate["Schedule Creation Gate (Blocks Past Local Time Slots)"]
    ScheduleGate --> Firestore["Cloud Firestore (pulsetrack-fitness, Real-Time onSnapshot)"]

    TraineeRoutes --> CheckIn["Time-Gated Trainee Actions (Start, Complete, Request Excuse)"]
    CheckIn --> StateMachine["Dynamic Session Status Engine (12-Hour AM/PM Display)"]

    StateMachine --> S1["Scheduled (Before Start Time)"]
    StateMachine --> S2["In Progress (Active Check-In Window)"]
    StateMachine --> S3["Time Completed - Session Not Ended (Active Past End Time)"]
    StateMachine --> S4["Completed (Finished by Trainee)"]
    StateMachine --> S5["Excused (Recorded Reason)"]
    StateMachine --> S6["Missed (End Time Passed Without Start/Excuse)"]

    S1 --> Firestore
    S2 --> Firestore
    S3 --> Firestore
    S4 --> Firestore
    S5 --> Firestore
    S6 --> Firestore

    Firestore -->|"Live Subscriptions (Read-Only Status for Trainers)"| TrainerRoutes
    Firestore -->|"Operational Snapshot + Audit Queue"| AdminRoutes
    Firestore --> Rules["Firestore Security Rules (firebase/firestore.rules)"]

    TrainerRoutes --> AiClient["Frontend AI Client (aiService.ts)"]
    TraineeRoutes --> AiClient
    AiClient -->|"Optional Cloud Function Gateway (Blaze)"| Gateway["firebase/functions/src/aiGateway.ts"]
    AiClient -->|"Direct Local Dev Handoff"| FastAPI["FastAPI Analytics Service (backend/fastapi-analytics/)"]
    Gateway --> FastAPI

    FastAPI --> E1["GET /health"]
    FastAPI --> E2["POST /analyze/progress"]
    FastAPI --> E3["POST /analyze/assistant"]

    E2 --> Advisory["Advisory Output Only (No Automatic Plan Mutation)"]
    E3 --> Advisory
    Advisory --> Audit["auditLogs & Human-in-the-Loop Review"]
    Audit --> Firestore
```

## Key Architectural Boundaries

### 1. Authentication & Role-Based Routing
- **Firebase Authentication** handles Email/Password sign-in, Google Sign-In (authorized domain: `localhost`), session persistence, and password reset.
- **Role scoping** is enforced at two layers:
  - Client UI routing and redirects inside `frontend/src/App.tsx`, `frontend/src/components/layout/Sidebar.tsx`, and `frontend/src/components/layout/Navbar.tsx`.
  - Server-side access control inside `firebase/firestore.rules` (and `firebase/functions/src/index.ts` when Cloud Functions are deployed).
- Legacy URLs redirect cleanly to consolidated views:
  - **Admin:** Coaching/analytics routes (`/workout-plans`, `/nutrition-plans`, `/meal-logs`, `/workout-logs`, `/measurements`, `/progress`, `/ai-insights`) redirect to `/admin/dashboard`.
  - **Trainer:** `/meal-logs` -> `/trainer/nutrition-plans?tab=logs`, `/workout-logs` -> `/trainer/workout-plans?tab=logs`, `/measurements` & `/progress` -> `/trainer/trainees`, `/feedback` -> `/trainer/dashboard`.
  - **Trainee:** `/workout-plans` -> `/trainee/workouts`, `/workout-logs` -> `/trainee/workouts?tab=logs`, `/nutrition-plans` -> `/trainee/nutrition`, `/meal-logs` -> `/trainee/nutrition?tab=logs`, `/measurements` -> `/trainee/dashboard#measurements`, `/progress` -> `/trainee/dashboard#progress`, `/feedback` -> `/trainee/dashboard#feedback`.

### 2. Time-Gated Schedule & Check-In Lifecycle
- All schedule parsing and comparison uses local `startAtMs` / `endAtMs` timestamps in `frontend/src/utils/scheduleStatus.ts`.
- All user-facing times render in **12-hour AM/PM format** (`hour12: true` via `frontend/src/utils/formatters.ts`); `<input type="time">` controls retain 24-hour ISO input semantics.
- Trainers cannot create slots in the past and see attendance status as **read-only** (derived from trainee actions and current time).
- Trainees own `Start Workout`, `Complete Workout`, and excuse requests within the allowed time windows. Active sessions that pass their scheduled end time without finishing remain `in_progress` and display `"Time Completed — Session Not Ended"` so late completions are still traceable.
- Trainee workout-log completion status is locked read-only to prevent spoofing `completed` outside the check-in flow.

### 3. Real-Time Cloud Firestore Sync (`pulsetrack-fitness`)
- Live UI views subscribe via Firestore `onSnapshot` listeners and deduplicate schedule entries by document `id` to avoid optimistic-create duplicates.
- Security rules enforce tenant and ownership checks, including trainee self-updates for `targetWeightKg` on `traineeProfiles/{traineeId}` while keeping `assignedTrainerId`, `role`, and `status` immutable.
- Mock mode (`VITE_USE_MOCK_DATA=true`) remains isolated from live Firebase mode (`VITE_USE_MOCK_DATA=false`) with no silent fallback.

### 4. FastAPI AI Review Boundary (Advisory Only)
- `backend/fastapi-analytics/` hosts the standalone Python service (`app/routers/analytics.py`, `app/schemas/analytics.py`, `app/services/`, `app/analytics/`) with optional `X-Service-Token` verification.
- Exposed endpoints: `GET /health`, `POST /analyze/progress`, `POST /analyze/assistant`.
- AI outputs are strictly **advisory** — they never mutate approved workout or nutrition plans automatically. Human professionals remain the decision makers, and assistant runs are recorded in `auditLogs`.

## Repository Ownership Map

| Path | Responsibility |
| --- | --- |
| `frontend/` | React, TypeScript, Vite, Tailwind CSS UI, routing, Firebase client SDK, and AI client |
| `backend/fastapi-analytics/` | Python FastAPI analytics engine, role assistant, schemas, routers, and unit tests |
| `firebase/` & `.firebaserc` | Firestore rules, indexes, Cloud Functions, emulator config, and rules unit tests |
| `docs/architecture/` | Architecture diagrams and technical design notes |
| `README.md`, `.gitignore`, `.github/` | Repo setup documentation, ignore hygiene, and PR workflow template |
