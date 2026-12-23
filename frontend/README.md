# PulseTrack Pro — Frontend (`frontend/`)

React + TypeScript + Vite + Tailwind CSS v4 frontend for **Fitness Progress & Trainer Follow-Up Intelligence**.

## Quick Links (Frontend, Backend & Database)

| Service | Link | Notes |
| :--- | :--- | :--- |
| **Frontend App (Local)** | [http://127.0.0.1:5173/](http://127.0.0.1:5173/) | Main React + Vite dashboard |
| **Frontend Login** | [http://localhost:5173/login](http://localhost:5173/login) | Role login (`Admin`, `Trainer`, `Trainee`, Google Sign-In) |
| **Frontend AI Insights** | [http://127.0.0.1:5173/ai-insights](http://127.0.0.1:5173/ai-insights) | Role-scoped AI intelligence UI |
| **Backend AI Service (FastAPI)** | [http://127.0.0.1:8000](http://127.0.0.1:8000) | Python FastAPI analytics engine |
| **Backend AI Swagger Docs** | [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) | Interactive FastAPI API docs (`/health`, `/analyze/progress`, `/analyze/assistant`) |
| **Database — Cloud Firestore** | [Firestore Data Console](https://console.firebase.google.com/project/pulsetrack-fitness/firestore/databases/-default-/data) | Live Firestore collections (`pulsetrack-fitness`) |
| **Firebase Authentication** | [Auth Users Console](https://console.firebase.google.com/project/pulsetrack-fitness/authentication/users) | Live Firebase Auth user accounts |
| **Firebase Project Console** | [Project Overview](https://console.firebase.google.com/project/pulsetrack-fitness/overview) | Project `pulsetrack-fitness` (`pulsetrack-fitness.firebaseapp.com`) |

## Start Frontend & Backend Locally

Run from `d:\all project\gym`:

```powershell
# 1. Start Frontend (http://127.0.0.1:5173/)
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173

# 2. Start Backend FastAPI AI Service (http://127.0.0.1:8000)
Set-Location "d:\all project\gym\backend"; python -m uvicorn app.main:app --app-dir ai-service --host 127.0.0.1 --port 8000
```

## Environment Modes

Copy `.env.example` to `.env`:

- **Mock Mode (`VITE_USE_MOCK_DATA=true`)**: Uses local sample records in `src/services/mockStore.ts` and enables Demo Quick-Login on `/login`.
- **Firebase Spark Mode (`VITE_USE_MOCK_DATA=false`, `VITE_USE_CLOUD_FUNCTIONS=false`)**: Free `$0` live Cloud Firebase mode using **Firebase Authentication** and **Cloud Firestore** directly (no Blaze Cloud Functions required).
- **Firebase Blaze Mode (`VITE_USE_MOCK_DATA=false`, `VITE_USE_CLOUD_FUNCTIONS=true`)**: Routes privileged provisioning/approvals through deployed Cloud Functions. Demo quick-login is disabled whenever `VITE_USE_MOCK_DATA=false`.

## Scripts

```bash
npm install
npm run dev      # Development server
npm run build    # TypeScript strict check + Vite production build
npm run lint     # oxlint check
```

See [`backend/README.md`](../backend/README.md) for complete Firebase setup, Emulator Suite testing, Cloud Functions deployment, and first-administrator provisioning instructions.
