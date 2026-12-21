import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../../services/apiClient.ts';
import { CaptureSyncService } from './captureSyncService.ts';

const sessionA = {
  token: 'resident-a.jwt',
  user: {
    id: 12,
    name: 'Resident A',
    email: 'a@example.test',
    role: 'resident',
    is_active: true,
    must_change_password: false,
  },
};

const sessionB = {
  token: 'resident-b.jwt',
  user: {
    id: 19,
    name: 'Resident B',
    email: 'b@example.test',
    role: 'resident',
    is_active: true,
    must_change_password: false,
  },
};

function capture(id, owner, syncStatus = 'pending', overrides = {}) {
  return {
    captureId: id,
    capturedAt: '2026-12-19T10:00:00.000Z',
    latitude: -1.2864,
    longitude: 36.8172,
    accuracy: 3,
    locationStatus: 'available',
    photoUri: `file:///private/captures/${id}.jpg`,
    syncStatus,
    accountUserId: owner,
    uploadAttemptCount: 0,
    uploadStartedAt: null,
    lastSyncError: null,
    draftId: null,
    draftExpiresAt: null,
    ...overrides,
  };
}

function successfulResponse(captureId) {
  return {
    capture_id: captureId,
    captured_at: '2026-12-19T10:00:00.000Z',
    latitude: -1.2864,
    longitude: 36.8172,
    accuracy: 3,
    created_at: '2026-12-20T10:00:00.000Z',
    draft_id: 73,
    draft_expires_at: '2026-12-22T10:00:00.000Z',
  };
}

class FakeStorage {
  constructor(rows = [], failDraftMetadataPersistence = false) {
    this.rows = rows.map((row) => ({ ...row }));
    this.initializeCalls = 0;
    this.recoveryCalls = [];
    this.failDraftMetadataPersistence = failDraftMetadataPersistence;
    this.uploadMetadataCalls = [];
  }

  async initialize() {
    this.initializeCalls += 1;
  }

  async getPendingCaptures(accountUserId) {
    return this.rows
      .filter((row) => row.accountUserId === accountUserId && row.syncStatus === 'pending')
      .map((row) => ({ ...row }));
  }

  async claimPendingCapture(captureId, accountUserId, uploadStartedAt) {
    const row = this.rows.find((candidate) => (
      candidate.captureId === captureId
      && candidate.accountUserId === accountUserId
      && candidate.syncStatus === 'pending'
    ));
    if (!row) return null;
    row.syncStatus = 'uploading';
    row.uploadStartedAt = uploadStartedAt;
    row.uploadAttemptCount += 1;
    row.lastSyncError = null;
    return { ...row };
  }

  async markCaptureUploaded(captureId, accountUserId, draftId, draftExpiresAt) {
    this.uploadMetadataCalls.push({ captureId, accountUserId, draftId, draftExpiresAt });
    if (this.failDraftMetadataPersistence) return false;
    const row = this.rows.find((candidate) => (
      candidate.captureId === captureId
      && candidate.accountUserId === accountUserId
      && candidate.syncStatus === 'uploading'
    ));
    if (!row) return false;
    row.syncStatus = 'uploaded';
    row.uploadStartedAt = null;
    row.lastSyncError = null;
    row.draftId = draftId;
    row.draftExpiresAt = draftExpiresAt;
    return true;
  }

  async returnCaptureToPending(captureId, accountUserId, error) {
    const row = this.rows.find((candidate) => (
      candidate.captureId === captureId
      && candidate.accountUserId === accountUserId
      && candidate.syncStatus === 'uploading'
    ));
    if (!row) return false;
    row.syncStatus = 'pending';
    row.uploadStartedAt = null;
    row.lastSyncError = error;
    return true;
  }

  async markCaptureFailed(captureId, accountUserId, error) {
    const row = this.rows.find((candidate) => (
      candidate.captureId === captureId
      && candidate.accountUserId === accountUserId
      && candidate.syncStatus === 'uploading'
    ));
    if (!row) return false;
    row.syncStatus = 'failed';
    row.uploadStartedAt = null;
    row.lastSyncError = error;
    return true;
  }

  async recoverInterruptedUploads(accountUserId, staleBefore) {
    this.recoveryCalls.push({ accountUserId, staleBefore });
    let recovered = 0;
    for (const row of this.rows) {
      if (row.accountUserId === accountUserId
        && row.syncStatus === 'uploading'
        && (row.uploadStartedAt === null || row.uploadStartedAt < staleBefore)) {
        row.syncStatus = 'pending';
        row.uploadStartedAt = null;
        row.lastSyncError = 'Upload was interrupted and is available to retry.';
        recovered += 1;
      }
    }
    return recovered;
  }

