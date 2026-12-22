# PulseTrack Pro — Backend (`backend/`)

Firebase backend configuration, Firestore Security Rules & indexes, TypeScript Cloud Functions, Emulator rules tests, and Python FastAPI AI analytics engine (`ai-service/`) for **Fitness Progress & Trainer Follow-Up Intelligence**.

## Quick Links (Frontend, Backend & Database)

| Service | Link | Notes |
| :--- | :--- | :--- |
| **Frontend App (Local)** | http://127.0.0.1:5173/ | Login: http://127.0.0.1:5173/login |
| **Backend AI Service (FastAPI)** | http://127.0.0.1:8000 | Health: http://127.0.0.1:8000/health |
| **Backend AI Swagger Docs** | http://127.0.0.1:8000/docs | `POST /analyze/progress` endpoint docs |
| **Database — Cloud Firestore** | https://console.firebase.google.com/project/pulsetrack-fitness/firestore/databases/-default-/data | Live Firestore database (`pulsetrack-fitness`) |
| **Firebase Authentication** | https://console.firebase.google.com/project/pulsetrack-fitness/authentication/users | Live user accounts (`pulsetrack-fitness`) |
| **Firebase Project Console** | https://console.firebase.google.com/project/pulsetrack-fitness/overview | Project ID: `pulsetrack-fitness` |
| **Local Emulator UI (optional)** | http://127.0.0.1:4000 | Firestore: `:8080`, Auth: `:9099`, Functions: `:5001` |

## Workspace Structure

```text
D:\all project\gym
├── frontend/               # React + TypeScript + Vite + Tailwind CSS v4 frontend
└── backend/                # Firebase backend, security rules & FastAPI AI service
    ├── ai-service/         # Python FastAPI + Pandas + NumPy Stage 3 analytics service
    ├── functions/          # TypeScript Firebase Cloud Functions (Admin SDK, approvals, triggers)
    ├── tests/              # Firestore Security Rules automated tests
    ├── firebase.json       # Firestore rules, indexes, Functions, and Emulator config
    ├── .firebaserc.example # Placeholder Firebase project mapping
    ├── firestore.rules     # Production-oriented role & ownership Security Rules
    ├── firestore.indexes.json # Composite Firestore query indexes
    └── package.json        # Scripts for Functions build, emulators, rules tests, and deploy
```

---

## Mode Selection (`VITE_USE_MOCK_DATA`)

Configured in `../frontend/.env` (copy from `../frontend/.env.example`):

- **Mock Mode (`VITE_USE_MOCK_DATA=true`)**: Uses local sample data (`frontend/src/services/mockStore.ts`) and enables Demo Quick-Login buttons for frontend UI testing.
- **Firebase Mode (`VITE_USE_MOCK_DATA=false`)**: Connects directly to **Firebase Authentication**, **Cloud Firestore**, and **Firebase Cloud Functions**. Demo quick-login is disabled, and errors are surfaced directly without falling back to mock data.

---

## Firebase Setup Instructions

1. **Create a Firebase Project** in the [Firebase Console](https://console.firebase.google.com/).
2. **Enable Services**:
   - **Authentication** → Enable **Email/Password** sign-in provider (do NOT enable open public admin signup).
   - **Cloud Firestore** → Create database in production mode.
   - **Cloud Functions** → Optional: only needed if setting `VITE_USE_CLOUD_FUNCTIONS=true` (requires Blaze plan). With `VITE_USE_CLOUD_FUNCTIONS=false` (default), **Firebase Auth + Cloud Firestore run on the free Spark plan**.
3. **Configure Frontend Environment Variables** (`../frontend/.env`):
   Copy `../frontend/.env.example` to `../frontend/.env` and fill in your Firebase Web App credentials:
   ```env
   VITE_USE_MOCK_DATA=false
   VITE_USE_FIREBASE_EMULATORS=false
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   VITE_FIREBASE_FUNCTIONS_REGION=us-central1
   ```
4. **Configure Firebase CLI Target** (`backend/.firebaserc`):
   Copy `.firebaserc.example` to `.firebaserc` and replace `your-firebase-project-id` with your project ID.
5. **Deploy Security Rules, Indexes & Cloud Functions** (run from `backend/`):
   ```bash
   npm run build
   npm run deploy:firestore
   npm run deploy:functions
   ```

---

## Secure First-Administrator Creation

There is **no public administrator signup** in the UI. Provision the initial administrator using the trusted Admin SDK script (`backend/functions/src/scripts/bootstrapAdmin.ts`):

1. Download a Firebase Service Account JSON key from **Project Settings → Service Accounts** (keep it strictly outside source control).
2. Run once from `D:\all project\gym\backend`:
   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS="C:\secure\path\serviceAccount.json"
   $env:BOOTSTRAP_ADMIN_EMAIL="admin@yourdomain.com"
   $env:BOOTSTRAP_ADMIN_PASSWORD="StrongPassword123!"
   $env:BOOTSTRAP_ADMIN_NAME="Studio Administrator"
   npm --prefix functions run bootstrap-admin
   ```
3. Sign in at `/login` as that administrator. From there, new Trainers, Trainees, Nutrition Professionals, and Admins can be provisioned securely through the `provisionUser` Cloud Function, which sets verified Firebase Auth Custom Claims (`role`) and writes Firestore profile & audit records atomically.

---

## Local Testing & Firebase Emulator Suite

Run from `D:\all project\gym\backend`:

- **Cloud Functions Build:**
  ```bash
  npm run build
  ```
- **Firestore Security Rules Tests (via Firebase Emulator Suite):**
  ```bash
  npm run test:rules
  ```
- **Run Local Emulators (Auth + Firestore + Functions):**
  ```bash
  npm run emulators
  ```
  Set `VITE_USE_MOCK_DATA=false` and `VITE_USE_FIREBASE_EMULATORS=true` in `../frontend/.env` to run the frontend against local emulators.

---

## Stage 3 AI Integration Preparation

`functions/src/aiGateway.ts` and `firestore.rules` reserve the server-side integration boundary and future collections (`aiAnalysisResults`, `aiAlerts`, `reviewSuggestions`, `reviewActions`) for Stage 3's Python/FastAPI analytics engine without implementing AI algorithms or bypassing human-in-the-loop professional approval.
