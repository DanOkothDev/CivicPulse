# CivicPulse backend

Flask API for CivicPulse. The full contract is in `openapi.yaml`: build to match it. Paste it into editor.swagger.io to browse it as documentation.

## Production configuration validation

Set `CIVICPULSE_ENV=production` in the API environment (including Azure Container Apps) to enable startup validation. The API refuses to start if `SECRET_KEY` or `JWT_SECRET_KEY` is missing, shorter than 32 characters, a known development placeholder, too repetitive, or equal to each other. Supply stable secrets through the deployment platform's secret settings; the application does not generate or rotate keys.

Production startup also validates that `DATABASE_URL` is a non-local PostgreSQL URL, that `REDIS_URL` identifies a non-local Redis service when `QUEUE_MODE=redis`, and that `UPLOAD_FOLDER` is configured and writable. It validates connection URL structure without making a database or Redis connection during startup. Local development remains in `CIVICPULSE_ENV=development` and keeps the existing defaults. Do not commit production secret values.

## Status

**Working now:** project setup, database schema, authentication and roles, report submission with photos, report listing with filters, following reports, status workflow with history, assignment, the authority list, duplicate suggestions and merging, notifications, background job queue and worker.
**Optional/in progress:** connecting the AI classifier and duplicate detector (Task 20). Analytics endpoints are implemented; AI processing is optional and does not block report submission.

| Task | What | State |
|---|---|---|
| 2 | API contract (`openapi.yaml`) | Done |
| 3 | Flask project setup | Done |
| 4 | Authentication and roles | Done |
| 5 | PostgreSQL/PostGIS schema | Done |
| 6 | Report endpoints and photo upload | Done |
| 7 | Status workflow and history | Done |
| 14 | Assignment and authority list | Done |
| - | Duplicate endpoints (suggestions, merge, unmerge) | Done |
| 15 | Notifications | Done |
| 16 | Redis job queue and worker | Done |

## API endpoints

All paths start with `/api/v1`. Send the token on protected routes: `Authorization: Bearer <token>`.
Errors always look like `{"error": {"code": "...", "message": "...", "details": {}}}`.

### CivicAI setup

CivicAI calls the provider from the backend. Set `GROQ_API_KEY` to use Groq without OpenAI credits; `GROQ_MODEL` defaults to `openai/gpt-oss-20b`. If Groq returns 403, run `flask civicai-models` from the backend directory. The command marks the small set currently verified for CivicAI's Responses API and function tools; discovery does not automatically select or permit other model IDs. Choose a marked model allowed for your Groq project, set `GROQ_MODEL`, and restart Flask. OpenAI remains supported with `CIVICAI_API_KEY` and optional `CIVICAI_MODEL` (default `gpt-4.1-mini`); when both keys are configured, CivicAI tries OpenAI first and falls back to Groq on provider errors. Configure at least one key. Never place provider keys in frontend configuration. Requests do not ask either provider to store conversation state; recent chat history is sent by CivicPulse from browser session storage. CivicAI can invoke only the fixed tools in `app/api/civicai.py`, and each request uses the authenticated user's database role and existing permission scopes. Apply the additive CivicAI retry migration with `flask db upgrade` before using report submission from chat.

| Method | Path | Who | What it does |
|---|---|---|---|
| POST | `/civicai/chat` | Logged in | Respond to recent `messages` using CivicAI's role-scoped tools. |

### Working

