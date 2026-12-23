# PulseTrack

**PulseTrack** (Fitness Progress & Trainer Follow-Up Intelligence) is a role-based fitness coaching platform built with React, TypeScript, Vite, Tailwind CSS, Firebase (Authentication, Cloud Firestore, Cloud Functions), and a Python FastAPI analytics microservice.

## Repository Structure & Ownership

To prevent merge conflicts, pull requests follow strict folder ownership boundaries:

| Path | Owner / Area | Description |
| --- | --- | --- |
| `frontend/` | Frontend (FSD) | React + Vite + Tailwind CSS app, role-scoped dashboards, check-in UX, and client services |
| `backend/fastapi-analytics/` | AI / Analytics | Python FastAPI service exposing `/health`, `/analyze/progress`, and `/analyze/assistant` |
| `firebase/` & `.firebaserc` | Backend / Firebase | Firestore rules, composite indexes, Cloud Functions, emulator config, and rules tests |
| `docs/architecture/` | Docs / Architecture | Architecture overview and Mermaid system flow diagrams |
| `README.md`, `.gitignore`, `.github/` | Repo Hygiene | Setup guides, ignore rules, and PR review template |

See the [PulseTrack Architecture Overview](docs/architecture/pulsetrack-architecture.md) for the full system flowchart and state lifecycle.

## Role Workspaces

- **Admin (7 sidebar items):** `Dashboard`, `Trainees`, `Trainers`, `Workout Schedule`, `Feedback`, `Audit & Access`, `Settings`.
- **Trainer (7 sidebar items):** `Dashboard`, `Trainees` (with `Measurements & Progress` tabs), `Workout Plans` (with `?tab=logs`), `Nutrition Plans` (with `?tab=logs`), `Workout Schedule`, `AI Insights`, `Settings`.
- **Trainee (6 sidebar items):** `Dashboard`, `Workouts` (plans + logs tabs with Start/Complete/Excuse flow), `Nutrition` (plans + meal logs tabs), `Workout Schedule`, `AI Insights`, `Settings`.

Key behaviors:
- All displayed times use 12-hour **AM/PM** formatting (`hour12: true`).
- Trainers cannot schedule workout slots in the past and view session status as **read-only**.
- Trainees control session check-in (`Start Workout`, `Complete Workout`, excuse request), with `"Time Completed — Session Not Ended"` amber warnings for active sessions past their end time.
- AI recommendations are advisory only and logged to `auditLogs` without mutating approved plans.

## Local Setup

### 1. Frontend (`frontend/`)

Prerequisites: Node.js 20+ and npm.

```powershell
cd frontend
npm install
Copy-Item .env.example .env
# Edit .env with your Firebase web config and mode flags:
# VITE_USE_MOCK_DATA=false
# VITE_USE_CLOUD_FUNCTIONS=false
# VITE_AI_SERVICE_URL=http://127.0.0.1:8000
npm run dev
```

Open `http://localhost:5173/login` (use `localhost` rather than `127.0.0.1` so Firebase Google Sign-In works with the authorized domain).

Verification commands:

```powershell
cd frontend
npx tsc --noEmit
npm run build
npm run lint
```

### 2. FastAPI Analytics Service (`backend/fastapi-analytics/`)

Prerequisites: Python 3.11+.

```powershell
cd backend/fastapi-analytics
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Interactive OpenAPI docs are available locally at `http://127.0.0.1:8000/docs`, and health check responds at `http://127.0.0.1:8000/health`.

Run unit tests:

```powershell
python -c "import sys, unittest; sys.path.insert(0, 'backend/fastapi-analytics'); res = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.discover('backend/fastapi-analytics/tests')); sys.exit(0 if res.wasSuccessful() else 1)"
```

Optional environment variables:
- `AI_ALLOWED_ORIGINS`: Comma-separated CORS origins (defaults to `http://127.0.0.1:5173,http://localhost:5173`).
- `AI_SERVICE_TOKEN`: Optional shared secret checked via the `X-Service-Token` header.

### 3. Firebase Configuration (`firebase/` & `.firebaserc`)

- Default Firebase project target in `.firebaserc`: **`pulsetrack-fitness`**.
- Open the [Firebase Console](https://console.firebase.google.com/project/pulsetrack-fitness/overview) to manage Authentication providers, Cloud Firestore, and billing.
- **Plan note:** Firestore rules/indexes and Auth work on the Spark plan; deploying `firebase/functions/` requires upgrading `pulsetrack-fitness` to the Blaze plan.

Install and run checks:

```powershell
cd firebase
npm install
npm --prefix functions install
npm run build
npm run test:rules
```

Deploy Firestore rules and indexes:

```powershell
cd firebase
npm run deploy:firestore
```

Deploy Cloud Functions (requires Blaze plan):

```powershell
cd firebase
npm run deploy:functions
```

## Contributing & PR Workflow

- **Never commit or push directly to `main`.**
- Always run `git fetch origin --prune`, fast-forward local `main`, and branch from `origin/main`.
- Keep each PR strictly inside its owned directory (`frontend/`, `backend/fastapi-analytics/`, `firebase/`, or docs/hygiene).
- Stage explicit file paths instead of `git add .` so untracked local artifacts (`.env`, logs, `.zip`, generated `.pdf` files) are never committed.
- Use the [Pull Request template](.github/pull_request_template.md) checklist before requesting review.

## Local Reference Artifacts

A local PDF flowchart (`PulseTrack_FSD_Flowchart.pdf`) may be kept at the repository root for presentations and is ignored by `.gitignore`.