  async retryFailedCapture(captureId, accountUserId) {
    const row = this.rows.find((candidate) => (
      candidate.captureId === captureId
      && candidate.accountUserId === accountUserId
      && candidate.syncStatus === 'failed'
    ));
    if (!row) return false;
    row.syncStatus = 'pending';
    row.lastSyncError = null;
    row.uploadStartedAt = null;
    return true;
  }

  async retryFailedCaptures(accountUserId) {
    let retried = 0;
    for (const row of this.rows) {
      if (row.accountUserId === accountUserId && row.syncStatus === 'failed') {
        row.syncStatus = 'pending';
        row.lastSyncError = null;
        row.uploadStartedAt = null;
        retried += 1;
      }
    }
    return retried;
  }

  async getCaptureSyncSummary(accountUserId) {
    const owned = this.rows.filter((row) => row.accountUserId === accountUserId);
    return {
      pendingCount: owned.filter((row) => row.syncStatus === 'pending').length,
      uploadingCount: owned.filter((row) => row.syncStatus === 'uploading').length,
      uploadedCount: owned.filter((row) => row.syncStatus === 'uploaded').length,
      failedCount: owned.filter((row) => row.syncStatus === 'failed').length,
    };
  }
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

function harness({
  rows = [],
  upload,
  networkState,
  validateSession,
  onSessionValidated = () => {},
  onSessionInvalid = () => {},
  failDraftMetadataPersistence = false,
} = {}) {
  const storage = new FakeStorage(rows, failDraftMetadataPersistence);
  const uploads = [];
  const networkListeners = new Set();
  const appStateListeners = new Set();
  let currentNetworkState = networkState ?? { isConnected: true, isInternetReachable: true };
  const api = {
    async uploadCapture(token, payload) {
      uploads.push({ token, payload });
      if (upload) return upload(token, payload);
      return successfulResponse(payload.captureId);
    },
  };
  const service = new CaptureSyncService({
    storage,
    api,
    network: {
      async getNetworkStateAsync() { return currentNetworkState; },
      addNetworkStateListener(listener) {
        networkListeners.add(listener);
        return { remove: () => networkListeners.delete(listener) };
      },
    },
    appState: {
      addEventListener(_event, listener) {
        appStateListeners.add(listener);
        return { remove: () => appStateListeners.delete(listener) };
      },
    },
    now: () => new Date('2026-12-20T10:00:00.000Z'),
  });
  const callbacks = {
    validateSession: validateSession ?? (async (session) => session),
    onSessionValidated,
    onSessionInvalid(message) {
      callbacks.invalidCalls = (callbacks.invalidCalls ?? 0) + 1;
      callbacks.invalidMessage = message;
      onSessionInvalid(message);
    },
    onSessionValidationError(message) { callbacks.validationError = message; },
  };
  service.start(callbacks);

  return {
    service,
    storage,
    uploads,
    callbacks,
    networkListeners,
    appStateListeners,
    setNetworkState(state) { currentNetworkState = state; },
  };
}

describe('capture synchronization service', () => {
  it('uploads owned pending captures and retains local metadata and photo URIs', async (t) => {
    const original = capture('offline-a', 12);
    const { service, storage, uploads } = harness({
      rows: [original, capture('offline-b', null), capture('other', 19)],
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const result = await service.synchronizeNow();

    assert.equal(result.uploadedCount, 1);
    assert.equal(result.remainingCount, 0);
    assert.deepEqual(uploads.map((call) => call.payload.captureId), ['offline-a']);
    assert.equal(uploads[0].token, sessionA.token);
    assert.equal(uploads[0].payload.photoUri, original.photoUri);
    assert.equal(storage.rows[0].syncStatus, 'uploaded');
    assert.equal(storage.rows[0].draftId, 73);
    assert.equal(storage.rows[0].draftExpiresAt, '2026-12-22T10:00:00.000Z');
    assert.deepEqual(storage.uploadMetadataCalls, [{
      captureId: 'offline-a',
      accountUserId: 12,
      draftId: 73,
      draftExpiresAt: '2026-12-22T10:00:00.000Z',
    }]);
    assert.equal(storage.rows[0].photoUri, original.photoUri);
    assert.equal(storage.rows[0].capturedAt, original.capturedAt);
    assert.equal(storage.rows[1].syncStatus, 'pending');
    assert.equal(storage.rows[2].syncStatus, 'pending');
  });

  it('uses the same successful path for idempotent backend responses', async (t) => {
    const { service, storage, uploads } = harness({
      rows: [capture('already-created', 12)],
      upload: async (_token, payload) => successfulResponse(payload.captureId),
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await service.synchronizeNow();

    assert.equal(uploads.length, 1);
    assert.equal(storage.rows[0].syncStatus, 'uploaded');
  });

  it('leaves network failures retryable and succeeds on an explicit retry', async (t) => {
    let attempts = 0;
    const { service, storage } = harness({
      rows: [capture('retry-network', 12)],
      upload: async (_token, payload) => {
        attempts += 1;
        if (attempts === 1) throw new ApiError('Offline', 0, 'network_error');
        return successfulResponse(payload.captureId);
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const first = await service.synchronizeNow();
    assert.equal(first.uploadedCount, 0);
    assert.equal(storage.rows[0].syncStatus, 'pending');
    assert.equal(storage.rows[0].lastSyncError, 'Offline');

    const retried = await service.synchronizeNow();
    assert.equal(retried.uploadedCount, 1);
    assert.equal(storage.rows[0].syncStatus, 'uploaded');
  });

  it('keeps 429 and 5xx responses pending for a controlled retry', async (t) => {
    for (const status of [429, 503]) {
      const { service, storage } = harness({
        rows: [capture(`retry-${status}`, 12)],
        upload: async () => {
          throw new ApiError(`HTTP ${status}`, status, 'request_failed');
        },
      });
      t.after(() => service.stop());
      service.setSession(sessionA);
      await service.synchronizeNow();
      assert.equal(storage.rows[0].syncStatus, 'pending');
    }
  });

  it('returns captures to pending on authentication failure and ends the session when revoked', async (t) => {
    const { service, storage, callbacks } = harness({
      rows: [capture('auth-expired', 12)],
      upload: async () => {
        throw new ApiError('Expired', 401, 'token_expired');
      },
      validateSession: async () => {
        const error = new Error('Session expired');
        error.code = 'session_invalid';
        throw error;
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await service.synchronizeNow();

    assert.equal(storage.rows[0].syncStatus, 'pending');
    assert.equal(service.getSnapshot().accountUserId, null);
    assert.match(callbacks.invalidMessage, /Session expired/);
    assert.equal(callbacks.invalidCalls, 1);
  });

  it('marks permanent validation failures and continues with the next capture', async (t) => {
    const { service, storage, uploads } = harness({
      rows: [capture('invalid-photo', 12), capture('valid-photo', 12)],
      upload: async (_token, payload) => {
        if (payload.captureId === 'invalid-photo') {
          throw new ApiError('Upload a JPEG or PNG image', 422, 'validation_error');
        }
        return successfulResponse(payload.captureId);
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const result = await service.synchronizeNow();

    assert.equal(storage.rows[0].syncStatus, 'failed');
    assert.equal(storage.rows[1].syncStatus, 'uploaded');
    assert.equal(uploads.length, 2);
    assert.equal(result.failedCount, 1);
    assert.equal(result.errors[0].retryable, false);
  });

  it('does not mark malformed or mismatched server responses as uploaded', async (t) => {
    const { service, storage } = harness({
      rows: [capture('wrong-id', 12)],
      upload: async () => successfulResponse('different-id'),
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const result = await service.synchronizeNow();

    assert.equal(storage.rows[0].syncStatus, 'pending');
    assert.equal(result.errors[0].retryable, true);
  });

  it('does not mark a capture uploaded when draft metadata persistence fails', async (t) => {
    const original = capture('metadata-write-failed', 12);
    const { service, storage } = harness({
      rows: [original],
      failDraftMetadataPersistence: true,
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const result = await service.synchronizeNow();

    assert.equal(storage.rows[0].syncStatus, 'uploading');
    assert.equal(storage.rows[0].draftId, null);
    assert.equal(storage.rows[0].draftExpiresAt, null);
    assert.equal(storage.rows[0].photoUri, original.photoUri);
    assert.equal(result.uploadedCount, 0);
    assert.equal(result.errors[0].retryable, true);
  });

  it('keeps an upload retryable when SQLite throws persisting draft metadata', async (t) => {
    const original = capture('metadata-sqlite-exception', 12);
    const { service, storage } = harness({ rows: [original] });
    t.after(() => service.stop());
    storage.markCaptureUploaded = async () => {
      throw new Error('SQLITE_BUSY: database is locked');
    };

    service.setSession(sessionA);
    const result = await service.synchronizeNow();

    assert.equal(storage.rows[0].syncStatus, 'uploading');
    assert.equal(storage.rows[0].draftId, null);
    assert.equal(storage.rows[0].draftExpiresAt, null);
    assert.equal(storage.rows[0].photoUri, original.photoUri);
    assert.equal(result.uploadedCount, 0);
    assert.equal(service.getSnapshot().uploadedCount, 0);
    assert.equal(result.errors[0].retryable, true);
    assert.match(result.errors[0].message, /SQLITE_BUSY/);
  });

  it('coalesces concurrent synchronization triggers into one upload worker', async (t) => {
    const uploadGate = deferred();
    const { service, uploads } = harness({
      rows: [capture('one-worker', 12)],
      upload: async () => uploadGate.promise,
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const first = service.synchronizeNow();
    const second = service.synchronizeNow();
    const third = service.synchronizeNow();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(uploads.length, 1);
    uploadGate.resolve(successfulResponse('one-worker'));
    await Promise.all([first, second, third]);
    assert.equal(uploads.length, 1);
  });

  it('stops using the old account after an in-flight upload finishes', async (t) => {
    const firstUpload = deferred();
    const rows = [
      capture('a-first', 12),
      capture('a-next', 12),
      capture('b-capture', 19),
    ];
    const { service, uploads, storage } = harness({
      rows,
      upload: async (token, payload) => {
        if (payload.captureId === 'a-first') return firstUpload.promise;
        return successfulResponse(payload.captureId);
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    const accountARun = service.synchronizeNow();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(uploads.length, 1);
    service.setSession(sessionB);
    firstUpload.resolve(successfulResponse('a-first'));
    await accountARun;
    await service.synchronizeNow();

    assert.deepEqual(uploads.map(({ token, payload }) => [token, payload.captureId]), [
      [sessionA.token, 'a-first'],
      [sessionB.token, 'b-capture'],
    ]);
    assert.equal(storage.rows.find((row) => row.captureId === 'a-first').syncStatus, 'uploaded');
    assert.equal(storage.rows.find((row) => row.captureId === 'a-next').syncStatus, 'pending');
    assert.equal(storage.rows.find((row) => row.captureId === 'b-capture').syncStatus, 'uploaded');
  });

  it('retries failed captures only after an explicit request', async (t) => {
    const { service, storage, uploads } = harness({
      rows: [capture('manual-retry', 12, 'failed', { lastSyncError: 'Validation failed' })],
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await service.synchronizeNow();
    assert.equal(uploads.length, 0);
    assert.equal(storage.rows[0].syncStatus, 'failed');

    await service.retryFailedCapture('manual-retry');
    assert.equal(uploads.length, 1);
    assert.equal(storage.rows[0].syncStatus, 'uploaded');
  });

  it('recovers stale uploads on sync triggers without resetting recent uploads', async (t) => {
    const { service, storage, uploads } = harness({
      rows: [
        capture('stale', 12, 'uploading', { uploadStartedAt: '2026-12-20T09:00:00.000Z' }),
        capture('recent', 12, 'uploading', { uploadStartedAt: '2026-12-20T09:59:00.000Z' }),
      ],
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await service.synchronizeNow();
    await service.synchronizeNow();

    assert.equal(storage.recoveryCalls.length, 2);
    assert.equal(storage.rows[0].syncStatus, 'uploaded');
    assert.equal(storage.rows[1].syncStatus, 'uploading');
    assert.deepEqual(uploads.map((call) => call.payload.captureId), ['stale']);
  });

  it('waits for network connectivity and triggers synchronization when it returns', async (t) => {
    const { service, uploads, networkListeners, setNetworkState } = harness({
      rows: [capture('comes-online', 12)],
      networkState: { isConnected: false, isInternetReachable: false },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await service.synchronizeNow();
    assert.equal(uploads.length, 0);

    setNetworkState({ isConnected: true, isInternetReachable: true });
    for (const listener of networkListeners) listener({ isConnected: true, isInternetReachable: true });
    await service.synchronizeNow();
    assert.equal(uploads.length, 1);
  });

  it('revalidates the session on foreground before synchronizing', async (t) => {
    let validations = 0;
    const { service, appStateListeners, uploads } = harness({
      rows: [capture('foreground', 12)],
      validateSession: async (current) => {
        validations += 1;
        return current;
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await service.synchronizeNow();
    for (const listener of appStateListeners) listener('active');
    await service.synchronizeNow();

    assert.equal(validations, 1);
    assert.equal(uploads.length, 1);
  });

  it('coalesces foreground validation and keeps synchronization serialized', async (t) => {
    const validationGate = deferred();
    const uploadGate = deferred();
    let validations = 0;
    const { service, appStateListeners, uploads } = harness({
      rows: [capture('coalesced-foreground', 12)],
      upload: async () => uploadGate.promise,
      validateSession: async () => {
        validations += 1;
        return validationGate.promise;
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await new Promise((resolve) => setImmediate(resolve));
    for (const listener of appStateListeners) {
      listener('active');
      listener('active');
      listener('active');
    }
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(validations, 1);
    assert.equal(uploads.length, 1);

    validationGate.resolve(sessionA);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(uploads.length, 1);

    uploadGate.resolve(successfulResponse('coalesced-foreground'));
    await service.synchronizeNow();
    assert.equal(uploads.length, 1);
  });

  it('does not apply an old account validation after switching sessions', async (t) => {
    const oldValidationGate = deferred();
    const validatedSessions = [];
    const { service, appStateListeners } = harness({
      validateSession: async (current) => (
        current.user.id === sessionA.user.id
          ? oldValidationGate.promise
          : sessionB
      ),
      onSessionValidated(session) {
        validatedSessions.push(session);
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    for (const listener of appStateListeners) listener('active');
    await new Promise((resolve) => setImmediate(resolve));

    service.setSession(sessionB);
    for (const listener of appStateListeners) listener('active');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(validatedSessions, [sessionB]);

    oldValidationGate.resolve(sessionA);
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(validatedSessions, [sessionB]);
    assert.equal(service.getSnapshot().accountUserId, sessionB.user.id);
  });

  it('allows a new foreground validation after a previous validation fails', async (t) => {
    let validations = 0;
    const { service, appStateListeners, callbacks } = harness({
      validateSession: async (current) => {
        validations += 1;
        if (validations === 1) throw new Error('Temporary validation failure');
        return current;
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    for (const listener of appStateListeners) listener('active');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(validations, 1);
    assert.match(callbacks.validationError, /Temporary validation failure/);

    for (const listener of appStateListeners) listener('active');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(validations, 2);
  });

  it('shares pending foreground validation with an upload authentication error', async (t) => {
    const validationGate = deferred();
    const uploadGate = deferred();
    let validations = 0;
    let validatedCallbacks = 0;
    const { service, appStateListeners, uploads, callbacks } = harness({
      rows: [capture('auth-during-validation', 12)],
      upload: async () => uploadGate.promise,
      validateSession: async () => {
        validations += 1;
        return validationGate.promise;
      },
      onSessionValidated() {
        validatedCallbacks += 1;
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(uploads.length, 1);

    for (const listener of appStateListeners) listener('active');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(validations, 1);

    uploadGate.reject(new ApiError('Expired', 401, 'token_expired'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(validations, 1);

    validationGate.resolve(sessionA);
    await service.synchronizeNow();

    assert.equal(validations, 1);
    assert.equal(validatedCallbacks, 1);
    assert.match(callbacks.validationError, /Expired/);
    assert.equal(service.getSnapshot().accountUserId, sessionA.user.id);
    assert.equal(callbacks.invalidCalls ?? 0, 0);
    assert.equal(uploads.length, 1);
  });

  it('does not apply a shared old-session validation after an account switch', async (t) => {
    const validationGate = deferred();
    const uploadGate = deferred();
    const validatedSessions = [];
    let validations = 0;
    const { service, appStateListeners, callbacks } = harness({
      rows: [capture('old-account-auth-error', 12)],
      upload: async () => uploadGate.promise,
      validateSession: async () => {
        validations += 1;
        return validationGate.promise;
      },
      onSessionValidated(session) {
        validatedSessions.push(session);
      },
    });
    t.after(() => service.stop());

    service.setSession(sessionA);
    await new Promise((resolve) => setImmediate(resolve));
    for (const listener of appStateListeners) listener('active');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(validatedSessions.length, 0);

    uploadGate.reject(new ApiError('Expired', 401, 'token_expired'));
    await new Promise((resolve) => setImmediate(resolve));
    service.setSession(sessionB);
    validationGate.resolve(sessionA);
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(validatedSessions, []);
    assert.equal(validations, 1);
    assert.equal(service.getSnapshot().accountUserId, sessionB.user.id);
    assert.equal(callbacks.invalidCalls ?? 0, 0);
  });
});