| Method | Path | Who | What it does |
|---|---|---|---|
| GET | `/health` | Anyone | Checks the app, database and PostGIS |
| GET | `/categories` | Anyone | The six report categories |
| POST | `/categories` | Admin | Create a report category |
| GET | `/areas` | Anyone | Areas (wards or zones) |
| POST | `/areas` | Admin | Create an area, optionally with a GeoJSON Polygon boundary |
| PATCH | `/areas/{id}` | Admin | Set or clear an area's GeoJSON Polygon boundary |
| POST | `/auth/register` | Anyone | Create an unverified resident account; returns 202 without a JWT |
| POST | `/auth/verify-email` | Anyone | Verify a resident account using its one-time email token |
| POST | `/auth/resend-verification` | Anyone | Request another verification email (generic response and rate limited) |
| POST | `/auth/login` | Anyone | Log in. Returns `{token, user}` |
| GET | `/auth/me` | Logged in | The current user |
| DELETE | `/users/me/account` | Resident | Confirm password and `DELETE MY ACCOUNT` to deactivate and pseudonymize the current account; civic contributions remain attributed to `Deleted Resident` |
| GET | `/counties` | Anyone | List the seeded Kenyan counties |
| GET | `/counties/{id}/departments` | Anyone | List departments configured for a county |
| POST | `/counties/{id}/departments` | County admin, national admin | Create a county department |
| PATCH | `/departments/{id}` | County admin, national admin | Update a department in the authorized county |
| DELETE | `/departments/{id}` | County admin, national admin | Delete an unreferenced department |
| PATCH | `/users/{id}/department` | County admin, national admin | Assign an authority to a department in their county |
| POST | `/reports` | Logged in | Submit a report (multipart form, see below) |
| GET | `/reports` | Logged in | List reports (filters below; search includes description, address, landmark, and category) |
| GET | `/reports/{id}` | Logged in | One report |
| PATCH | `/reports/{id}/status` | Verifier, authority, admin | Move a report to its next status (rules below) |
| GET | `/reports/{id}/history` | Logged in | The status trail, oldest first |
| POST | `/reports/{id}/assign` | Verifier, authority, admin | Assign a verified report to an authority user in the report's county and department |
| PATCH | `/reports/{id}/area` | Admin | Set or clear the report's service area |
| GET | `/reports/{id}/duplicates` | Verifier, admin | County-authorized duplicate suggestions, best first |
| POST | `/reports/{id}/merge` | Verifier, admin | Fold an authorized report into `parent_id`. Returns the parent |
| POST | `/reports/{id}/unmerge` | Verifier, admin | Split an authorized wrongly merged report back out |
| GET | `/notifications` | Logged in | Your notifications, newest first (`?unread=true`, `page`, `per_page`) |
| GET | `/notifications/unread-count` | Logged in | `{"count": 3}` for the bell badge |
| POST | `/notifications/{id}/read` | Logged in | Mark one as read (safe to repeat) |
| POST | `/notifications/read-all` | Logged in | Mark all as read |
| GET | `/analytics/summary` | Authority, admin | Dashboard numbers: totals, `by_status`, `by_category`, `open_by_area`, `avg_days_to_resolve`. Optional `?area_id=` scopes reports and hotspots (hotspots use center-in-boundary) |
| GET | `/analytics/hotspots` | Authority, admin | Report clusters, biggest first; optional `?area_id=` keeps clusters whose centers are inside that area's boundary |
| POST | `/analytics/hotspots/recompute` | Admin | Re-run the clustering now. Optional `{"eps_m": 250, "min_samples": 3}` |
| GET | `/analytics/categories`, `/analytics/statuses` | Authority, admin | The same counts as lists (optional `?area_id=`) |
| GET | `/analytics/trends` | Authority, admin | Reports submitted per day (`?days=1..365`, default 30) |
| GET | `/analytics/quarterly-digests` | Admin | In-app quarterly analytics briefings delivered to the signed-in admin |
| POST | `/analytics/quarterly-digests/send` | National admin | Send the last completed quarter's aggregate briefing to other admins; recipients receive data scoped to their county, once per quarter |
| GET | `/users` | Verifier, authority, admin | List users. Admins can filter any `role`; others only get authority users, without emails |
| POST | `/users/staff` | National admin | Create a county-scoped admin, verifier, or authority; emails a temporary password and requires a password change at first login |
| DELETE | `/users/{id}/staff` | National admin | Revoke a county staff account and block future login/API access |
| POST | `/auth/change-password` | First-login staff session | Set a new password before accessing the rest of the API |
| PATCH | `/users/{id}/role` | Admin | Change a user's role |
| POST | `/reports/{id}/follow` | Logged in | Follow a report (safe to repeat) |
| DELETE | `/reports/{id}/follow` | Logged in | Stop following |
| GET | `/uploads/{path}` | Anyone | Serves saved photos (no `/api/v1` prefix) |

