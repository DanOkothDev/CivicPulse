import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter } from 'k6/metrics';

const successfulRequests = new Counter('successful_requests');
const failedRequests = new Counter('failed_requests');
const timeoutRequests = new Counter('timeout_count');

const defaultBaseUrl = __ENV.BASE_URL || 'http://host.docker.internal:5000/api/v1';

function assertLocalUrl(value) {
  // Match the authority directly so this also works in k6 runtimes without URL().
  // IPv6 literals must use brackets in URLs; no credentials or other hostnames match.
  if (!/^https?:\/\/(?:localhost|127\.0\.0\.1|host\.docker\.internal|\[::1\])(?::\d+)?(?:\/|$)/i.test(value)) {
    fail('Safety check: k6 only allows localhost, 127.0.0.1, ::1, or host.docker.internal in BASE_URL.');
  }
  return value.replace(/\/$/, '');
}

export const BASE_URL = assertLocalUrl(defaultBaseUrl);
export const THRESHOLDS = {
  http_req_failed: [`rate<${__ENV.FAILURE_RATE_THRESHOLD || '0.01'}`],
  http_req_duration: [`p(95)<${__ENV.P95_THRESHOLD_MS || '1000'}`],
};

const roleCredentials = {
  resident: [__ENV.RESIDENT_EMAIL, __ENV.RESIDENT_PASSWORD],
  authority: [__ENV.AUTHORITY_EMAIL, __ENV.AUTHORITY_PASSWORD],
  admin: [__ENV.ADMIN_EMAIL, __ENV.ADMIN_PASSWORD],
};

export function loginConfiguredUsers() {
  const tokens = {};
  for (const [role, [email, password]] of Object.entries(roleCredentials)) {
    if (!email && !password) continue;
    if (!email || !password) fail(`Provide both ${role.toUpperCase()}_EMAIL and ${role.toUpperCase()}_PASSWORD, or neither.`);
    const response = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password }), {
      headers: { 'Content-Type': 'application/json' }, tags: { name: 'POST /auth/login', role },
    });
    if (response.status >= 200 && response.status < 400) successfulRequests.add(1);
    else failedRequests.add(1);
    if (response.error && /timeout/i.test(response.error)) timeoutRequests.add(1);
    const ok = check(response, { [`${role} login succeeds`]: (r) => r.status === 200 && Boolean(r.json('token')) });
    if (!ok) fail(`${role} login failed (HTTP ${response.status}); check local test-account credentials.`);
    tokens[role] = response.json('token');
  }
  if (Object.keys(tokens).length === 0) {
    console.warn('No test credentials configured; only the public health check will run.');
  }
  return tokens;
}

export function get(path, token, name, role) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = http.get(`${BASE_URL}${path}`, { headers, tags: { name, role: role || 'public' } });
  if (response.status >= 200 && response.status < 400) successfulRequests.add(1);
  else failedRequests.add(1);
  if (response.error && /timeout/i.test(response.error)) timeoutRequests.add(1);
  return response;
}

export function checkOk(response, label) {
  return check(response, { [`${label} returns HTTP 200`]: (r) => r.status === 200 });
}

export function runReadWorkflows(tokens) {
  const health = get('/health', null, 'GET /health');
  checkOk(health, 'health');

  if (tokens.resident) {
    checkOk(get('/auth/me', tokens.resident, 'GET /auth/me', 'resident'), 'resident profile');
    const list = get('/reports?mine=true&page=1&per_page=20', tokens.resident, 'GET /reports', 'resident');
    if (check(list, { 'resident map data returns HTTP 200': (r) => r.status === 200 })) {
      const reports = list.json('items') || [];
      if (reports.length) checkOk(get(`/reports/${reports[0].id}`, tokens.resident, 'GET /reports/{id}', 'resident'), 'resident report detail');
    }
    checkOk(get('/analytics/public', tokens.resident, 'GET /analytics/public', 'resident'), 'public analytics');
  }

  for (const role of ['authority', 'admin']) {
    if (!tokens[role]) continue;
    checkOk(get('/auth/me', tokens[role], 'GET /auth/me', role), `${role} profile`);
    checkOk(get('/reports?page=1&per_page=20', tokens[role], 'GET /reports', role), `${role} report list`);
    checkOk(get('/analytics/summary', tokens[role], 'GET /analytics/summary', role), `${role} dashboard summary`);
    checkOk(get('/analytics/hotspots', tokens[role], 'GET /analytics/hotspots', role), `${role} map hotspots`);
  }

  if (__ENV.REPORT_ID) {
    const role = tokens.authority ? 'authority' : (tokens.resident ? 'resident' : 'admin');
    if (tokens[role]) checkOk(get(`/reports/${encodeURIComponent(__ENV.REPORT_ID)}`, tokens[role], 'GET /reports/{id}', role), 'configured report detail');
  }
}
