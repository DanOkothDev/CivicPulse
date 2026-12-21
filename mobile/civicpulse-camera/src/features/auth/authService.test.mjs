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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function concurrentHarness({ savedToken = null, login, getCurrentUser }) {
  const state = { token: savedToken };
  const calls = { login: [], currentUser: [], saved: [], removed: 0 };
  const api = {
    async login(...args) {
      calls.login.push(args);
      return login(...args);
    },
    async getCurrentUser(token) {
      calls.currentUser.push(token);
      return getCurrentUser(token);
    },
  };
  const tokenStorage = {
    async get() { return state.token; },
    async set(token) {
      calls.saved.push(token);
      state.token = token;
    },
    async remove() {
      calls.removed += 1;
      state.token = null;
    },
  };
  return { service: new AuthService(api, tokenStorage), calls, state };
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

  it('does not let an older restoration replace a newer sign-in session', async () => {
    const oldValidation = deferred();
    const oldValidationStarted = deferred();
    const { service, state } = concurrentHarness({
      savedToken: 'old.jwt.token',
      login: async () => ({ token: 'new.jwt.token', user: resident }),
      getCurrentUser: (token) => {
        if (token === 'old.jwt.token') {
          oldValidationStarted.resolve();
          return oldValidation.promise;
        }
        return Promise.resolve(resident);
      },
    });

    const restoration = service.restoreSession();
    await oldValidationStarted.promise;
    const signedIn = await service.signIn('resident@example.test', 'secret');
    oldValidation.resolve(resident);

    assert.equal(signedIn.token, 'new.jwt.token');
    assert.equal((await restoration)?.token, 'new.jwt.token');
    assert.equal(state.token, 'new.jwt.token');
  });

  it('does not remove a newer sign-in token when an older restoration receives 401', async () => {
    const oldValidation = deferred();
    const oldValidationStarted = deferred();
    const { service, calls, state } = concurrentHarness({
      savedToken: 'old.jwt.token',
      login: async () => ({ token: 'new.jwt.token', user: resident }),
      getCurrentUser: (token) => {
        if (token === 'old.jwt.token') {
          oldValidationStarted.resolve();
          return oldValidation.promise;
        }
        return Promise.resolve(resident);
      },
    });

    const restoration = service.restoreSession();
    await oldValidationStarted.promise;
    await service.signIn('resident@example.test', 'secret');
    oldValidation.reject(new ApiError('Token expired', 401, 'token_expired'));

    assert.equal((await restoration)?.token, 'new.jwt.token');
    assert.equal(state.token, 'new.jwt.token');
    assert.equal(calls.removed, 0);
  });

  it('does not return a restored session after sign-out supersedes restoration', async () => {
    const validation = deferred();
    const validationStarted = deferred();
    const { service, calls, state } = concurrentHarness({
      savedToken: 'resident.jwt.token',
      login: async () => ({ token: 'unused.jwt.token', user: resident }),
      getCurrentUser: () => {
        validationStarted.resolve();
        return validation.promise;
      },
    });

    const restoration = service.restoreSession();
    await validationStarted.promise;
    await service.signOut();
    validation.resolve(resident);

    assert.equal(await restoration, null);
    assert.equal(state.token, null);
    assert.equal(calls.removed, 1);
  });

  it('lets the newest concurrent sign-in own the saved token', async () => {
    const firstLogin = deferred();
    const secondLogin = deferred();
    const { service, state } = concurrentHarness({
      login: (email) => (email === 'first@example.test' ? firstLogin.promise : secondLogin.promise),
      getCurrentUser: async () => resident,
    });

    const firstSignIn = service.signIn('first@example.test', 'secret');
    const secondSignIn = service.signIn('second@example.test', 'secret');
    secondLogin.resolve({ token: 'second.jwt.token', user: resident });
    await secondSignIn;
    firstLogin.resolve({ token: 'first.jwt.token', user: resident });

    await assert.rejects(firstSignIn, { code: 'operation_superseded' });
    assert.equal(state.token, 'second.jwt.token');
  });

  it('serializes sign-out behind an in-flight token save and rejects the stale sign-in', async () => {
    const tokenSave = deferred();
    const tokenSaveStarted = deferred();
    const state = { token: null };
    const api = {
      async login() {
        return { token: 'sign-in.jwt.token', user: resident };
      },
      async getCurrentUser() {
        return resident;
      },
    };
    const tokenStorage = {
      async get() { return state.token; },
      async set(token) {
        tokenSaveStarted.resolve();
        await tokenSave.promise;
        state.token = token;
      },
      async remove() { state.token = null; },
    };
    const service = new AuthService(api, tokenStorage);

    const signIn = service.signIn('resident@example.test', 'secret');
    await tokenSaveStarted.promise;
    const signOut = service.signOut();
    tokenSave.resolve();

    await assert.rejects(signIn, { code: 'operation_superseded' });
    await signOut;
    assert.equal(state.token, null);
  });

  it('does not restore the session when a refresh completes after sign-out', async () => {
    const refreshValidation = deferred();
    const refreshStarted = deferred();
    let validationCount = 0;
    const { service, state } = concurrentHarness({
      savedToken: 'resident.jwt.token',
      login: async () => ({ token: 'unused.jwt.token', user: resident }),
      getCurrentUser: () => {
        validationCount += 1;
        if (validationCount === 1) return Promise.resolve(resident);
        refreshStarted.resolve();
        return refreshValidation.promise;
      },
    });

    await service.restoreSession();
    const refresh = service.refreshSession('resident.jwt.token');
    await refreshStarted.promise;
    await service.signOut();
    refreshValidation.resolve(resident);

    await assert.rejects(refresh, { code: 'operation_superseded' });
    assert.equal(state.token, null);
  });

  it('does not record a refresh result after a different account signs in', async () => {
    const refreshValidation = deferred();
    const refreshStarted = deferred();
    const otherResident = { ...resident, id: 18, name: 'Another Resident' };
    let oldTokenValidations = 0;
    const { service, state } = concurrentHarness({
      savedToken: 'resident-a.jwt.token',
      login: async () => ({ token: 'resident-b.jwt.token', user: otherResident }),
      getCurrentUser: (token) => {
        if (token === 'resident-a.jwt.token') {
          oldTokenValidations += 1;
          if (oldTokenValidations === 1) return Promise.resolve(resident);
          refreshStarted.resolve();
          return refreshValidation.promise;
        }
        return Promise.resolve(otherResident);
      },
    });

    await service.restoreSession();
    const refresh = service.refreshSession('resident-a.jwt.token');
    await refreshStarted.promise;
    const signedIn = await service.signIn('other@example.test', 'secret');
    refreshValidation.resolve(resident);

    await assert.rejects(refresh, { code: 'operation_superseded' });
    assert.equal(signedIn.token, 'resident-b.jwt.token');
    assert.equal(state.token, 'resident-b.jwt.token');
    assert.equal((await service.refreshSession('resident-b.jwt.token')).user.id, otherResident.id);
  });

  it('refreshes the currently authenticated session normally', async () => {
    const refreshedResident = { ...resident, name: 'Updated Resident' };
    let validationCount = 0;
    const { service } = concurrentHarness({
      savedToken: 'resident.jwt.token',
      login: async () => ({ token: 'unused.jwt.token', user: resident }),
      getCurrentUser: () => {
        validationCount += 1;
        return Promise.resolve(validationCount === 1 ? resident : refreshedResident);
      },
    });

    await service.restoreSession();
    const refreshed = await service.refreshSession('resident.jwt.token');

    assert.equal(refreshed.token, 'resident.jwt.token');
    assert.equal(refreshed.user.name, 'Updated Resident');
  });

  it('does not let an older failed refresh remove a token after a newer refresh succeeds', async () => {
    const failedValidation = deferred();
    const failedValidationStarted = deferred();
    let validationCount = 0;
    const { service, calls, state } = concurrentHarness({
      savedToken: 'resident.jwt.token',
      login: async () => ({ token: 'unused.jwt.token', user: resident }),
      getCurrentUser: () => {
        validationCount += 1;
        if (validationCount === 1) return Promise.resolve(resident);
        if (validationCount === 2) {
          failedValidationStarted.resolve();
          return failedValidation.promise;
        }
        return Promise.resolve(resident);
      },
    });

    await service.restoreSession();
    const failedRefresh = service.refreshSession('resident.jwt.token');
    await failedValidationStarted.promise;
    const successfulRefresh = await service.refreshSession('resident.jwt.token');
    failedValidation.reject(new ApiError('Token expired', 401, 'token_expired'));

    assert.equal(successfulRefresh.token, 'resident.jwt.token');
    await assert.rejects(failedRefresh, { code: 'operation_superseded' });
    assert.equal(state.token, 'resident.jwt.token');
    assert.equal(calls.removed, 0);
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
