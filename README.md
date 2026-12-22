# PulseTrack Pro — Fitness Progress & Trainer Follow-Up Intelligence

A full-stack **Fitness Progress & Trainer Follow-Up Management Platform** built with **React + TypeScript + Tailwind CSS**, **Firebase (Auth, Cloud Firestore, Security Rules & Cloud Functions)**, and a **Python FastAPI + Pandas/NumPy AI Analytics Service**.

PulseTrack centralizes trainee management, trainer follow-ups, workout and nutrition planning, time-gated workout scheduling with live check-in/excuse tracking, body measurements, progress reports, immutable audit logging, and **role-scoped AI assistance** for **Administrators**, **Trainers**, and **Trainees** (plus **Nutrition Professionals**).

---

## Quick Links

| Service | Link | Description |
| :--- | :--- | :--- |
| **Frontend App (Local)** | [http://localhost:5173/](http://localhost:5173/) | Main React + Vite dashboard |
| **Login Page** | [http://localhost:5173/login](http://localhost:5173/login) | Email/password & Google Sign-In (`localhost` required for Google OAuth popup) |
| **AI Insights** | [http://localhost:5173/ai-insights](http://localhost:5173/ai-insights) | Role-scoped AI intelligence workspace |
| **FastAPI AI Service** | [http://127.0.0.1:8000](http://127.0.0.1:8000) | Python FastAPI analytics microservice |
| **FastAPI Swagger Docs** | [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) | Interactive API docs (`/health`, `/analyze/progress`, `/analyze/assistant`) |
| **Cloud Firestore Console** | [Firestore Data Console](https://console.firebase.google.com/project/pulsetrack-fitness/firestore/databases/-default-/data) | Live Firestore collections |
| **Firebase Auth Console** | [Authentication Users](https://console.firebase.google.com/project/pulsetrack-fitness/authentication/users) | Registered user accounts |
| **Firebase Project Overview** | [Project Console](https://console.firebase.google.com/project/pulsetrack-fitness/overview) | Project configuration & rules |

---

## Key Features & Workflows

### 1. Authentication & Role-Based Access
- Email/password authentication with password visibility toggle, Remember Me persistence (`localStorage` vs `sessionStorage`), and password reset emails.
- **Continue with Google** OAuth flow (with popup + redirect fallback and trainee-only self-onboarding enforced in Firestore Security Rules).
- **Protected routes & role guards** in the frontend paired with **server-side enforcement** in [backend/firestore.rules](backend/firestore.rules) and Cloud Functions.
- Offline **Demo / Mock Mode** (`VITE_USE_MOCK_DATA=true`) for testing without Firebase credentials; disabled in live Firebase mode (`VITE_USE_MOCK_DATA=false`).

### 2. Role-Based Dashboards
- **Administrator (`/admin/dashboard`)**: Total/active/inactive trainees, total trainers, active workout plans, pending plan & follow-up reviews, trainee growth & weekly completion charts, recent registrations, and activity feed.
- **Trainer (`/trainer/dashboard`)**: Assigned roster, today's sessions with **live read-only attendance status** synced via Firestore `onSnapshot`, completed/missed counts, pending follow-ups, weekly adherence chart, and recent trainee activity.
- **Trainee (`/trainee/dashboard`)**: Personal fitness goal, current vs target weight, completion percentage, prioritized **Today's Workout** card (showing active/scheduled sessions ahead of earlier missed slots), **AI Session Coach** with live countdown and cues, upcoming sessions with real-time sync, weight trend chart, recent measurements, coach feedback, and assigned nutrition plan.

### 3. Strict Time-Gated Workout Scheduling & Read-Only Trainer Attendance
- **Monthly, Weekly, and Daily calendar views** (`/schedule`) with real-time Firestore `onSnapshot` synchronization across trainer and trainee screens.
- **No past scheduling**: Creating or rescheduling a workout slot whose time has already passed in the local timezone (or where `endTime <= startTime`) is rejected on the client, store/Cloud Function, and `firestore.rules`.
- **Consistent 12-hour AM/PM formatting** everywhere via explicit `en-US` `hour12: true` formatting (`8:00 PM – 9:00 PM`, handling `12:00 AM` / `12:00 PM` safely) while keeping underlying inputs in 24-hour / ISO format.
- **Trainer attendance status is strictly read-only**: Trainers cannot manually override `Scheduled`, `In Progress`, `Completed`, `Excused`, or `Missed` in the UI, services, Cloud Functions, or Firestore rules. Trainers may only edit non-status session details (`isTrainerDetailsOnlyEdit`) and trigger automated post-end `scheduled -> missed` transitions (`isTrainerAutomatedAutoMiss`).
- **Trainee check-in & excuse flow**:
  - `Start Workout` (`scheduled -> in_progress`): Opens 10 minutes before scheduled start time (configurable grace window) and closes at scheduled end time; records `startedAt` and audit log.
  - `Complete Workout` (`in_progress -> completed`): Available after starting; records `completedAt` and audit log.
  - `Request Excuse` (`scheduled -> excused`): Available before scheduled end time with a required reason (`>= 3` characters); records `excusedAt`, trainer notification, and `SCHEDULE_EXCUSE_SUBMITTED` audit log.
  - Sessions that pass their scheduled end time with no start, completion, or excuse automatically resolve to **`Missed`**.

### 4. Management Modules
- **Trainees (`/trainees`, `/trainees/:id`)**: Search, filter (trainer, goal, status), sort, paginate, add/edit/deactivate, tabbed detail view covering profile, fitness goal milestones, plans, workout/measurement history, progress charts, and feedback timeline.
- **Trainers (`/trainers`)**: Admin-only staff directory, provisioning, and roster assignment.
- **Workout Plans (`/workout-plans`)**: Card & table views, exercise blocks (sets, reps, rest duration), trainee assignment, version history tracking, admin approval workflow, and **My Scheduled Workouts** panel for trainees with live check-in/excuse controls.
- **Nutrition Plans & Meal Logs (`/nutrition-plans`, `/meal-logs`)**: Macro & calorie targets (protein, carbs, fats), 5 meal categories (breakfast, morning snack, lunch, evening snack, dinner), professional/admin approval workflow, and daily meal adherence logging.
- **Workout Logs (`/workout-logs`)**: Exercise-level completion tracking (`completed`, `missed`, `excused`, `unreported`), RPE, duration, trainer/trainee notes, and embedded **Trainer AI Log Assistant**.
- **Body Measurements (`/measurements`)**: Metric tracking with automatic BMI calculation, previous vs current comparison, and validation.
- **Progress Reports (`/progress`)**: Recharts weight progression, completion breakdown, goal alignment (direction-aware), and date range filters.
- **Feedback & Follow-Up (`/feedback`)**: Trainee check-ins, trainer comments, review statuses, follow-up dates, and timeline history.
- **Audit & Access Control (`/audit-logs`)**: Admin-only immutable audit trail and staff/admin provisioning (no public admin signup).
- **Profile & Settings (`/profile`, `/settings`)**: Profile editing, password change, and frontend preferences.

### 5. Role-Scoped AI Analytics & Assistant
- **Human-in-the-loop by design**: AI recommendations never automatically modify approved workout or nutrition plans. All AI runs are logged to `auditLogs` with `actorUid`, `actorRole`, `userId`, and timestamp.
- **Stage 3 FastAPI Progress Engine (`POST /analyze/progress`)**: Deterministic Pandas/NumPy engine computing adherence percentages, multi-period decline flags, repeated missed workout flags, unreported-vs-missed separation, missing measurements/updates, duplicate/outlier data quality warnings, and goal alignment.
- **Role-Scoped Assistant (`POST /analyze/assistant`)** via reusable `RoleAiAssistantPanel`:
  - **Admin**: Studio-wide KPI brief, completion rates, missed session alerts, open review flags, and operations digest.
  - **Trainer** (`/ai-insights` & `/workout-logs`): Summarizes assigned logs, flags repeated `Missed` sessions and stalled lifts, drafts progression notes and **12-hour AM/PM follow-up messages** (explicitly noting read-only status).
  - **Trainee** (`/ai-insights` & `/trainee/dashboard`): Live local countdown & check-in window indicator, warm-up / form cues / rest pacing / cool-down tailored to assigned exercises, ready-to-use excuse note draft, and personal workout streak.

---

## Role & Permission Matrix

| Capability | Admin | Trainer | Trainee | Nutrition Prof. |
| :--- | :---: | :---: | :---: | :---: |
| Manage users, trainers & audit logs | Yes | No | No | No |
| Access trainee profiles | All | Assigned only | Own only | Authorized |
| Create/edit workout plans | Yes | Yes | View assigned | View |
| Approve workout plans | Yes | No | No | No |
| Create/approve nutrition plans | Yes | Draft / review | View assigned | Yes |
| Schedule workout sessions (future only) | Yes | Assigned only | No | No |
| Override session attendance status | Emergency override | **No (Read-only)** | Check-in / Complete / Excuse own | No |
| Run AI Assistant | Studio-wide | Assigned only | Own session coach | Analytics staff view |

---

## Technology Stack & Why We Used It

### Frontend (`frontend/`)

| Technology | Version | Purpose |
| :--- | :--- | :--- |
| **React** | `^19.3.1` | Modular, reusable UI components and role-based dashboards |
| **TypeScript** | `~7.0.2` | Strict end-to-end static typing across mock and live Firebase contracts |
| **Vite** | `^8.4.3` | Fast HMR dev server, optimized production bundles, and vendor chunk splitting |
| **Tailwind CSS** (`@tailwindcss/vite`) | `^4.3.5` | Consistent Black & Red SaaS design system and responsive layouts |
| **React Router** (`react-router-dom`) | `^7.18.7` | Protected client routing and `React.lazy` + `Suspense` code splitting |
| **Firebase Web SDK** | `^13.5.1` | Auth, Cloud Firestore real-time listeners (`onSnapshot`), and callable Functions |
| **Axios** | `^1.22.0` | Prepared HTTP client with Bearer token interceptor and normalized errors |
| **Recharts** | `^3.11.3` | Responsive growth, completion, weight, and adherence charts |
| **React Hook Form** + **Resolvers** | `^7.93.0` / `^7.0.21` | Performant form state management across CRUD modals |
| **Zod** | `^4.6.7` | Runtime schema validation with clear field errors |
| **date-fns** | `^4.4.0` | Date arithmetic and calendar views (paired with `Intl.DateTimeFormat` 12-hour AM/PM) |
| **Lucide React** | `^1.93.0` | Consistent UI icons |
| **Sonner** | `^2.0.8` | Toast notifications |
| **oxlint** | `^1.97.0` | Fast React/TypeScript linting |

### Backend & Database (`backend/`)

| Technology | Version | Purpose |
| :--- | :--- | :--- |
| **Firebase Authentication** | Managed | Email/password, password reset, and Google Sign-In |
| **Cloud Firestore** | Managed | Real-time NoSQL database with composite indexes and `onSnapshot` sync |
| **Firestore Security Rules v2** | Rules v2 | Database-layer enforcement of roles, ownership, time windows, read-only trainer status, and `actorUid` guards |
| **Firebase Cloud Functions** (Node 20, TS `^5.7.0`, Zod `^3.24.0`) | `firebase-functions ^6.1.0`, `firebase-admin ^13.0.0` | Trusted server functions (`provisionUser`, `approveWorkoutPlan`, `approveNutritionPlan`, `scheduleWorkoutSession`, `requestStage3AiAnalysis`, `requestRoleAiAssistant`) for Blaze deployments |
| **Firebase Emulator Suite & Rules Unit Testing** | `firebase-tools ^14.0.0`, `@firebase/rules-unit-testing ^4.0.0` | Automated local security rule verification (`test:rules`) |

### AI Analytics Service (`backend/ai-service/`)

| Technology | Version | Purpose |
| :--- | :--- | :--- |
| **FastAPI** | `0.115.6` | High-speed Python REST API with automatic Swagger docs |
| **Uvicorn** | `0.34.0` | ASGI server serving `/health`, `/analyze/progress`, `/analyze/assistant` |
| **Pydantic** | `2.10.4` | Structured request/response validation |
| **Pandas** & **NumPy** | `2.2.3` / `2.2.1` | Deterministic adherence math, outlier/duplicate handling, and trend calculations |
| **scikit-learn** | `1.6.1` | Available for statistical modeling extensions |
| **Python `unittest`** | stdlib | Unit tests for adherence, data quality, 12-hour formatting, and role-scoped AI outputs |

---

## Project Structure

```text
gym/
├── README.md
├── .gitignore
├── frontend/
│   ├── .env.example              # Frontend environment template
│   ├── package.json
│   ├── vite.config.ts            # Vite config (COOP header for Google Sign-In + chunk splitting)
│   └── src/
│       ├── components/
│       │   ├── ai/               # RoleAiAssistantPanel.tsx
│       │   ├── layout/           # DashboardLayout, Sidebar, Navbar, ProtectedRoute
│       │   └── ui/               # Reusable Button, Card, Modal, DataTable, TraineeWorkoutActionButton, etc.
│       ├── context/              # AuthContext, useAuth
│       ├── pages/                # Dashboards, Trainees, Trainers, Plans, Schedule, Logs, Measurements, Progress, AI, Feedback, Admin, Settings
│       ├── services/             # apiClient, apiService, firebase, firebaseService, aiService, mockData, mockStore
│       ├── types/                # Shared TypeScript interfaces (single contract)
│       └── utils/                # formatters.ts (12-hour AM/PM), scheduleStatus.ts (time gating & countdown)
└── backend/
    ├── .firebaserc.example       # Firebase project alias template
    ├── firebase.json
    ├── firestore.rules           # Production-oriented security rules v2
    ├── firestore.indexes.json    # Composite indexes for scoped queries
    ├── package.json
    ├── functions/
    │   └── src/                  # index.ts (callable functions) & aiGateway.ts (AI bridges)
    ├── ai-service/
    │   ├── requirements.txt
    │   ├── app/                  # main.py, services/ (analysis_service.py, role_assistant.py), analytics/, utils/
    │   └── tests/                # test_analytics.py
    └── tests/
        └── firestore.rules.test.mjs
```

---

## Firestore Collections

- **Core**: `users`, `traineeProfiles`, `trainerProfiles`, `fitnessGoals`
- **Training & Nutrition**: `workoutPlans`, `workoutPlanVersions`, `nutritionPlans`, `workoutSchedules`, `workoutLogs`, `mealLogs`
- **Tracking & Governance**: `bodyMeasurements`, `progressFeedback`, `notifications`, `auditLogs` (append-only, immutable)
- **AI & Review Workflow**: `aiAnalysisResults`, `aiAlerts`, `reviewSuggestions`, `reviewActions` (immutable)

---

## Environment Modes

Copy `frontend/.env.example` to `frontend/.env` and configure:

| Mode | Flags | Behavior |
| :--- | :--- | :--- |
| **Mock / Demo Mode** | `VITE_USE_MOCK_DATA=true` | Local `localStorage` data via `mockStore.ts`; works completely offline with demo quick-login. |
| **Firebase Spark Mode (`$0`)** | `VITE_USE_MOCK_DATA=false`, `VITE_USE_CLOUD_FUNCTIONS=false` | Live Firebase Auth + Cloud Firestore + Security Rules directly (no Blaze billing required). |
| **Firebase Blaze Mode** | `VITE_USE_MOCK_DATA=false`, `VITE_USE_CLOUD_FUNCTIONS=true` | Routes privileged operations & AI bridges through deployed Cloud Functions. |

Set `VITE_AI_SERVICE_URL=http://127.0.0.1:8000` (and optional `VITE_AI_SERVICE_TOKEN` matching `AI_SERVICE_TOKEN` on FastAPI) to connect the live Python analytics engine.

> **Security Note:** Never commit `.env`, `.firebaserc`, service account JSON keys, or production credentials. Production secrets are excluded via `.gitignore`.

---

## Getting Started (Local Setup)

### 1. Install Dependencies

```bash
npm --prefix frontend install
npm --prefix backend install
npm --prefix backend/functions install
python -m pip install -r backend/ai-service/requirements.txt
```

### 2. Configure Environment

```bash
cp frontend/.env.example frontend/.env
cp backend/.firebaserc.example backend/.firebaserc
```

Update `frontend/.env` with your Firebase Web App config (or set `VITE_USE_MOCK_DATA=true` for demo mode).

### 3. Run Locally

```bash
# Terminal 1 — Frontend (use http://localhost:5173/login for Google Sign-In)
npm --prefix frontend run dev -- --host --port 5173

# Terminal 2 — Python FastAPI AI Service (http://127.0.0.1:8000)
cd backend && python -m uvicorn app.main:app --app-dir ai-service --host 127.0.0.1 --port 8000
```

---

## Verification & Testing Commands

```bash
# Frontend TypeScript check + production build
npm --prefix frontend run build

# Frontend lint (oxlint)
npm --prefix frontend run lint

# Cloud Functions TypeScript build
npm --prefix backend run build

# Python AI engine unit tests (8 tests)
npm --prefix backend run ai:test

# Firestore Security Rules emulator test suite (11 tests)
npm --prefix backend run test:rules

# Deploy Firestore rules & indexes
npm --prefix backend run deploy:firestore
```

---

## Additional Documentation

- Frontend guide: [frontend/README.md](frontend/README.md)
- Backend & Firebase guide: [backend/README.md](backend/README.md)

---

## License / Disclaimer

This application is built as a fitness progress tracking and trainer follow-up management system. AI insights and suggestions are deterministic analytical summaries intended to support qualified coaching staff — they do not provide medical diagnosis and never automatically change approved training or nutrition plans.
