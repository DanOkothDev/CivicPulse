# CivicPulse — Authoritative AI Handover Document

> **Snapshot date:** 2026-12-19
> **Repository root:** `/` (tracked branch `main` at `ebd7680` when written; see [Section 8](#8-current-working-tree-context))
> **Audience:** Future AI coding assistants and maintainers onboarding to CivicPulse without prior conversation history.

---

## 1. Purpose and Authority

This document is the **primary onboarding reference** for AI coding assistants working on CivicPulse. It consolidates verified repository facts, database and workspace safety rules, the agreed CivicPulse Camera product contract, known defects/gaps, and pointers to existing documentation.

### Information precedence (highest to lowest)

Distinguish **intended behavior** (what CivicPulse must do) from **actual implementation** (what the code currently does). When sources disagree, resolve conflicts using this strict order:

1. **Explicit user-approved requirements and safety instructions** determine intended product behavior and constraints.
2. **Actual current source code and runtime behavior** (`backend/app/`, `frontend/src/`, `mobile/civicpulse-camera/`, `ml/`) determine what is currently implemented.
3. **Database migration definitions and SQLAlchemy schema** (`backend/migrations/versions/`, `backend/app/models.py`) determine the defined database structure.
4. **Tests and verified test results** (`backend/tests/`, `frontend/src/**/*.test.*`, `ml/tests/`) provide evidence of expected behavior and correctness. Cached artifacts (such as `.pytest_cache`) are hints, not verification.
5. **Existing documentation**, interpreted according to freshness, accuracy, and tracking status (see [Section 11](#11-existing-documentation-reference-index)).

Existing implementation must **not** override an agreed product requirement. If current code deviates from an approved requirement, treat that deviation as a gap or defect to report — not as permission to weaken the requirement.

### Evidence labeling rule

- **Verified fact:** Directly observed in repository files or read-only Git output during preparation of this handover.
- **Agreed product requirement:** Stakeholder-approved target behavior — **not** necessarily implemented yet.
- **Proposed solution / implementation note:** Design direction discussed for future work — **never** treat a proposed implementation as an existing feature.
- **Not verified / cannot establish:** Information requiring runtime, database, cloud, or user confirmation.

---

## 2. Mandatory AI Working Rules

Every AI assistant operating in this repository **must** follow these rules:

1. **Inspect before modifying.** Read target files, related tests, and `git status` before proposing or applying edits.
2. **Preserve all existing user changes.** Never discard or overwrite uncommitted or untracked files belonging to the user.
3. **Never reset, clean, stash, checkout, or overwrite uncommitted work** without explicit user permission.
4. **Never stage, commit, push, open PRs, or deploy** without explicit user authorization.
5. **Never execute destructive database operations** (dropping tables/databases, truncating data, bulk deletes, running migrations against shared/non-test DBs) without explicit authorization.
6. **Never run `pytest` against development or production databases.** Pytest's `app` fixture destructively drops and recreates tables on every test function (see [Section 7](#7-database-and-testing-safety)).
7. **Never expose `.env` contents, secrets, credentials, API keys, tokens, or connection strings** in output, logs, commits, or documentation.
8. **Do not introduce parallel authentication, reporting, storage, or AI systems.** Extend existing abstractions (`backend/app/auth_utils.py`, `backend/app/storage.py`, `backend/app/api/reports.py`, `backend/app/jobqueue.py`, `backend/app/jobs.py`).
9. **Do not make unrelated refactors.** Keep changes strictly scoped to the assigned task.
10. **Explain the purpose and impact of changes before implementation** when tasks touch schemas, migrations, security boundaries, auth, storage, or existing API contracts.
11. **Run only the tests explicitly authorized by the user.** Do not run full suites, migrations, or build/install commands unprompted during read-only or scoped tasks.
12. **Do not silently resolve open design decisions.** Flag ambiguities and ask for confirmation before coding (see [Section 12](#12-open-decisions-and-implementation-gates)).

---

## 3. Project Identity and Technology Stack

- **Product:** CivicPulse — civic engagement and public infrastructure reporting platform (county- and department-aware).
- **Development team:** NexaLabs (also reflected in the mobile Android package identifier `ke.nexalabs.civicpulsecamera` in `mobile/civicpulse-camera/app.json`).

### Technology stack (verified from repo manifests)

| Layer | Technologies | Manifest / Config |
|---|---|---|
| **Backend API** | Python (documented as 3.12/3.13), Flask 3.0.3, SQLAlchemy 2.0.54 (pinned for GeoAlchemy2 compatibility), Flask-Migrate/Alembic 4.0.7, Flask-JWT-Extended 4.6.0, Flask-Cors 4.0.1, GeoAlchemy2 0.15.2, psycopg2-binary 2.9.11, python-dotenv 1.0.1, Gunicorn, optional Azure Blob Storage (`azure-storage-blob`, `azure-identity`), pytest 8.3.2 | `backend/requirements.txt`, `backend/app/__init__.py`, `backend/wsgi.py` |
| **Database & Queue** | PostgreSQL 16 + PostGIS 3.4 (`postgis/postgis:16-3.4`), Redis 7 (`redis:7-alpine`), RQ 1.16.2 | `backend/docker-compose.yml`, `backend/app/jobqueue.py` |
| **Web Frontend** | React 18.3, Vite 5.4, Tailwind CSS v4, React Router v6, Leaflet / react-leaflet, Lucide Icons, Vitest + React Testing Library + jsdom | `frontend/package.json`, `frontend/vite.config.js` |
| **Mobile App** | Standalone Expo ~58.1.4, React Native 0.88.2, React 19.3, TypeScript ~6.0, `expo-camera`, `expo-location`, `expo-sqlite`, `expo-file-system`, `expo-crypto` | `mobile/civicpulse-camera/package.json`, `mobile/civicpulse-camera/app.json` |
| **ML** | Optional TensorFlow CPU 2.21, NumPy, Pillow; checked-in 4-class Keras classifier (`civicpulse_classifier.keras`, `class_names.txt`) + Python duplicate detector + reviewed-feedback training workflow | `backend/requirements-ml.txt`, `ml/classifier/`, `ml/duplicates/detector.py` |
| **Load Testing** | Local-only k6 read-only scripts (untracked) | `load-tests/README.md`, `load-tests/*.js`, `load-tests/summarize-results.py` |

### Relevant repository directories

| Path | Purpose |
|---|---|
| `backend/` | Flask API, SQLAlchemy models, Alembic migrations, RQ jobs, CLI, Dockerfile(s), pytest suite |
| `frontend/` | React SPA portal for residents, verifiers, authorities, and county/national admins |
| `mobile/civicpulse-camera/` | Standalone offline-first Expo camera capture app (isolated dependencies) |
| `ml/` | Image classifier, saved model artifacts, duplicate detector, datasets (do not scan bulk images unnecessarily), seed data, ML tests |
| `load-tests/` | Untracked local k6 smoke/load/stress scripts with non-local URL guard |
| `CivicPulse Docs/` | **Gitignored** local-only documentation bundle, exports, Mermaid diagrams, and deployment YAML snapshots |
| `CivicPulse-Deployment/` | **Gitignored** local-only deployment notes and environment files (do not read `.env` files) |
| `.codex/` | Exists at repo root; empty at snapshot time |
| `.vscode/` | Contains `settings.json` with Python env manager setting only |

---

## 4. Architecture and Core Workflows

### Application architecture (verified)

- **Backend app factory:** `backend/wsgi.py` invokes `create_app()` in `backend/app/__init__.py`, which loads `Config` (`backend/app/config.py`), validates configuration via `validate_config()`, ensures local `UPLOAD_FOLDER` is writable when `STORAGE_BACKEND == 'local'`, initializes `db`, `migrate`, `jwt`, `cors`, registers error handlers, blueprints (`backend/app/api/__init__.py`), and CLI commands (`backend/app/cli.py`).
- **API blueprints:** Registered under `/api/v1` in `backend/app/api/__init__.py`: `health`, `reference`, `counties`, `auth`, `reports`, `captures` *(untracked)*, `community`, `department_community`, `classification_feedback`, `civicai`, `workflow`, `users`, `duplicates`, `notifications`, `analytics`, `quarterly_analytics`, `prioritization`, `hotspots`. `media_bp` (`backend/app/api/media.py`) serves `/uploads/<path:filename>` **outside** `/api/v1`.
- **Database extension filter:** `backend/app/extensions.py` configures Flask-Migrate to ignore PostGIS's `spatial_ref_sys` table.
- **Background processing:** `backend/app/jobqueue.py` supports `QUEUE_MODE=redis` (enqueues onto RQ with 3 retries) and `QUEUE_MODE=inline` (executes immediately in-request). Staff onboarding email (`enqueue_background()`) **always** requires Redis/RQ regardless of `QUEUE_MODE`.
- **Container topologies present in repo:**
  - `backend/docker-compose.yml` runs `db`, `redis`, and `worker` (mounting `../ml` read-only); it does **not** define the Flask API service.
  - `backend/start-production.sh` runs Gunicorn (`--workers 1 --timeout 300 wsgi:app`) and `rq worker default --worker-class rq.SimpleWorker --with-scheduler` together in a single container loop.
  - `backend/Dockerfile.api` and `backend/Dockerfile` also exist for split API/worker containers (as described in `backend/README.md`).
- **Frontend SPA:** `frontend/src/main.jsx` renders `frontend/src/App.jsx` with `BrowserRouter`, `ToastProvider`, `AuthProvider`, and role/county guards (`RequireAuthentication`, `RoleRoute`, `CountyAdminRoute`, `CountyReportAccess`). Requests flow through `frontend/src/services/api.js` using `VITE_API_BASE_URL` (default `/api/v1`) and `Authorization: Bearer <token>` from `localStorage`. In dev, `frontend/vite.config.js` proxies `/api` and `/uploads` to `http://localhost:5000`.
- **Mobile app:** `mobile/civicpulse-camera/App.tsx` switches between `home`, `camera`, and `gallery` screens using isolated local SQLite (`civicpulse-captures.db`) and filesystem storage (`Paths.document/captures/`). No network/API/auth layer exists yet.

### Normal report submission lifecycle (verified)

1. **Submission (`POST /api/v1/reports`, `backend/app/api/reports.py`):**
   - Protected by `@login_required` (`backend/app/auth_utils.py`).
   - Validates `category_id`, `lat`/`lon`, optional `description` (≤500), `address` (≤255), `landmark` (≤120), and required JPEG/PNG `photo` verified by magic bytes (`photo_extension()` in `backend/app/storage.py`).
   - Optional `Idempotency-Key` UUID header deduplicates against `(created_by, civicai_request_id)` (returns `200` with existing report).
   - Resolves containing `Area` polygon (smallest area wins), resolves `County` via `County.resolve_for_point(lat, lon)` (rejects with `422 unresolved_location` if outside county boundaries — never falls back to the resident's county), and resolves `Department` via `DEPARTMENT_CATEGORY_MAP` (`backend/app/constants.py`).
   - Saves photo via `save_photo()` to `reports/<uuid>.<ext>` (local or Azure Blob).
   - Atomically creates `Report` (PostGIS `Geography('POINT', srid=4326)`, status `'reported'`) and initial `StatusEvent(status='reported')`. On DB failure, rolls back and calls `delete_photo()`.
2. **AI processing (`process_new_report`, `backend/app/jobs.py`):**
   - Enqueued via `enqueue(process_new_report, report.id)` after commit; if Redis enqueue fails, falls back to inline execution so report creation is never blocked.
   - Runs `AI_CLASSIFIER` hook (if configured) to populate `ai_category_id`, `ai_confidence`, and `ai_class_name`.
   - Runs `AI_DUPLICATES` hook (if configured) against nearby open reports (`DUPLICATE_CANDIDATE_RADIUS_M`, `DUPLICATE_WINDOW_DAYS`) and saves `DuplicateSuggestion` rows.
   - Refreshes hotspots via `recompute_hotspots()` throttled by `HOTSPOT_REFRESH_MINUTES`.
3. **Optional classification feedback & training eligibility (`backend/app/api/classification_feedback.py`):**
   - Report creator can submit `POST /api/v1/reports/<id>/classification-feedback`, creating a `ClassificationFeedback` row (`review_status='pending'`, `training_eligible=False`).
   - Only a `verifier` or `admin` (county-scoped) approving via `PATCH /api/v1/classification-feedback/<id>` sets `training_eligible=True`.
4. **Verification & authority workflow (`backend/app/api/workflow.py`, `backend/app/status_flow.py`, `backend/app/constants.py`):**
   - Allowed transitions: `reported` → `verified` | `rejected` (`verifier`, `admin`); `verified` → `assigned` (only via `POST /reports/<id>/assign`, enforcing county/department match); `assigned` → `in_progress` → `resolved` (assigned `authority` or `admin`). `rejected` and `resolved` are terminal.
   - Transitions lock the `Report` row (`with_for_update=True`), block merged duplicates (`409 is_duplicate`), require a `note` on rejection, record a `StatusEvent`, and trigger notifications (`backend/app/notifications.py`).
   - Reassignment (`reassign()`) is permitted only while status is `'assigned'`.

### Access isolation, auth, storage, and account deletion (verified)

- **Authentication & guards (`backend/app/auth_utils.py`):** `_load_user()` fetches the user from the DB on every request (role changes apply immediately) and blocks missing/inactive users (`401`), unverified residents (`403 email_not_verified`), mismatched `token_version` (`401`), pending staff onboarding (`403 account_setup_pending`), and unrotated temporary passwords (`403 password_change_required`).
- **Scope rules (`user_can_access_report()`):** Residents access only reports with `created_by == user.id`; verifiers access their `county_id`; authorities access their `county_id` + `department_id`; county admins access their `county_id`; national admins (`role='admin'`, `county_id IS NULL`) cannot access individual reports (`403` on `/api/v1/reports`).
- **Storage abstraction (`backend/app/storage.py`):** Single local/Azure Blob abstraction supporting `photo_extension()`, `save_photo()`, `delete_photo()`, `read_photo()`, and `download_photo()`. Currently enforces a strict `reports/<filename>` path shape via `_validate_photo_path()`.
- **Resident account deletion (`backend/app/api/users.py`):** `_pseudonymize_resident()` deactivates and pseudonymizes the existing `User` row instead of hard-deleting it, preserving historical attribution and `ondelete='RESTRICT'` foreign keys on `CapturePhoto` and `ReportDraft`.

---

## 5. CivicPulse Camera — Agreed Product Contract

> **Important:** The items below are **agreed product requirements**. Do **not** assume they are already implemented; check [Section 6](#6-current-implementation-status) for actual code status.

1. **Offline capture without auth:** Capturing photos and GPS metadata on the mobile app must work offline without requiring authentication.
2. **Account linking before sync:** Users must authenticate and link CivicPulse Camera to an active, verified CivicPulse resident account before synchronization occurs.
3. **Automatic upload on reconnect:** Captures upload automatically when internet connectivity returns.
4. **Never auto-publish:** Uploading a capture must **never** automatically publish a public report.
5. **Private dashboard drafts:** Successfully uploaded captures become private drafts visible only on the owning resident's dashboard.
6. **48-hour review window:** Residents have **48 hours from successful draft creation** to review and explicitly submit a draft.
7. **Expired drafts disappear from dashboard:** Once expired, drafts no longer appear on the resident dashboard.
8. **Strict photo & record retention:** Expiration must **never** delete `CapturePhoto` records or uploaded photos.
9. **AI vs. training eligibility separation:** AI inference/processing and training eligibility are strictly separate concepts.
10. **Human review for training:** Only explicit human review/approval may mark a capture/example as training-eligible.
11. **Reuse existing report workflow:** Explicit draft submission must reuse the already-stored photo and the existing report-creation workflow (not re-upload a second copy or build a parallel reporting pipeline).
12. **Safe local deletion only after confirmation:** Local photos on the mobile device may be deleted **only** after the backend confirms successful report creation.
13. **No user deletion/discard controls:** Do **not** introduce photo deletion, photo management, or draft-discard controls in UI or API.

---

## 6. Current Implementation Status

| Area | Status | Evidence (relative paths) |
|---|---|---|
| **Web frontend** | **Implemented** (no capture/draft UI) | `frontend/src/App.jsx`, `frontend/src/services/api.js`, `frontend/src/pages/**`. No references to `/api/v1/captures`, `CapturePhoto`, or backend `ReportDraft` (note: `CivicAIAssistant.jsx` has an unrelated local React state variable named `reportDraft`). |
| **Backend API** | **Implemented** (core platform); **Partially implemented** (captures) | Blueprints in `backend/app/api/__init__.py`. New untracked `backend/app/api/captures.py` provides `POST /captures`, `GET /captures`, `GET /captures/<capture_uuid>`. **No** draft endpoints or authenticated capture-photo preview endpoint exist. |
| **Database models & migrations** | **Implemented** (core); **Partially implemented / uncommitted** (captures & drafts) | 39 SQLAlchemy models in `backend/app/models.py`, including uncommitted `CapturePhoto`, `ReportDraft`, and `Report` unique constraint `uq_reports_id_creator`. Untracked migration `backend/migrations/versions/f6a2c9d18430_mobile_capture_drafts.py` (see ancestry caveat in Section 9). |
| **Authentication** | **Implemented** (backend + web); **Not implemented** (mobile) | `backend/app/api/auth.py`, `backend/app/auth_utils.py`, `backend/app/api/users.py`. Email verification, password recovery, staff onboarding, revocation, and resident pseudonymization exist. Mobile has no login, token storage, or API client. |
| **Reporting** | **Implemented** (standard flow); **Not implemented** (from stored capture/draft) | `backend/app/api/reports.py`, `backend/app/api/workflow.py`, `backend/app/status_flow.py`. `POST /reports` still requires multipart `photo` upload and always calls `save_photo()`. |
| **AI / ML** | **Implemented** (report hooks + feedback); **Not implemented** (captures) | `backend/app/jobs.py`, `backend/app/api/classification_feedback.py`, `ml/classifier/`, `ml/duplicates/detector.py`. Checked-in 4-class model exists (`garbage`, `pothole`, `streetlight`, `water_leak`). No capture AI job runs, and `CapturePhoto` has no `training_eligible` / human-review fields. |
| **Mobile Camera** | **Implemented** (offline capture & local gallery only) | `mobile/civicpulse-camera/App.tsx`, `src/features/home/HomeScreen.tsx`, `src/features/camera/CameraScreen.tsx`, `src/features/captures/captureStorage.ts`, `src/features/captures/MyCapturesScreen.tsx`. Captures offline with UUID, ISO timestamp, optional GPS, SQLite persistence, and local gallery. No delete/discard controls. |
| **Capture synchronization** | **Not implemented** | `mobile/civicpulse-camera/src/services/` contains only `.gitkeep`. No connectivity listener, upload queue, retry/backoff, auth binding, or local deletion after backend confirmation. |
| **Draft lifecycle** | **Not implemented** (schema only) | `ReportDraft` table/model exist (`backend/app/models.py`), but no code creates drafts, serves them to residents, enforces 48-hour expiry, sweeps expired rows, or submits drafts into `Report`s. |

---

## 7. Database and Testing Safety

> **CRITICAL:** The pytest `app` fixture in `backend/tests/conftest.py` calls `db.drop_all()` and `db.create_all()` on every single test function. Running pytest against a development or production database **will destroy all data in that database**.

### Configuration comparison (no secrets or connection strings)

| Aspect | Development Database | Dedicated Pytest Database |
|---|---|---|
| **Environment variables** | `DATABASE_URL` (loaded via `backend/app/config.py`) | `CIVICPULSE_TEST_DATABASE_URL` and `CIVICPULSE_TEST_DATABASE` (loaded in `backend/tests/conftest.py`) |
| **Observed local database names** | Default fallback in `Config` is `civicpulse` on `localhost:5432`. `backend/tests/test_test_database_safety.py` asserts `base_url.database == 'civicpulse'`. | `backend/tests/test_test_database_safety.py` asserts `effective_url.database == 'civicpulse_camera_test'`. |
| **Observed local DB role/user** | `backend/docker-compose.yml` defaults the local Compose container user to `civicpulse`. Actual `backend/.env` credentials were **not** inspected. | Actual role/username inside `backend/.env` was **not** inspected to avoid exposing credentials. |
| **Presence in `backend/.env`** | Variable name `DATABASE_URL` exists (value not read). | Variable names `CIVICPULSE_TEST_DATABASE` and `CIVICPULSE_TEST_DATABASE_URL` exist (values not read). |
| **Process scope** | Used by Flask app, `wsgi.py`, CLI, and worker. | `configure_pytest_database_environment()` overrides `os.environ['DATABASE_URL']` **only** inside the pytest process before `app.config.Config` is imported. |
| **Schema lifecycle** | Managed via Alembic (`flask --app wsgi db upgrade`) or `flask init-db`. | Destroyed and recreated on every test via `db.drop_all()` / `db.create_all()`. |

### How `backend/tests/conftest.py` protects databases

1. `backend/pytest.ini` configures `pythonpath = .`, `testpaths = tests`, and `addopts = --basetemp=.pytest_tmp`.
2. At module import time, `configure_pytest_database_environment()` reads `CIVICPULSE_TEST_DATABASE_URL` and `CIVICPULSE_TEST_DATABASE` from `os.environ` or `backend/.env` (via `dotenv_values`), overriding `DATABASE_URL` only in the pytest process.
3. `resolve_test_database_uri()` enforces that the target database:
   - uses the `postgresql` backend with a non-empty host and database name;
   - is **not** blank, **not** equal to `base_url.database`, **not** `'civicpulse'`, and **not** matching any database name or `(host, port)` in `PRODUCTION_DATABASE_URL` / `CIVICPULSE_PRODUCTION_DATABASE_URL`;
   - has **no** underscore/hyphen tokens in `{'prod', 'production', 'dev', 'development'}`;
   - contains **at least one** token in `{'test', 'testing', 'pytest', 'tmp'}`.
4. `backend/tests/test_test_database_safety.py` tests these guards and verifies via subprocess that normal non-pytest `Config` continues to read `DATABASE_URL`.

---

## 8. Current Working-Tree Context

> **Historical snapshot warning:** This section records the repository state observed on **2026-12-19**. It is **not** a guarantee of the current state. Future assistants **must** run `git status` before making any changes.

- **Branch & HEAD:** `main` tracking `origin/main`, at `ebd7680` (`Merge pull request #37 from DanOkothDev/mobile`).
  - Preceding PR #36 (`c22a108`): `feature/resident-auth-stabilization` (resident email verification and account deletion).
- **Staged files:** None.
- **Modified / deleted tracked files (unstaged):**
  - `M .dockerignore` (adds pytest cache/tmp ignores).
  - `D CivicPulse_API_Endpoint_Guide.pdf` (deleted at root; untracked copy exists at `backend/CivicPulse_API_Endpoint_Guide.pdf`).
  - `D CivicPulse_Project_Overview.pdf` (deleted at root; local gitignored copy exists in `CivicPulse Docs/`).
  - `M backend/app/api/__init__.py` (imports and registers `captures_bp`).
  - `M backend/app/models.py` (adds `uq_reports_id_creator` on `Report`, plus `CapturePhoto` and `ReportDraft`).
  - `M backend/start-production.sh` (flagged `M` with LF→CRLF warning; `git diff --ignore-cr-at-eol` showed no content diff).
  - `M backend/tests/conftest.py` (adds test DB auto-loader, `resolve_test_database_uri()`, and `CapturePhoto` teardown cleanup).
- **Untracked files:**
  - `backend/CivicPulse_API_Endpoint_Guide.pdf`
  - `backend/app/api/captures.py`
  - `backend/app/capture_service.py`
  - `backend/migrations/versions/f6a2c9d18430_mobile_capture_drafts.py`
  - `backend/tests/test_captures.py`
  - `backend/tests/test_test_database_safety.py`
  - `load-tests/` (`.gitignore`, `README.md`, `common.js`, `load-test.js`, `smoke-test.js`, `stress-test.js`, `summarize-results.py`)
- **Permission-denied directories reported by Git:**
  - `backend/_auth_pytest_tmp/`
  - `backend/_pytest_tmp_verification/`
  - `backend/_pytest_tmp_verification_final/`
  - `backend/_pytest_tmp_verification_rerun/`
  - `backend/_pytest_tmp_verification_spoof/`
  - Contents could not be read; do not attempt to force-delete them without user permission.

---

## 9. Verified Risks and Technical Gaps

None of the items below were fixed during handover creation. Labels reflect audit findings accurately.

| Item | Classification | Details & Evidence |
|---|---|---|
| **Private capture photo access vs. public media serving** | **Blocking privacy/security defect** | `backend/app/capture_service.py` calls `save_photo()`, storing captures under `reports/<uuid>.<ext>`. `backend/app/api/media.py` serves `GET /uploads/<path:filename>` with **no authentication or ownership check**. Hiding `photo_path` in `serialize_capture()` responses does **not** make a publicly accessible file private, and no owner-only preview endpoint exists. |
| **Partial coordinate DB constraint** | **Verified defect (code vs. comment)** | `backend/app/capture_service.py` states the DB constraint provides final integrity for paired coordinates, but `ck_capture_coordinates` in `backend/app/models.py` and `backend/migrations/versions/f6a2c9d18430_mobile_capture_drafts.py` only checks individual ranges and omits `(latitude IS NULL) = (longitude IS NULL)`. |
| **Migration ancestry concern (`f6a2c9d18430`)** | **Verified defect / requires verification** | `backend/migrations/versions/f6a2c9d18430_mobile_capture_drafts.py` declares `down_revision = ('e1b4a930c721', 'f49e21a8c630')`, even though `f49e21a8c630` is already an ancestor of `e1b4a930c721` (8 steps earlier in the linear chain). Behavior under `flask db upgrade`/`downgrade`/`heads` has not been verified in this handover. |
| **`ReportDraft` test teardown gap** | **Verified defect** | `backend/tests/conftest.py` deletes `CapturePhoto`, `Report`, `CommunityInvitation`, `QuarterlyAnalyticsBatch`, and `User`, but does **not** delete `ReportDraft`. Because `ReportDraft` uses `ondelete='RESTRICT'` FKs to those tables, future tests creating `ReportDraft` rows will hit FK errors on teardown. |
| **Test DB config brittleness** | **Verified defect** | `backend/tests/test_test_database_safety.py` reads `backend/.env` directly and hardcodes `base_url.database == 'civicpulse'` and `effective_url.database == 'civicpulse_camera_test'`, making the test fragile across environments/CI. |
| **OpenAPI documentation drift** | **Verified defect** | `backend/openapi.yaml` contains no documentation for `/api/v1/captures` endpoints. |
| **Cached pytest failures** | **Requires verification** | `backend/.pytest_cache/v/cache/lastfailed` (timestamp `2026-12-19 13:08:36`) lists **6 failing nodeids** out of 337 entries in `nodeids`: 3 in `tests/test_onboarding.py`, 1 in `tests/test_counties.py` (`test_public_registration_is_disabled_even_with_county_selection`), 1 in `tests/test_basic.py` (`test_health_and_categories`), and 1 in `tests/test_email_verification.py` (`test_verification_email_job_skips_token_belonging_to_another_resident`). None of `test_captures.py` or `test_test_database_safety.py` appear in `lastfailed`. Actual current pass/fail status is **not verified** (tests were not run). |
| **Account binding and switching on mobile** | **Missing implementation / potential risk** | Offline captures created before login have no owner field in SQLite (`mobile/civicpulse-camera/src/features/captures/captureStorage.ts`). Switching accounts on a shared device risks uploading Resident A's captures to Resident B's account unless captures bind to an authenticated `resident_id` and guard in-flight retries on logout. |
| **Capture upload idempotency and retries** | **Partially implemented / potential risk** | Backend `POST /api/v1/captures` deduplicates by `(resident_id, capture_uuid)` (`201` then `200`). Mobile has no upload queue, retry/backoff, `4xx` vs. transient error handling, or persisted upload state transitions beyond `'pending'`. |
| **Draft submission idempotency** | **Missing implementation** | Schema has `uq_report_draft_capture` and `uq_report_draft_report`, but no draft submission service/endpoint exists yet to lock rows (`with_for_update=True`) and return the created `report_id` idempotently on double-submit. |
| **48-hour server-side expiration** | **Missing implementation** | `ReportDraft.expires_at` exists in schema, but nothing computes `created_at + 48h`, filters expired drafts out of dashboard queries, rejects late submissions, or runs a periodic sweep job (even though `start-production.sh` runs RQ `--with-scheduler`). |
| **Capture AI processing** | **Missing implementation** | `CapturePhoto` processing/AI columns exist (`processing_status`, `processing_attempts`, `processing_error`, `processed_at`, `ai_*`), but no job is enqueued and `serialize_capture()` does not return them. |
| **Training eligibility for captures** | **Missing implementation** | `ClassificationFeedback` handles human review and `training_eligible` only for published `Report`s (`report_id` is NOT NULL). `CapturePhoto` has no `training_eligible` or human-review fields/workflow for unsubmitted or expired captures. |
| **Stored-photo reuse during report creation** | **Missing implementation** | `POST /api/v1/reports` requires a fresh multipart `photo` upload and always calls `save_photo()`. Core report creation logic needs extraction into a shared service accepting an existing `photo_path`. |
| **GPS capture timing & optional location** | **Potential risk / product gap** | `CameraScreen.tsx` reads GPS into `locationSnapshotRef` on mount/foreground rather than refreshing at shutter time. Also, captures allow `latitude=None, longitude=None`, whereas `POST /api/v1/reports` rejects missing coordinates or points outside Kenyan county boundaries (`422 unresolved_location`). |
| **Capture API test coverage** | **Verified gap** | `backend/tests/test_captures.py` lacks tests for `GET /api/v1/captures` list endpoint, `ReportDraft` model/constraints, partial coordinates (`latitude` without `longitude`), PNG uploads, non-resident roles, timezone-naive `captured_at`, and concurrent `IntegrityError` race handling. |
| **Pytest bypasses Alembic** | **Potential risk** | `backend/tests/conftest.py` uses `db.drop_all()`/`db.create_all()`, so migration upgrade/downgrade behavior is not automatically tested by pytest. |
| **Mobile UI mismatch / UX gaps** | **Potential risk** | `HomeScreen.tsx` shows *"Sync When Online"* and pending counts before sync exists, and there is no direct button to `MyCapturesScreen` from `HomeScreen` (users must open the camera screen first). |

> **Blocking implementation gate:** No capture synchronization, production capture upload, or resident-facing capture preview implementation may proceed until unsubmitted capture photos are protected from unauthenticated public access and strict resident ownership is enforced.

---

## 10. Migration and Deployment Discipline

### Migrations

- **Single head file currently in workspace:** `f6a2c9d18430` (`backend/migrations/versions/f6a2c9d18430_mobile_capture_drafts.py`, untracked).
- **Preceding tracked head:** `e1b4a930c721` (`resident_email_verification.py`).
- **Linear chain before `f6a2c9d18430` (15 revisions):** `ec5b0d8dc4af` → `a3cb9e48ad24` → `71d2c49b8e63` → `6d9cc4efb121` → `a347d1c9f052` → `c72b930f7a2d` → `d91c3a7e2f40` → `f49e21a8c630` → `a03f7c91b2de` → `b8e714a9d063` → `c14f8b2e90a1` → `e82f41a7c309` → `f4a21c7d9b60` → `d02b8a71c4ef` → `e1b4a930c721`.
- **Mandatory check:** Always inspect migration ancestry (`flask --app wsgi db heads` / `history` and the `down_revision` field in `versions/*.py`) **before** applying any migration — especially the unresolved redundant merge tuple `('e1b4a930c721', 'f49e21a8c630')` in `f6a2c9d18430`.
- **Migration safety for `f6a2c9d18430`:**
  - The redundant `down_revision` tuple must be investigated through **read-only migration graph inspection**.
  - Do **not** apply, upgrade, downgrade, stamp, or otherwise execute the migration merely to test its behavior.
  - Migration execution requires **separate explicit user authorization** after the migration graph and target database have been verified.
- **Not verified:** Which Alembic revision is currently applied to any local development or test database.

### Deployment status

- **User-provided operational context (not verifiable from repository files alone):** Azure resources were previously used for CivicPulse, **but were spun down due to cost constraints**.
- **Rule:** Do **not** assume any cloud service, API, worker, Redis instance, database, or Blob Storage endpoint is currently live.
- **No deployment, infrastructure, or cloud-resource changes** may be made without explicit user approval.

---

## 11. Existing Documentation Reference Index

Read these for domain details rather than duplicating them here — but respect the freshness caveats below.

### Tracked documentation

| Path | What to use it for | Freshness / Caution |
|---|---|---|
| `backend/README.md` | Local setup, CLI commands, SMTP onboarding, geoBoundaries ADM1 SHA-256 provenance, `SQLAlchemy==2.0.54` pin, classification feedback export | **Partially outdated:** says "12 tables" (actually 39 models), omits newer API modules/CLI commands, describes manual `CIVICPULSE_TEST_DATABASE` setup rather than `conftest.py`'s `CIVICPULSE_TEST_DATABASE_URL` auto-loader, omits captures/drafts. |
| `backend/openapi.yaml` | REST API contract reference | **Partially outdated:** missing `/api/v1/captures`. |
| `ml/classifier/README.md` | 4-class model details, feedback CSV export, candidate training & evaluation commands | **Current / reliable** for classifier & feedback workflow. |
| `mobile/civicpulse-camera/README.md` | Expo run and `npm run typecheck` commands | **Minimal / incomplete:** omits implemented offline storage, GPS, gallery, and agreed sync contract. |
| `CivicPulse_Drawings_and_References.md` | High-level Mermaid diagrams (context, submission flow, simplified ER, county auth) and academic/patent references | **Simplified overview:** excludes mobile Camera, communities, and county boundary dataset import details. |
| `frontend/README.md` | Frontend dev server and proxy setup | **Partially outdated:** claims "12 Dedicated Application Screens" (25+ routes exist) and "gov passkey SSO" (not implemented). |
| `backend/TEAM_REVIEW.md` | Historical backend review (`2026-10-17`) | **Outdated snapshot:** claims trained model artifacts are not shipped (they are now checked into `ml/classifier/saved_model/`). |
| `frontend/TEAM_REVIEW.md` | Historical frontend review (`2026-10-17`) | **Outdated snapshot:** several listed issues (`/forgot-password`, `address`/`landmark`) are now implemented. |
| `ml/TEAM_REVIEW.md` | Historical ML review (`2026-10-17`) | **Outdated snapshot:** claims `civicpulse_classifier.keras` and `class_names.txt` are missing (both are now checked into Git). |

### Untracked documentation (present in working tree, not yet committed)

| Path | What to use it for |
|---|---|
| `load-tests/README.md` | Local-only k6 smoke/load/stress scripts, URL safety guard, and result summarizer. |
| `backend/CivicPulse_API_Endpoint_Guide.pdf` | Secondary PDF (moved from root; treat as secondary to source code and `openapi.yaml`). |

### Gitignored local-only documentation (absent from a fresh clone — do not treat as authoritative)

| Path | Notes |
|---|---|
| `CivicPulse Docs/docs/project-documentation/CivicPulse_Project_Documentation.md` | Extensive 14-chapter spec (`7 Dec 2026`) with PDF/DOCX exports and 15 Mermaid diagrams. Predates mobile Camera (`main` PR #37) and capture/draft backend; states native mobile is out of scope. |
| `CivicPulse Docs/Fix.md` | Historical county-architecture fix note (records older `122 passed` test run). |
| `CivicPulse Docs/CivicPulse_Drawings_and_References.md` | Older local duplicate of the tracked root file. |
| `CivicPulse Docs/CivicPulse_Project_Overview.pdf` | Local copy of the deleted root overview PDF. |
| `CivicPulse-Deployment/README.txt` | Local deployment image/env note (notes that changing `VITE_API_BASE_URL` alone does not alter the Nginx proxy in the supplied frontend Docker image). Companion `.env` files exist in `CivicPulse-Deployment/` — do not read or expose them. |

---

## 12. Open Decisions and Implementation Gates

The following decisions must be resolved with the user **before** implementing Camera synchronization:

1. **Private capture storage & preview access:** Which storage prefix/mechanism isolates unsubmitted `CapturePhoto` files from public `GET /uploads/<path:filename>` (`backend/app/api/media.py`), and should submission copy/promote the file into `reports/` or update `media.py` to check whether a photo belongs to a published `Report`?
2. **Existing uncommitted defects cleanup:** Should `ck_capture_coordinates`, `f6a2c9d18430`'s redundant `down_revision`, `conftest.py` `ReportDraft` teardown, `test_test_database_safety.py` `.env` coupling, and `backend/openapi.yaml` be fixed before building new sync/draft features?
3. **GPS-less draft submission UX:** How should residents submit a draft whose offline capture has `latitude=None, longitude=None` (or falls outside Kenyan county boundaries), given `POST /api/v1/reports` requires valid county-resolved coordinates?
4. **Capture training-eligibility data model:** Since `ClassificationFeedback` requires a non-null `report_id`, should retained unsubmitted/expired `CapturePhoto` rows receive their own `training_eligible` / human-review fields and verifier/admin review endpoint?
5. **Local deletion confirmation API contract:** What exact backend API field/endpoint confirms that a `capture_uuid` has become a committed `Report` so mobile can safely trigger local deletion? *(Resolved requirements — not open: local photos must **not** be deleted when a draft expires; local photos may be deleted **only** after the backend confirms successful report creation; expiration must **not** delete backend `CapturePhoto` records or uploaded photos.)*
6. **Mobile authentication & account binding:** How should JWTs be persisted securely on device, how are expired/revoked tokens handled during background sync, how are pre-login offline captures bound to the first verified resident account, and what happens on logout or account switch?
7. **GPS capture timing on mobile:** Should `CameraScreen.tsx` re-acquire or refresh GPS at shutter time instead of relying solely on the mount/foreground snapshot in `locationSnapshotRef`?
8. **Baseline test investigation:** When authorized, should the 6 cached failures in `backend/.pytest_cache/v/cache/lastfailed` be investigated and resolved as a separate prerequisite before feature work? *(Resolved rule — not open: existing uncommitted working-tree changes must be preserved; do **not** split, stage, commit, or otherwise reorganize them without explicit user authorization.)*
9. **AI processing on captures vs. submitted reports:** Should `POST /api/v1/captures` enqueue classification immediately (and draft creation wait for it or happen immediately while AI fills in asynchronously), and should report submission reuse the capture's `ai_*` result?
10. **Deployment & environment assumptions:** Confirm target hosting/storage/Redis plan before making any production configuration or deployment assumptions.
