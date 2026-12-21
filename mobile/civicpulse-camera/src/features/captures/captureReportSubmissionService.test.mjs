import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../../services/apiClient.ts';
import {
  CaptureReportSubmissionService,
  CaptureSubmissionReceiptError,
  getCaptureSubmissionEligibility,
} from './captureReportSubmissionService.ts';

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
  ...sessionA,
  token: 'resident-b.jwt',
  user: { ...sessionA.user, id: 19, email: 'b@example.test' },
};

const fields = {
  category_id: 7,
  description: 'Broken streetlight.',
  address: 'Parklands Road',
  landmark: 'Near the clinic',
};

function capture(overrides = {}) {
  return {
    captureId: 'original-capture',
    capturedAt: '2026-12-19T10:00:00.000Z',
    latitude: -1.2864,
    longitude: 36.8172,
    accuracy: 3,
    locationStatus: 'available',
    photoUri: 'file:///private/captures/original-capture.jpg',
    syncStatus: 'uploaded',
    accountUserId: 12,
    uploadAttemptCount: 1,
    uploadStartedAt: null,
    lastSyncError: null,
    draftId: 73,
    draftExpiresAt: '2026-12-22T10:00:00.000Z',
    reportId: null,
    reportStatus: null,
    ...overrides,
  };
}

function report(overrides = {}) {
  return { id: 126, status: 'reported', created_by: 12, ...overrides };
}

