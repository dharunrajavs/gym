## Summary

<!-- Describe what this PR changes and why. -->

## Scope & Ownership Check

- [ ] This PR touches **only** the owned path boundary (`frontend/`, `backend/fastapi-analytics/`, `firebase/` + `.firebaserc`, or docs/repo hygiene).
- [ ] No direct commits or pushes were made to `main`.
- [ ] Branch was created from an up-to-date `origin/main` (no unrelated `.gitkeep` files deleted).
- [ ] Only explicit paths were staged (no secrets, `.env*`, `node_modules/`, debug logs, `.zip`, or generated `.pdf` files).

## Verification

- [ ] **Frontend changes:** `npx tsc --noEmit`, `npm run build`, and `npm run lint` passed inside `frontend/`.
- [ ] **Backend / AI changes:** Python `compileall` and `unittest` checks passed under `backend/fastapi-analytics/`.
- [ ] **Firebase changes:** JSON configs validated, `firebase/functions` TypeScript check passed, and `firestore.rules` reviewed/tested.
- [ ] **Docs / Hygiene changes:** Markdown links checked (no bare URLs triggering `MD034`).

## Manual QA Notes

<!-- List role checks or follow-up steps reviewers should verify. -->