### Status rules

`PATCH /reports/{id}/status` with `{"status": "verified", "note": "optional"}`. Every change saves a row in `status_events`.

| Move | Who can do it |
|---|---|
| reported to verified | Verifier, admin |
| reported to rejected (a `note` with the reason is required) | Verifier, admin |
| verified to assigned | Through `POST /reports/{id}/assign` only, because it needs an assignee |
| assigned to in_progress | The assigned authority, or admin |
| in_progress to resolved | The assigned authority, or admin |

**Assigning:** `POST /reports/{id}/assign` with `{"assignee_id": 7, "due_date": "2026-10-20"}` (the date is optional and can't be in the past). The assignee must be an authority user. A report that is assigned but not started can be reassigned with the same call; once work starts (`in_progress`) it can't (409 `cannot_reassign`).

`rejected` and `resolved` are final. Errors: 409 `invalid_transition` (the response lists the allowed next statuses), 409 `use_assign_endpoint`, 409 `is_duplicate` (a merged report must be updated through its parent), 403 `forbidden` or `not_assignee`, 422 for a missing reason or unknown status.

### Duplicates

- **Suggestions** are written by the AI worker (Task 20) with `save_suggestions(report_id, ...)` from `app/duplicate_service.py`, and read by the verifier with `GET /reports/{id}/duplicates`. Each has `report_id`, `score` (0 to 1) and `reasons`.
- **Merge** (`POST /reports/{id}/merge` with `{"parent_id": 5}`): the report in the path is the duplicate, `parent_id` is the main one. Only `reported` or `verified` reports can be merged, into a parent that is still open (not resolved or rejected). Reports already merged into the duplicate move to the parent, so merging is always one level deep. Whoever followed the duplicate, plus its author, now follows the parent. Each side gets a history note (`Merged into #5`).
- **`report_count`** on the parent is recomputed as 1 plus its duplicates after every merge or unmerge, so it never drifts.
- Errors (409): `self_merge`, `already_merged`, `parent_is_duplicate`, `child_not_mergeable`, `parent_not_open`, `not_merged` (unmerge).

### Analytics

Staff only (authority or admin): residents get 403 and anonymous requests get 401. Numbers count **cases**: a report merged into another is not counted twice. `trends` is the exception and counts every submitted report per day (UTC days). `avg_days_to_resolve` is the average time from submission to the `resolved` status event, and is `null` until something is resolved.

Quarterly briefings are in-app, database-backed aggregate snapshots. They include county rank by resolution rate (with case denominator), national leaders and median, quarter-over-quarter report/resolution/time changes, and issue-category movement. Status values reflect the current status when the briefing is generated. A national admin can send the last completed calendar quarter once; county admins receive only their own county's metrics, while other national admins can receive the full aggregate. The report contains no resident identities or individual locations. Apply the additive `c72b930f7a2d` migration with `flask --app wsgi db upgrade` before enabling this feature. No email or automatic scheduler is configured; a national admin triggers each quarterly distribution from Admin Dashboard → Advanced Analytics.

Staff onboarding email uses SMTP. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, and `SMTP_USE_SSL` in the worker environment. For Gmail, enable 2-Step Verification, create an App Password, set the mailbox as `SMTP_USERNAME` and `SMTP_FROM_EMAIL`, and use port 587 with `SMTP_USE_SSL=false` (STARTTLS). Do not use the mailbox's normal password. Account creation stores the account as `pending` and queues the email; the API response does not wait for SMTP. RQ retries delivery twice after the initial attempt. The final failure callback records `failed`; successful delivery records `sent`. A national admin can retry failed delivery, which generates a fresh temporary password. The account cannot sign in until email delivery succeeds, and API access remains blocked until the new staff member changes that password. Staff onboarding always uses Redis/RQ, including when report processing is set to inline, so Redis and a worker listening on `QUEUE_NAME` must be running. If Redis cannot accept the job, the account is recorded as `failed` and the API response reports that state. Apply current migrations with `flask --app wsgi db upgrade`.

### Azure Container Apps deployment settings

Run the API container from `Dockerfile.api` and at least one worker container from `backend/Dockerfile`, with the same database URL, Redis service, and `QUEUE_NAME`. The worker image contains the `app.jobs` module and its dependencies; invoke its built-in RQ command (`rq worker "$QUEUE_NAME" --worker-class rq.SimpleWorker --url "$REDIS_URL"`). Set the API's `QUEUE_MODE` to `inline` if report processing should remain synchronous, or `redis` to queue report jobs too. In either case, staff onboarding requires Redis and a running worker. Keep API and worker queue names and Redis URLs identical.

Configure these Container App environment variables (set them on the worker for SMTP; set queue values on both API and worker):

| Variable | Production value |
| --- | --- |
| `CIVICPULSE_ENV` | `production` |
| `DATABASE_URL` | PostgreSQL connection URL (API and worker) |
| `SECRET_KEY`, `JWT_SECRET_KEY` | Distinct strong secrets (API; keep stable across restarts) |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USERNAME` | Gmail mailbox address |
| `SMTP_PASSWORD` | Reference an Azure Container Apps secret containing a Gmail App Password; worker only |
| `SMTP_FROM_EMAIL` | Authorized Gmail mailbox address |
| `SMTP_USE_SSL` | `false` for STARTTLS on port 587 |
| `REDIS_URL` | Reference an Azure secret containing the Redis connection URL (API and worker) |
| `QUEUE_MODE` | `inline` or `redis` for report processing (API); same setting is harmless on worker |
| `QUEUE_NAME` | Same queue name for API and worker, for example `default` |
| `UPLOAD_FOLDER` | Writable persistent/shared storage path if report uploads must survive container replacement |

Create the `SMTP_PASSWORD` and `REDIS_URL` secrets in the Container Apps environment, then use secret references in the container environment configuration rather than storing their values in deployment YAML or source control. Also provide `CORS_ORIGINS` for the deployed frontend. SMTP settings are intentionally validated when delivery is attempted, so missing mail configuration fails onboarding delivery without preventing the API from starting.

### Notifications

Created automatically inside the same save as the change that caused them (see `app/notifications.py`). Nobody is notified about their own action.

| Event | Who is notified |
|---|---|
| Status changes (verified, rejected, assigned, in progress, resolved) | The report's author, its followers, and the authors and followers of reports merged into it. A rejection includes the reason |
| Assigned or reassigned | The assignee ("assigned to you", with the due date), and the previous assignee ("reassigned to someone else") |
| Merged into another report | The merged report's author, with a link (`report_id`) to the main report |

Someone who is both author and follower gets one message, not two.

### Examples

**Register or log in** (JSON):
```json
POST /api/v1/auth/register
{"name": "Dan", "email": "dan@example.com", "password": "at-least-8-chars", "area_id": 1}
```
Registering always creates a **resident**; any `role` sent is ignored.

**Submit a report** (`multipart/form-data` [a request format that carries a file plus normal form fields]):

| Field | Required | Notes |
|---|---|---|
| `category_id` | Yes | From `GET /categories` |
| `lat`, `lon` | Yes | Latitude -90 to 90, longitude -180 to 180 |
| `photo` | Yes | JPEG or PNG, max 5 MB. The file contents are checked, not the name |
| `description` | No | Up to 500 characters |
| `address` | No | Street/address context, up to 255 characters |
| `landmark` | No | Nearby landmark, up to 120 characters |

The report starts as `reported` and gets its first status event. If an area has a boundary drawn, the report is placed in that area automatically. Set boundaries with `POST /areas` or `PATCH /areas/{id}` using a GeoJSON Polygon (WGS84 longitude/latitude coordinates); send `null` to clear a boundary.

**List reports** (query parameters, all optional): `bbox` (`min_lon,min_lat,max_lon,max_lat`), `category_id`, `status`, `area_id`, `search` (report description, category, or exact report id), `mine=true`, `following=true`, `include_duplicates=true`, `page`, `per_page` (default 50, max 200). Duplicates are hidden by default and counted in their parent's `report_count`. The response is `{items, page, per_page, total}`.

## Run it

Use Python 3.12 or 3.13. Commands are for Windows PowerShell.

1. Start the database, Redis and the background worker (Docker Desktop must be running): `docker compose up -d --build`
2. Create a virtual environment and install packages:
   `python -m venv venv`, then `.\venv\Scripts\Activate.ps1`, then `pip install -r requirements.txt`
3. Copy settings: `Copy-Item .env.example .env`
4. Put strong secrets in `.env`. Run `python -c "import secrets; print(secrets.token_hex(32))"` twice and use the results for `SECRET_KEY` and `JWT_SECRET_KEY`.
5. In the local database, enable PostGIS (`CREATE EXTENSION IF NOT EXISTS postgis`) and apply schema migrations: `flask --app wsgi db upgrade`
6. Seed reference data and import the pinned county boundaries: `flask --app wsgi seed` then `flask --app wsgi import-county-boundaries`
7. Create your first admin: `flask --app wsgi create-user --name "Your Name" --email you@example.com --role admin`
8. Start the server: `flask --app wsgi run`
9. Check it: open http://localhost:5000/api/v1/health (should show `"status": "ok"` and the PostGIS version)
10. Run tests only against a dedicated database configured as described under **Backend tests and database safety**.

Keep the `SQLAlchemy==2.0.54` pin in `requirements.txt`: newer versions break GeoAlchemy2.

## Folder guide

| Path | Purpose |
|---|---|
| `app/__init__.py` | App factory: builds the configured app |
| `app/config.py` | Settings read from `.env` |
| `app/extensions.py` | Shared tools: database, JWT, CORS, migrations |
| `app/models.py` | All database tables (source of truth for the schema) |
| `app/constants.py` | Roles, statuses and the allowed status moves |
| `app/errors.py` | Turns every error into the contract format. Use `raise ApiError(code, message, status)` |
| `app/auth_utils.py` | `@login_required`, `@roles_required(...)` and `current_user()` |
| `app/storage.py` | Checks and saves uploaded photos |
| `app/jobqueue.py` | Puts jobs on the Redis queue (`enqueue`) and reports queue health |
| `app/jobs.py` | The background jobs the worker runs, including `process_new_report` |
| `Dockerfile`, `requirements-ml.txt` | Builds the worker container (runs `rq worker`); the AI libraries are optional |
| `app/notifications.py` | Creates notification rows. Called from `change_status()`, `reassign()` and merging |
| `app/duplicate_service.py` | Saving AI suggestions, merging and unmerging duplicates |
| `app/status_flow.py` | `change_status()`: the one place where status rules are enforced. Notifications (Task 15) hook in here |
| `app/api/` | One file per group of endpoints: `auth`, `reports`, `workflow`, `users`, `duplicates`, `notifications`, `reference`, `health`, `media`. Register new ones in `app/api/__init__.py` |
| `app/cli.py` | `init-db`, `seed` and `create-user` commands |
| `docs/schema.sql` | Plain SQL version of the schema, for reading |
| `tests/` | Automated tests. Test users and reports clean up after themselves |
| `uploads/` | Saved photos (created automatically, not committed to git) |

## Background jobs (Task 16)

Slow work must not make a resident wait, so the API saves the report, answers immediately, and puts a job on a Redis queue. A separate **worker** process picks it up.

```
POST /reports -> saved -> job queued -> response sent
                              |
                    worker runs process_new_report(report_id)
                              -> classifier: stores a mapped category name and confidence
                              -> find_duplicates: stores suggestions for the verifier
```

- **The worker runs in Docker.** The queue library (RQ) cannot run workers on Windows, so `docker compose up -d --build` also starts a Linux `worker` container. It shares your `uploads/` folder, so it sees the same photos. After changing backend code, run `docker compose up -d --build` again so the worker picks it up. Watch it with `docker compose logs -f worker`.
- **The worker's database login** comes from `WORKER_DATABASE_URL` in `.env`, and defaults to the `db` container's login (`civicpulse` / `civicpulse`). If your own `DATABASE_URL` uses a different user or password, copy it into `WORKER_DATABASE_URL` and change `localhost` to `db` (a database in the compose file) or to `host.docker.internal` (a database running directly on your Windows PC). Then run `docker compose up -d` so the worker picks it up.
- **See what is happening:** `GET /api/v1/health` includes `queue` (mode, pending jobs, failed jobs, number of workers), and `flask --app wsgi queue-status` prints the same. If `pending` keeps growing and `workers` is 0, the worker is not running.
- **Hotspots refresh themselves.** After a new report is processed, the clustering (`app/hotspot_service.py`) re-runs, at most every `HOTSPOT_REFRESH_MINUTES` (default 10; `0` turns it off). An admin can also run it on demand with `POST /analytics/hotspots/recompute`. A clustering error is logged and never fails the report's job.
- **No worker?** Set `QUEUE_MODE=inline` in `.env` and report processing runs inside the request instead (slower). Staff onboarding email still requires the Docker RQ worker and Redis, so keep those running to deliver temporary passwords.
- **A queue problem never blocks a report.** If Redis enqueueing fails, the API tries the AI processing inline after the report is saved. If inline processing also fails, it logs the report id; queue it later with `flask --app wsgi process-reports <id>`. Jobs accepted by Redis are retried 3 times (after 10 s, 60 s and 5 min) and then kept in the failed list for a week.
- **Run the checks on existing reports** (for example the seeded demo data): `flask --app wsgi process-reports --all`, or `flask --app wsgi process-reports 12 13`.
- **Expire camera drafts:** eligible draft APIs enforce `expires_at` directly, and `flask --app wsgi expire-capture-drafts` marks elapsed drafts as expired without deleting captures or photos. No in-app scheduler is configured; invoke the command periodically from the deployment's existing scheduler if persisted statuses should be updated promptly.

### Plugging in Teammate 3's functions (Task 20)

The Docker worker uses the repository's duplicate detector by default. The `ml/` folder sits next to `backend/` and is mounted into the worker. To override or disable it, set `AI_DUPLICATES` in `.env` (an empty value disables the step). The image classifier is optional and can be enabled with `AI_CLASSIFIER`; both settings use `module:function`:

```
AI_CLASSIFIER=ml.classifier.predict:classify
AI_DUPLICATES=ml.duplicates.detector:find_duplicates
```

| Function | Receives | Must return |
|---|---|---|
| `classify(photo_path)` | Full path to the saved photo | `{"class_name": "pothole", "category": "Pothole", "confidence": 0.91}` |
| `find_duplicates(report, candidates)` | `report` and a list of `candidates`, each shaped `{id, lat, lon, category_id, category, created_at, photo_path}` (candidates also have `distance_m`) | `[{"report_id": 42, "score": 0.83, "reasons": {...}}]`, best match first |

**Candidates:** the backend does the database work. It passes every report that is still open, not already merged, created before this one (within the last 30 days) and within 200 m, closest first, at most 50. So `find_duplicates` is plain Python with no database access. Change the limits with `DUPLICATE_CANDIDATE_RADIUS_M` and `DUPLICATE_WINDOW_DAYS`. If there are no candidates, the function is not called. Suggestions without a `report_id` or with a `score` outside 0 to 1 are skipped with a log warning. A `reasons` dict is stored as given; the simple `{"reason": ..., "distance_meters": ...}` style is also accepted.

**TensorFlow in the worker:** the image classifier requires the optional AI libraries and a trained model under `ml/classifier/saved_model/`. Put `INSTALL_ML=1` in `.env`, configure `AI_CLASSIFIER=ml.classifier.predict:classify`, then run `docker compose up -d --build`. `requirements-ml.txt` lists the libraries. The worker sees the repo's `ml/` folder through a read-only shared folder; if yours is elsewhere, set `ML_DIR` in `.env`. The worker runs jobs in one process (`SimpleWorker`), so the model is loaded once and reused.

The classifier step is skipped unless `AI_CLASSIFIER` is set. For local `ml.*` hooks, the backend adds the repository root to Python's import path, so starting Flask from `backend/` can still load the sibling `ml/` package. Set `ML_DIR` if that package is stored elsewhere. Out-of-range or malformed classifier output is ignored with a log warning. Jobs can be run twice safely (results are replaced, not duplicated).

### Resident classification feedback and supervised-learning review

`POST /api/v1/reports/classify` accepts an authenticated JPEG/PNG photo for an
on-demand suggestion. It returns an actual category name only for a class that
the current model explicitly maps to an existing category. If inference is
unavailable, the resident can still submit a report with a manually selected
category.

When a resident explicitly accepts or corrects a supported suggestion, the API
stores one feedback record per report. The record points to the report's
existing `photo_path`; it does not upload a second copy. Feedback begins
pending and is not training-eligible. `GET /api/v1/classification-feedback`
and `PATCH /api/v1/classification-feedback/{id}` are limited to verifiers and
admins. Approving marks an example eligible; rejection does not.

Apply the additive schema change using the existing Flask-Migrate workflow:
`flask --app wsgi db upgrade`. Export only approved examples with
`flask --app wsgi export-approved-feedback --output <csv-path>`. The export is
a manifest of image references and resident-selected labels. No model is
retrained or deployed by feedback submission or export.

The classifier training command can consume that manifest with
`--feedback-manifest`, but labels must first exist in both curated training and
validation class folders. It writes versioned candidates under
`ml/classifier/saved_model/versions/`; use `evaluate.py --model-dir <candidate>`
to report validation metrics and compare shared-class accuracy against the
active model. The candidate must meet the no-regression comparison and be
reviewed against release criteria before a separate, deliberate deployment.

## Protecting routes

```python
from app.auth_utils import login_required, roles_required, current_user

@bp.post('/reports/<int:id>/status')
@roles_required('verifier', 'authority', 'admin')   # 401 if not logged in, 403 if wrong role
def change_status(id):
    user = current_user()
    ...
```

Roles: `resident`, `verifier`, `authority`, `admin`. The role is read from the database on every request, so role changes apply immediately.

## The schema (12 tables)

- `users`: name, email, password hash, role, area
- `areas`: name and optional boundary polygon
- `counties`: Kenyan county names, stable codes, and Polygon/MultiPolygon boundaries
- `departments`: county-scoped department names and codes
- `categories`: Pothole, Streetlight, Drainage, Garbage, Water leak, Public facility (ids 1 to 6)
- `reports`: category, status, `location`, photo, creator, assignee, duplicate info, AI suggestions
- `status_events`: one row per status change (who, when, note), used to calculate days to resolve
- `follows`: which user follows which report
- `notifications`: messages for users about reports
- `duplicate_suggestions`: the AI's duplicate guesses per report, with score and reasons
- `hotspots`: results of the clustering job

Statuses: `reported`, `verified`, `rejected`, `assigned`, `in_progress`, `resolved`.

## Design choices worth knowing

- **`location` is a Geography column** [a map-aware type that measures distances in real metres]. Queries like `ST_DWithin(location, point, 50)` mean "within 50 metres". A spatial index is created automatically so they stay fast.
- **Coordinate order:** PostGIS points are written longitude first: `POINT(lon lat)`. The API's `location` object uses `{lat, lon}`.
- **Duplicates:** a duplicate report stores `duplicate_of` (its parent). The parent's `report_count` is recomputed by `recount()` whenever reports are merged or unmerged.
- **Status and role are text with a check rule**, not database enums, so they are easier to change later.
- **Queue names:** the worker listens on the `default` queue, which matches `QUEUE_NAME`. Tests use a private queue name so they never touch real jobs.
- **Photos** are saved under a random name in `uploads/reports/`. The path is stored in `photo_path` and the API returns a full `photo_url`.
- **Schema updates:** `flask init-db` safely adds the nullable `address` and `landmark` report columns to an existing local database. For an existing deployment, apply [`docs/migrations/20261017_report_context.sql`](./docs/migrations/20261017_report_context.sql) once before deploying code that reads those fields. Continue to use Flask-Migrate for future schema changes.

## Kenyan county boundaries

The local boundary importer uses the pinned **geoBoundaries Humanitarian** Kenya
ADM1 release, sourced to IEBC and HDX: [geoBoundaries record](https://www.geoboundaries.org/api/current/gbHumanitarian/KEN/ADM1/)
and [HDX dataset](https://data.humdata.org/dataset/cod-ab-ken). The record represents
2018 boundaries, was built on Dec 12, 2023, and reports 47 administrative units.
The source metadata lists **Creative Commons Attribution 3.0 Intergovernmental
Organisations (CC BY 3.0 IGO)**. It is an operational layer, **not an official
national administrative boundary dataset** (the source identifies its canonical
boundary authority as unknown). Do not use it as legal or cadastral authority.

The import pins the source GeoJSON to geoBoundaries commit `9469f09` and verifies
SHA-256 `B56CC477AF2EC6A915D33EAD7DFB32871C5EA62886EEE388AEF786E96A6445D2`.
Its declared CRS is CRS84 (WGS84 longitude/latitude, equivalent to EPSG:4326 for
these coordinates); the importer checks every feature and geometry in PostGIS.
Stable source `shapeID` values map explicitly to the existing county `code`
values. Re-running the importer only updates `counties.boundary`; it does not
insert counties or alter IDs, names, departments, or unrelated county data.

After reviewing and applying the additive schema migration, seed county metadata
and run the import locally:

```powershell
cd backend
flask --app wsgi db upgrade
flask --app wsgi seed
flask --app wsgi import-county-boundaries
```

An offline copy can be supplied with
`flask --app wsgi import-county-boundaries --source-file C:\path\to\geoBoundaries-KEN-ADM1.geojson`.
The command refuses a mismatched checksum, missing/extra county identifiers,
invalid or empty geometries, incorrect CRS, or failed Nairobi/Kisumu/outside
coverage checks. Reports are routed by their submitted coordinates and the
selected county's configured category department, never by the resident's
registered county. Coordinates outside all configured boundaries return
`422 unresolved_location`.

Department deletion is rejected with `409 department_in_use` while any user or
report references it; assignments are preserved, and no users or reports are
cascade-deleted. Authorities are limited to reports in their assigned county
and department; an authority without a department has no report access.

## Backend tests and database safety

The backend test fixture drops and recreates tables in its configured database.
Set `CIVICPULSE_TEST_DATABASE` to a **dedicated disposable database** before
running tests; the fixture refuses to run without this explicit setting. Never
point it at a development or production database. For example:

```powershell
$env:CIVICPULSE_TEST_DATABASE = 'civicpulse_county_test'
pytest
```

Create that database separately, set `DATABASE_URL` to point to it, enable
PostGIS, and apply `flask --app wsgi db upgrade` before running pytest. Do not
use the development database for the test setting.

## For teammates

- **Frontend:** build against `openapi.yaml`. Log in, store the token, send it as `Authorization: Bearer <token>`. Photos load from `photo_url`.
- **AI and data:** `save_suggestions(report_id, suggestions)` is how `find_duplicates` output gets stored. Seed data: write seed data using category names to look up ids, not hardcoded numbers. `photo_path` cannot be empty. Write coordinates longitude first.
# Password recovery configuration

Set `FRONTEND_BASE_URL` in the API container to the trusted public frontend origin, for example `https://civicpulse.example.org` in production. Local development may use `http://localhost:5173`. The value must be an origin without a path, query, or fragment. Reset links are generated by the API from this setting.
