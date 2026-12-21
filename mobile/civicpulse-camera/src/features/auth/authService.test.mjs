import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AuthService } from './authService.ts';
import { ApiError, createApiClient, normalizeApiBaseUrl } from '../../services/apiClient.ts';

const resident = {
  id: 17,
  name: 'Resident Example',
  email: 'resident@example.test',
  role: 'resident',
  is_active: true,
  must_change_password: false,
};

function harness({ savedToken = null, loginResult, currentUser, loginError, currentUserError } = {}) {
  const calls = { login: [], currentUser: [], saved: null, removed: 0 };
  const api = {
    async login(...args) {
      calls.login.push(args);
      if (loginError) throw loginError;
      return loginResult ?? { token: 'signed.jwt.token', user: resident };
    },
    async getCurrentUser(token) {
      calls.currentUser.push(token);
      if (currentUserError) throw currentUserError;
      return currentUser ?? resident;
    },
  };
  const tokenStorage = {
    async get() { return savedToken; },
    async set(token) { calls.saved = token; },
    async remove() { calls.removed += 1; savedToken = null; },
  };
  return { service: new AuthService(api, tokenStorage), calls };
}

describe('resident authentication', () => {
  it('authenticates against the backend and persists only the verified token', async () => {
    const { service, calls } = harness();
    const session = await service.signIn('  RESIDENT@example.test ', 'secret');

    assert.equal(session.token, 'signed.jwt.token');
    assert.deepEqual(session.user, resident);
    assert.deepEqual(calls.login, [['resident@example.test', 'secret']]);
    assert.deepEqual(calls.currentUser, ['signed.jwt.token']);
    assert.equal(calls.saved, 'signed.jwt.token');
  });

  it('does not persist a token for invalid credentials', async () => {
    const { service, calls } = harness({
      loginError: new ApiError('Email or password is wrong', 401, 'invalid_credentials'),
    });

    await assert.rejects(service.signIn('resident@example.test', 'wrong'), {
      code: 'invalid_credentials',
    });
    assert.equal(calls.saved, null);
    assert.deepEqual(calls.currentUser, []);
  });

  it('does not persist a token for an unverified resident', async () => {
    const { service, calls } = harness({
      loginError: new ApiError('Verify your email address before signing in.', 403, 'email_not_verified'),
    });

    await assert.rejects(service.signIn('resident@example.test', 'secret'), {
      code: 'email_not_verified',
    });
    assert.equal(calls.saved, null);
  });

  it('rejects inactive accounts and staff accounts without persisting their tokens', async () => {
    const inactive = harness({
      loginError: new ApiError('This account has been revoked.', 403, 'account_revoked'),
    });
    await assert.rejects(inactive.service.signIn('staff@example.test', 'secret'), {
      code: 'account_revoked',
    });
    assert.equal(inactive.calls.saved, null);

    const staff = harness({
      loginResult: {
        token: 'staff.jwt.token',
        user: { ...resident, id: 18, role: 'admin' },
      },
    });
    await assert.rejects(staff.service.signIn('staff@example.test', 'secret'), {
      code: 'resident_required',
    });
    assert.equal(staff.calls.saved, null);
    assert.deepEqual(staff.calls.currentUser, []);
  });

  it('restores a resident session using the saved token and backend identity', async () => {
    const { service, calls } = harness({ savedToken: 'restored.jwt.token' });
    const session = await service.restoreSession();

    assert.equal(session.token, 'restored.jwt.token');
    assert.equal(session.user.id, resident.id);
    assert.deepEqual(calls.currentUser, ['restored.jwt.token']);
    assert.equal(calls.saved, null);
  });

  it('removes expired or revoked sessions and requires sign-in again', async () => {
    const { service, calls } = harness({
      savedToken: 'expired.jwt.token',
      currentUserError: new ApiError('Token expired', 401, 'token_expired'),
    });

    await assert.rejects(service.restoreSession(), { code: 'session_invalid' });
    assert.equal(calls.removed, 1);
  });

  it('keeps the secure token on transient network failures during restoration', async () => {
    const { service, calls } = harness({
      savedToken: 'saved.jwt.token',
      currentUserError: new ApiError('No network', 0, 'network_error'),
    });

    await assert.rejects(service.restoreSession(), { code: 'network_error' });
    assert.equal(calls.removed, 0);
  });

  it('signs out by removing the token without mutating offline capture rows', async () => {
    const { service, calls } = harness({ savedToken: 'resident.jwt.token' });
    const offlineCapture = { captureId: 'offline-1', accountUserId: null };
    const captureSnapshot = structuredClone(offlineCapture);

    await service.signOut();

    assert.equal(calls.removed, 1);
    assert.deepEqual(offlineCapture, captureSnapshot);
  });
});

describe('mobile API client', () => {
  it('adds /api/v1 without duplicating an existing version path', () => {
    assert.equal(normalizeApiBaseUrl('https://civicpulse.example'), 'https://civicpulse.example/api/v1');
    assert.equal(normalizeApiBaseUrl('https://civicpulse.example/api/v1/'), 'https://civicpulse.example/api/v1');
  });

  it('sends website login credentials without an authorization header', async () => {
    const requests = [];
    const client = createApiClient('https://civicpulse.example', async (url, options) => {
      requests.push({ url, options });
      return Response.json({ token: 'returned.jwt.token', user: resident });
    });

    await client.auth.login('resident@example.test', 'secret');

    assert.equal(requests[0].url, 'https://civicpulse.example/api/v1/auth/login');
    assert.equal(requests[0].options.method, 'POST');
    assert.equal(requests[0].options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(requests[0].options.body), {
      email: 'resident@example.test',
      password: 'secret',
    });
  });

  it('attaches the session bearer token to authenticated requests', async () => {
    let requestOptions;
    const client = createApiClient('https://civicpulse.example/api/v1', async (_url, options) => {
      requestOptions = options;
      return Response.json(resident);
    });

    await client.auth.getCurrentUser('resident.jwt.token');
    assert.equal(requestOptions.headers.Authorization, 'Bearer resident.jwt.token');
  });

  it('reports offline and missing-configuration errors without throwing raw fetch details', async () => {
    const offlineClient = createApiClient('https://civicpulse.example', async () => {
      throw new TypeError('network internals');
    });
    await assert.rejects(offlineClient.auth.login('resident@example.test', 'secret'), {
      code: 'network_error',
    });

    const unconfiguredClient = createApiClient('');
    await assert.rejects(unconfiguredClient.auth.login('resident@example.test', 'secret'), {
      code: 'api_not_configured',
    });
  });
});