function createHarness({
  row = capture(),
  submitDraft,
  markCaptureSubmitted,
  deletePhotoAfterSubmission,
  getCapture,
  isSessionCurrent,
} = {}) {
  const calls = [];
  let currentSession = sessionA;
  const storage = {
    async getCapture(captureId, accountUserId) {
      calls.push(['getCapture', captureId, accountUserId]);
      if (getCapture) return getCapture(captureId, accountUserId);
      return row.accountUserId === accountUserId ? { ...row } : null;
    },
    async markCaptureSubmitted(...args) {
      calls.push(['markCaptureSubmitted', ...args]);
      if (markCaptureSubmitted) return markCaptureSubmitted(...args);
      row.reportId = args[3];
      row.reportStatus = args[4];
      return true;
    },
    async deletePhotoAfterSubmission(...args) {
      calls.push(['deletePhotoAfterSubmission', ...args]);
      if (deletePhotoAfterSubmission) return deletePhotoAfterSubmission(...args);
      return true;
    },
  };
  const api = {
    async submitDraft(...args) {
      calls.push(['submitDraft', ...args]);
      return submitDraft ? submitDraft(...args) : report();
    },
  };
  const service = new CaptureReportSubmissionService({
    storage,
    api,
    isSessionCurrent: isSessionCurrent ?? ((session) => (
      currentSession.user.id === session.user.id && currentSession.token === session.token
    )),
    now: () => new Date('2026-12-20T10:00:00.000Z'),
  });
  return {
    service,
    calls,
    row,
    setCurrentSession(session) { currentSession = session; },
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

describe('capture report submission service', () => {
  it('allows only owned, uploaded captures with a live draft and original coordinates', () => {
    const now = new Date('2026-12-20T10:00:00.000Z');
    assert.deepEqual(getCaptureSubmissionEligibility(capture(), 12, now), { eligible: true });

    const ineligible = [
      [capture({ accountUserId: 19 }), 12, 'capture_not_owned'],
      [capture({ syncStatus: 'pending' }), 12, 'not_uploaded'],
      [capture({ draftId: null }), 12, 'draft_unavailable'],
      [capture({ draftExpiresAt: '2026-12-20T10:00:00.000Z' }), 12, 'draft_expired'],
      [capture({ latitude: null, longitude: null }), 12, 'location_unavailable'],
      [capture({ reportId: 126, reportStatus: 'reported' }), 12, 'already_submitted'],
      [capture(), null, 'sign_in_required'],
    ];
    for (const [savedCapture, accountUserId, reason] of ineligible) {
      assert.deepEqual(
        getCaptureSubmissionEligibility(savedCapture, accountUserId, now),
        { eligible: false, reason },
      );
    }
  });

  it('submits using the stored draft and original coordinates, persists the receipt, then deletes only the photo', async () => {
    const { service, calls, row } = createHarness();
    const result = await service.submitCapture(sessionA, row.captureId, fields);

    assert.deepEqual(calls.map(([name]) => name), [
      'getCapture',
      'submitDraft',
      'markCaptureSubmitted',
      'deletePhotoAfterSubmission',
    ]);
    assert.equal(calls[1][1], sessionA.token);
    assert.equal(calls[1][2], 73);
    assert.deepEqual(calls[1][3], {
      ...fields,
      lat: -1.2864,
      lon: 36.8172,
    });
    assert.deepEqual(calls[2].slice(1), ['original-capture', 12, 73, 126, 'reported']);
    assert.deepEqual(calls[3].slice(1), ['original-capture', 12, 126]);
    assert.equal(row.reportId, 126);
    assert.equal(row.reportStatus, 'reported');
    assert.equal(row.photoUri, 'file:///private/captures/original-capture.jpg');
    assert.deepEqual(result, {
      reportId: 126,
      reportStatus: 'reported',
      alreadySubmitted: false,
      photoDeleted: true,
      photoCleanupError: null,
    });
  });

  it('returns an existing report receipt without resubmitting or deleting the photo', async () => {
    const savedCapture = capture({ reportId: 126, reportStatus: 'under_review' });
    const existingReceipt = {
      reportId: savedCapture.reportId,
      reportStatus: savedCapture.reportStatus,
    };
    const { service, calls, row } = createHarness({ row: savedCapture });

    const result = await service.submitCapture(sessionA, row.captureId, fields);

    assert.deepEqual(result, {
      ...existingReceipt,
      alreadySubmitted: true,
      photoDeleted: false,
      photoCleanupError: null,
    });
    assert.deepEqual(
      { reportId: row.reportId, reportStatus: row.reportStatus },
      existingReceipt,
    );
    assert.equal(calls.some(([name]) => name === 'submitDraft'), false);
    assert.equal(calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
  });

  it('preserves the photo and writes no receipt after network, server, validation, or expiry failures', async () => {
    for (const failure of [
      new ApiError('Offline', 0, 'network_error'),
      new ApiError('Unavailable', 503, 'server_error'),
      new ApiError('Invalid category', 422, 'validation_error'),
      new ApiError('Draft expired', 410, 'draft_expired'),
    ]) {
      const { service, calls, row } = createHarness({
        submitDraft: async () => { throw failure; },
      });
      await assert.rejects(service.submitCapture(sessionA, row.captureId, fields), failure);
      assert.equal(calls.some(([name]) => name === 'markCaptureSubmitted'), false);
      assert.equal(calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
      assert.equal(row.photoUri, 'file:///private/captures/original-capture.jpg');
    }

    const expired = createHarness({
      row: capture({ draftExpiresAt: '2026-12-20T10:00:00.000Z' }),
    });
    await assert.rejects(
      expired.service.submitCapture(sessionA, expired.row.captureId, fields),
      { code: 'draft_expired' },
    );
    assert.equal(expired.calls.some(([name]) => name === 'submitDraft'), false);
    assert.equal(expired.row.photoUri, 'file:///private/captures/original-capture.jpg');
  });

  it('coalesces duplicate submissions while a request is in progress', async () => {
    const gate = deferred();
    const { service, calls, row } = createHarness({
      submitDraft: async () => gate.promise,
    });
    const first = service.submitCapture(sessionA, row.captureId, fields);
    const second = service.submitCapture(sessionA, row.captureId, fields);
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(calls.filter(([name]) => name === 'submitDraft').length, 1);
    gate.resolve(report());
    const [firstResult, secondResult] = await Promise.all([first, second]);
    assert.deepEqual(firstResult, secondResult);
    assert.equal(calls.filter(([name]) => name === 'deletePhotoAfterSubmission').length, 1);
  });

  it('prevents another resident from submitting this capture and stops stale requests before upload', async () => {
    const otherResident = createHarness();
    otherResident.setCurrentSession(sessionB);
    await assert.rejects(
      otherResident.service.submitCapture(sessionB, 'original-capture', fields),
      { code: 'capture_not_owned' },
    );
    assert.equal(otherResident.calls.some(([name]) => name === 'submitDraft'), false);

    const captureLoad = deferred();
    const switching = createHarness({
      getCapture: async () => captureLoad.promise,
    });
    const pending = switching.service.submitCapture(sessionA, 'original-capture', fields);
    switching.setCurrentSession(sessionB);
    captureLoad.resolve(capture());
    await assert.rejects(pending, { code: 'session_changed' });
    assert.equal(switching.calls.some(([name]) => name === 'submitDraft'), false);
    assert.equal(switching.calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
  });

  it('finishes an already-started request only against its original account record after switching', async () => {
    const gate = deferred();
    const { service, calls, row, setCurrentSession } = createHarness({
      submitDraft: async () => gate.promise,
    });
    const pending = service.submitCapture(sessionA, row.captureId, fields);
    await new Promise((resolve) => setImmediate(resolve));
    setCurrentSession(sessionB);
    gate.resolve(report());

    const result = await pending;
    assert.equal(result.reportId, 126);
    assert.deepEqual(calls[2].slice(1), ['original-capture', 12, 73, 126, 'reported']);
    assert.equal(calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
    assert.equal(row.reportId, 126);
    assert.equal(result.photoDeleted, false);
    assert.match(result.photoCleanupError, /session changed/i);
    assert.equal(row.photoUri, 'file:///private/captures/original-capture.jpg');
  });

  it('preserves the photo when the account changes after receipt persistence but before cleanup', async () => {
    const savedCapture = capture();
    let activeSession = sessionA;
    const { service, calls, row } = createHarness({
      row: savedCapture,
      isSessionCurrent: (session) => (
        activeSession.user.id === session.user.id && activeSession.token === session.token
      ),
      markCaptureSubmitted: async (_captureId, accountUserId, _draftId, reportId, reportStatus) => {
        assert.equal(accountUserId, sessionA.user.id);
        savedCapture.reportId = reportId;
        savedCapture.reportStatus = reportStatus;
        activeSession = sessionB;
        return true;
      },
    });

    const result = await service.submitCapture(sessionA, row.captureId, fields);

    assert.equal(savedCapture.reportId, 126);
    assert.equal(savedCapture.reportStatus, 'reported');
    assert.equal(calls.filter(([name]) => name === 'submitDraft').length, 1);
    assert.equal(calls.filter(([name]) => name === 'markCaptureSubmitted').length, 1);
    assert.equal(calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
    assert.equal(result.reportId, 126);
    assert.equal(result.reportStatus, 'reported');
    assert.equal(result.photoDeleted, false);
    assert.match(result.photoCleanupError, /session changed/i);
    assert.equal(savedCapture.photoUri, 'file:///private/captures/original-capture.jpg');
  });

  it('does not delete the photo when receipt persistence throws or returns false', async () => {
    for (const markCaptureSubmitted of [
      async () => { throw new Error('SQLITE_BUSY: database locked'); },
      async () => false,
    ]) {
      const { service, calls, row } = createHarness({ markCaptureSubmitted });
      await assert.rejects(
        service.submitCapture(sessionA, row.captureId, fields),
        CaptureSubmissionReceiptError,
      );
      assert.equal(calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
      assert.equal(row.photoUri, 'file:///private/captures/original-capture.jpg');
    }
  });

  it('reports cleanup failure without losing the saved report receipt', async () => {
    const { service, calls, row } = createHarness({
      deletePhotoAfterSubmission: async () => { throw new Error('File is busy'); },
    });
    const result = await service.submitCapture(sessionA, row.captureId, fields);

    assert.equal(row.reportId, 126);
    assert.equal(row.reportStatus, 'reported');
    assert.equal(row.photoUri, 'file:///private/captures/original-capture.jpg');
    assert.equal(result.photoDeleted, false);
    assert.match(result.photoCleanupError, /File is busy/);
    assert.equal(calls.findIndex(([name]) => name === 'deletePhotoAfterSubmission')
      > calls.findIndex(([name]) => name === 'markCaptureSubmitted'), true);
  });

  it('reports successful submission when photo cleanup returns false', async () => {
    const { service, calls, row } = createHarness({
      deletePhotoAfterSubmission: async () => false,
    });

    const result = await service.submitCapture(sessionA, row.captureId, fields);

    assert.deepEqual(result, {
      reportId: 126,
      reportStatus: 'reported',
      alreadySubmitted: false,
      photoDeleted: false,
      photoCleanupError: 'The report was saved, but the local photo could not be removed.',
    });
    assert.equal(row.reportId, 126);
    assert.equal(row.reportStatus, 'reported');
    assert.equal(calls.filter(([name]) => name === 'markCaptureSubmitted').length, 1);
    assert.equal(calls.filter(([name]) => name === 'deletePhotoAfterSubmission').length, 1);
  });

  it('rejects a response belonging to a different resident without saving or deleting', async () => {
    const { service, calls, row } = createHarness({
      submitDraft: async () => report({ created_by: 19 }),
    });
    await assert.rejects(
      service.submitCapture(sessionA, row.captureId, fields),
      { code: 'report_owner_mismatch' },
    );
    assert.equal(calls.some(([name]) => name === 'markCaptureSubmitted'), false);
    assert.equal(calls.some(([name]) => name === 'deletePhotoAfterSubmission'), false);
    assert.equal(row.photoUri, 'file:///private/captures/original-capture.jpg');
  });
});
