# `AI_analysis/` Consolidation Handoff Audit

> **Status:** Draft audit only — **no files inside `AI_analysis/` have been moved or deleted yet.** Confirm ownership and integration choices with `@24dr45-png` before removing or relocating any teammate files.
>
> **Source commit on `main`:** `b3ac0b9e6c10a6205cf17ef47bc3723e226f7b04` (`Add files via upload`, 35 files, 4,769 insertions)

---

## 1. Unused Google AI Studio Wrapper Files (9 Files)

These files are unmodified Google AI Studio React/Vite scaffolding and are unrelated to PulseTrack's `frontend/` application or Python analytics backend. Recommended action after `@24dr45-png` confirms: **remove in the consolidation PR**.

| Path | Role / Observation |
| --- | --- |
| `AI_analysis/README.md` | Default Google AI Studio app README referencing `.env.local` and `GEMINI_API_KEY`. |
| `AI_analysis/index.html` | Wrapper HTML shell. |
| `AI_analysis/metadata.json` | AI Studio metadata (`majorCapabilities: ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]`). |
| `AI_analysis/package.json` | Unused Node dependencies (`@google/genai`, `express`, `dotenv`, `vite`, React 19). |
| `AI_analysis/tsconfig.json` | Unused TypeScript config for wrapper. |
| `AI_analysis/vite.config.ts` | AI Studio Vite config (`DISABLE_HMR`, asset copy hook). |
| `AI_analysis/src/App.tsx` | Empty component returning `<div></div>`. |
| `AI_analysis/src/index.css` | Wrapper stylesheet. |
| `AI_analysis/src/main.tsx` | Wrapper React entrypoint. |

---

## 2. Module Mapping: `AI_analysis/ai-analysis/` vs. `backend/fastapi-analytics/`

`backend/fastapi-analytics/` already runs PulseTrack's deterministic analytics service and role assistant (`8/8` passing unit tests in `tests/test_analytics.py`) with pinned `fastapi==0.115.6`, `uvicorn==0.34.0`, `pydantic==2.10.4`, `pandas==2.2.3`, `numpy==2.2.1`, and `scikit-learn==1.6.1`.

| `AI_analysis/ai-analysis/` File | `backend/fastapi-analytics/` Counterpart | Consolidation Recommendation |
| --- | --- | --- |
| `app/gemini_client.py` (301 lines) | *(none — new capability)* | **Integrate** under `backend/fastapi-analytics/app/services/gemini_client.py` (verify `DEFAULT_GEMINI_MODEL` and `GEMINI_INTERACTIONS_ENDPOINT` against target Gemini API version). |
| `app/fallback.py` (188 lines) | *(none — new capability)* | **Integrate** under `backend/fastapi-analytics/app/services/fallback.py` to keep deterministic reporting when `GEMINI_API_KEY` is unset or Gemini fails. |
| `app/config.py` (170 lines) | Inline env reads in `app/main.py` & `app/routers/analytics.py` | **Merge** Gemini runtime settings (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TIMEOUT_SECONDS`) and shared constants into `backend/fastapi-analytics/app/config.py`, keeping `.env` loading and `AI_SERVICE_TOKEN` intact. |
| `app/engine.py` (178 lines) | `app/services/analysis_service.py` (112 lines) | **Reconcile** into one orchestrator so deterministic analytics feed `gemini_client.py` with `fallback.py` safety net without duplicating pipelines. |
| `app/adherence.py` (373 lines) | `app/analytics/adherence.py` | **Diff & merge** any extra alias/period checks; keep a single adherence module. |
| `app/progress.py` (333 lines) | `app/analytics/progress_trends.py` | **Diff & merge** any extra OLS/goal bounds logic; keep a single trends module. |
| `app/flags.py` (370 lines) | `app/analytics/review_flags.py` | **Diff & merge** any additional flag rules/thresholds; keep a single review-flags module. |
| `app/sufficiency.py` (142 lines) | `app/analytics/missing_data.py` | **Diff & merge** data-sufficiency checks into one module. |
| `app/validation.py` (793 lines) | `app/utils/validation.py` | **Diff & merge** input normalization/alias helpers; keep a single validator module. |
| `app/schemas.py` (473 lines) | `app/schemas/analytics.py` | **Unify** request/response Pydantic contracts so PulseTrack's `frontend/src/services/apiService.ts` and `/contracts` match. |
| `app/main.py` (50 lines) | `app/main.py` | **Keep** `backend/fastapi-analytics/app/main.py` as the single entrypoint (expose `/contracts` and Gemini status boolean on `/health` if desired). |
| `requirements.txt` (8 lines) | `requirements.txt` (6 lines) | **Add** `httpx==0.28.1` (and optional `pytest==8.3.4` for tests); all other 6 pins already match identically. |
| `examples/sample_minimal_request.json`, `examples/sample_request.json` | *(none)* | **Move** synthetic fixtures to `backend/fastapi-analytics/examples/` if useful for contract testing. |
| `pytest.ini`, `tests/*.py` (9 files) | `tests/test_analytics.py` | **Port** applicable unit tests (especially Gemini client & fallback mock-transport tests) into `backend/fastapi-analytics/tests/`. |
| `README.md` | `backend/fastapi-analytics/` / root `README.md` | **Consolidate** endpoint docs and env variables into repository docs (avoid bare URLs to satisfy `MD034`). |

---

## 3. CORS & Environment Alignment

- **Gap in `AI_analysis/ai-analysis/app/main.py`:** No `CORSMiddleware` is configured, so direct browser requests from PulseTrack's Vite dev server (`http://localhost:5174` / `http://127.0.0.1:5174`) would be blocked.
- **Target behavior (already present on PR A branch `fix/pulsetrack-sync-and-env`):** `backend/fastapi-analytics/app/main.py` loads optional local `.env` values and configures `CORSMiddleware` using `CORS_ORIGINS` (falling back to `AI_ALLOWED_ORIGINS`), defaulting to `http://localhost:5174`, `http://127.0.0.1:5174`, `http://localhost:5173`, and `http://127.0.0.1:5173`.
- **Optional secrets handling:** Keep `GEMINI_API_KEY` solely in gitignored `.env` files (placeholder already listed in `backend/fastapi-analytics/.env.example`); `/health` exposes only the boolean `gemini_api_key_configured`.

---

## 4. Handoff Checklist for `@24dr45-png`

- [ ] Confirm the 9 Google AI Studio wrapper files in `AI_analysis/` can be deleted.
- [ ] Confirm whether `AI_analysis/ai-analysis/` should be merged into `backend/fastapi-analytics/` (recommended) or kept as a separate service with `CORSMiddleware` for `http://localhost:5174`.
- [ ] Verify the intended `DEFAULT_GEMINI_MODEL` (`gemini-4-hydrogen`) and `GEMINI_INTERACTIONS_ENDPOINT` (`https://generativelanguage.googleapis.com/v1beta/interactions`).
- [ ] Confirm `backend/fastapi-analytics/tests/` passes (including ported Gemini/fallback mock tests) before opening the follow-up deletion/consolidation PR.
- [ ] Submit future changes via feature branches and pull requests (no direct uploads to `main`).
