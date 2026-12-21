# CivicPulse local load testing with k6

These scripts send requests only to CivicPulse's local Flask API. The URL guard in `common.js` rejects non-local hosts. They issue read requests and perform login in k6 setup; they do not create reports or change records. Do not point them at Azure or another shared environment.

## Start CivicPulse locally

1. From `backend/`, start the local PostGIS and Redis services with `docker compose up -d db redis` (add `worker` if you need background jobs).
2. Start the Flask API using the backend's normal local setup. Its documented address is `http://localhost:5000`; `/api/v1/health` checks the API, database, and PostGIS.
3. Optional: start the frontend from `frontend/` with `npm run dev`; Vite uses `http://localhost:5173`. k6 calls the API directly, so the frontend is not required.
4. Confirm `http://localhost:5000/api/v1/health` is healthy before running k6.

The root `backend/docker-compose.yml` publishes database port 5432 and Redis port 6379, but does not define or publish the Flask API service. The API must be started separately (or with your existing local API setup).

## Test accounts and environment

Create dedicated local test accounts with the backend's `flask --app wsgi create-user` command, following its prompts. For report listing, create an authority with a county and department or a county-scoped admin; national admins cannot list individual reports. Use an existing report ID in `REPORT_ID` only if it is safe for the selected account to read. The scripts do not create or seed accounts and do not read `.env` files.

Set credentials in your shell; do not put real credentials in these scripts, source control, or command logs. Each role is optional, but provide both variables for a role or neither. With no credentials configured, only the public health request runs.

| Variable | Default / use |
|---|---|
| `BASE_URL` | `http://host.docker.internal:5000/api/v1` for Docker Desktop; must use a local host name |
| `RESIDENT_EMAIL`, `RESIDENT_PASSWORD` | Optional local resident account; exercises profile, reports, and public analytics |
| `AUTHORITY_EMAIL`, `AUTHORITY_PASSWORD` | Optional local authority; exercises report list, dashboard summary, and hotspots |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional county-scoped local admin; exercises the same read endpoints where authorized |
| `REPORT_ID` | Optional pre-existing report ID for a detail request |
| `FAILURE_RATE_THRESHOLD` | Maximum HTTP failure fraction; default `0.01` (1%) |
| `P95_THRESHOLD_MS` | Maximum p95 duration in milliseconds; default `1000` |

Tokens are obtained by posting the supplied test credentials to the real `/api/v1/auth/login` route during k6's setup stage. The returned JWTs are kept in-memory and sent as bearer tokens to protected routes. No token or credential is printed by the scripts. Login is not repeated for every iteration, avoiding artificial login-rate-limit pressure.

## Run with Docker (no global k6 install)

Run these commands from the repository root. Docker Desktop maps the host API through `host.docker.internal`:

```powershell
$env:RESIDENT_EMAIL = 'local-resident@example.test'
$env:RESIDENT_PASSWORD = Read-Host 'Resident test password' -AsSecureString | ConvertFrom-SecureString -AsPlainText
$env:AUTHORITY_EMAIL = 'local-authority@example.test'
$env:AUTHORITY_PASSWORD = Read-Host 'Authority test password' -AsSecureString | ConvertFrom-SecureString -AsPlainText
New-Item -ItemType Directory -Force .\load-tests\results | Out-Null
docker run --rm --add-host=host.docker.internal:host-gateway -v "${PWD}/load-tests:/scripts:ro" -v "${PWD}/load-tests/results:/results" -e BASE_URL=http://host.docker.internal:5000/api/v1 -e RESIDENT_EMAIL -e RESIDENT_PASSWORD -e AUTHORITY_EMAIL -e AUTHORITY_PASSWORD grafana/k6 run --out json=/results/smoke-test.json /scripts/smoke-test.js
python .\load-tests\summarize-results.py .\load-tests\results\smoke-test.json
```

For Windows PowerShell versions that do not support `ConvertFrom-SecureString -AsPlainText`, assign the password directly in a private terminal session instead. The password value is still supplied to Docker as an environment variable.

Run the longer profiles by replacing the script path above:

```powershell
New-Item -ItemType Directory -Force .\load-tests\results | Out-Null
docker run --rm --add-host=host.docker.internal:host-gateway -v "${PWD}/load-tests:/scripts:ro" -v "${PWD}/load-tests/results:/results" -e BASE_URL=http://host.docker.internal:5000/api/v1 -e RESIDENT_EMAIL -e RESIDENT_PASSWORD -e AUTHORITY_EMAIL -e AUTHORITY_PASSWORD grafana/k6 run --out json=/results/load-test.json /scripts/load-test.js
python .\load-tests\summarize-results.py .\load-tests\results\load-test.json
docker run --rm --add-host=host.docker.internal:host-gateway -v "${PWD}/load-tests:/scripts:ro" -v "${PWD}/load-tests/results:/results" -e BASE_URL=http://host.docker.internal:5000/api/v1 -e RESIDENT_EMAIL -e RESIDENT_PASSWORD -e AUTHORITY_EMAIL -e AUTHORITY_PASSWORD grafana/k6 run --out json=/results/stress-test.json /scripts/stress-test.js
python .\load-tests\summarize-results.py .\load-tests\results\stress-test.json
```

The stress test is intentionally manual. Only run it after reviewing local service capacity and confirming the local database contains no data you need to protect from heavy read load. You can run each command without credentials for a public health-only check. On Linux, use `--network=host` and set `BASE_URL=http://127.0.0.1:5000/api/v1` instead of `--add-host`.

Each command writes k6's newline-delimited JSON metric points into the writable `load-tests/results/` directory, then prints an endpoint table with request count, average duration, p90, p95, and HTTP failure rate. Request count comes from `http_reqs`; latency uses `http_req_duration`; failure rate uses `http_req_failed`. The summarizer groups by the request `name` tag and intentionally combines role tags, so the same route is reported together across resident, authority, and admin traffic. Percentiles use the nearest-rank method. Latency statistics and failure rate are shown only when their valid sample counts match the request count; otherwise they are `n/a` with a warning. Invalid latency or failure samples are omitted and warned about. Exact duplicate endpoint metric points are skipped with a warning. Malformed or unrelated metric lines are skipped with a warning or note. Generated result files are ignored by Git.

## Measurements and interpretation

k6 prints `http_req_duration` (request duration, including p50/p90/p95), `http_reqs` (request count and requests per second), `http_req_failed` (failed request fraction), `checks` (check success/failure counts and rate), and `iteration_duration`. The custom `successful_requests`, `failed_requests`, and `timeout_count` counters provide successful, failed, and timed out request counts. The built-in `http_req_waiting` metric measures time to first byte. The thresholds fail the run when HTTP failure rate reaches the configured maximum or p95 reaches the configured latency limit. These aggregate thresholds include login setup requests where applicable.

Compare latency, throughput, and failures across ramp stages. A rise in p95/p90, failures, or timeouts as virtual users increase indicates the point where the local stack may be struggling; throughput that stops increasing while latency climbs is another useful signal. Results describe only this local machine, data set, network path, and service configuration. No performance result is claimed until you run a test.

## Discovered read endpoints

All routes below are registered under `/api/v1` in the Flask app:

- `GET /health` — public API/database/PostGIS health.
- `POST /auth/login` and `GET /auth/me` — dedicated test-account authentication and current-user profile.
- `GET /reports?page=1&per_page=20` and `GET /reports/{id}` — report/map listing and detail. IDs for detail are read from the returned list or optional `REPORT_ID`.
- `GET /analytics/public` — resident-scoped aggregates.
- `GET /analytics/summary` and `GET /analytics/hotspots` — authority/admin dashboard and map data.

Authorization follows CivicPulse's existing role checks. Routes that are unavailable to the configured role will fail checks; use a suitable dedicated account. No application code, authentication settings, database schema, or rate limiting is changed by this setup.
