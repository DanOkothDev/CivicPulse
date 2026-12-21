import * as SQLite from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import type { CaptureMetadata } from '../camera/types';
import {
  claimUnboundCaptureRows,
  captureOwnerFilter,
  ensureCaptureOwnershipSchema,
} from './captureOwnership';
import {
  claimPendingCaptureRow,
  ensureCaptureSyncSchema,
  markCaptureFailedRow,
  markCaptureSubmittedRow,
  markCaptureUploadedRow,
  recoverStaleUploadRows,
  returnCaptureToPendingRow,
  retryFailedCaptureRows,
  selectPendingCaptureRows,
  type CaptureSyncRow,
  type CaptureSyncStatus,
} from './captureSyncStorage';

export type StoredCapture = Omit<CaptureMetadata, 'photoUri'> & {
  photoUri: string;
  syncStatus: CaptureSyncStatus;
  accountUserId: number | null;
  uploadAttemptCount: number;
  uploadStartedAt: string | null;
  lastSyncError: string | null;
  draftId: number | null;
  draftExpiresAt: string | null;
  reportId: number | null;
  reportStatus: string | null;
};

export type CaptureSyncSummary = {
  pendingCount: number;
  uploadingCount: number;
  uploadedCount: number;
  failedCount: number;
};

const DATABASE_NAME = 'civicpulse-captures.db';
const CAPTURE_DIRECTORY_NAME = 'captures';

type CaptureDatabaseRow = CaptureSyncRow;

let initializationPromise: Promise<SQLite.SQLiteDatabase> | null = null;
const savesInProgress = new Map<string, Promise<StoredCapture>>();

function initialize(): Promise<SQLite.SQLiteDatabase> {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      const captureDirectory = new Directory(Paths.document, CAPTURE_DIRECTORY_NAME);
      captureDirectory.create({ idempotent: true, intermediates: true });

      const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
      try {
        await database.execAsync(`
          CREATE TABLE IF NOT EXISTS captures (
            capture_id TEXT PRIMARY KEY NOT NULL,
            captured_at TEXT NOT NULL,
            latitude REAL,
            longitude REAL,
            accuracy REAL,
            location_status TEXT NOT NULL,
            photo_uri TEXT NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending',
            account_user_id INTEGER,
            upload_attempt_count INTEGER NOT NULL DEFAULT 0,
            upload_started_at TEXT,
            last_sync_error TEXT,
            draft_id INTEGER,
            draft_expires_at TEXT,
            report_id INTEGER,
            report_status TEXT
          );
          CREATE INDEX IF NOT EXISTS captures_sync_status_idx
            ON captures(sync_status);
        `);
        await ensureCaptureOwnershipSchema(database);
        await ensureCaptureSyncSchema(database);
        return database;
      } catch (error) {
        await database.closeAsync();
        throw error;
      }
    })().catch((error: unknown) => {
      initializationPromise = null;
      throw error;
    });
  }

  return initializationPromise;
}

export async function initializeCaptureStorage(): Promise<void> {
  await initialize();
}

export async function getPendingCaptureCount(accountUserId: number | null = null): Promise<number> {
  const database = await initialize();
  const ownerFilter = captureOwnerFilter(accountUserId);
  const result = await database.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM captures
     WHERE sync_status IN ('pending', 'uploading') AND ${ownerFilter.clause}`,
    ...ownerFilter.parameters,
  );
  return result?.count ?? 0;
}

export async function getCaptureSyncSummary(accountUserId: number): Promise<CaptureSyncSummary> {
  if (!Number.isSafeInteger(accountUserId) || accountUserId < 1) {
    throw new Error('The authenticated account ID is invalid.');
  }
  const database = await initialize();
  const result = await database.getFirstAsync<{
    pending_count: number;
    uploading_count: number;
    uploaded_count: number;
    failed_count: number;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN sync_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
       COALESCE(SUM(CASE WHEN sync_status = 'uploading' THEN 1 ELSE 0 END), 0) AS uploading_count,
       COALESCE(SUM(CASE WHEN sync_status = 'uploaded' THEN 1 ELSE 0 END), 0) AS uploaded_count,
       COALESCE(SUM(CASE WHEN sync_status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count
     FROM captures WHERE account_user_id = ?`,
    accountUserId,
  );
  return {
    pendingCount: result?.pending_count ?? 0,
    uploadingCount: result?.uploading_count ?? 0,
    uploadedCount: result?.uploaded_count ?? 0,
    failedCount: result?.failed_count ?? 0,
  };
}

export async function getPendingCaptures(accountUserId: number): Promise<StoredCapture[]> {
  if (!Number.isSafeInteger(accountUserId) || accountUserId < 1) {
    throw new Error('The authenticated account ID is invalid.');
  }
  const database = await initialize();
  const rows = await selectPendingCaptureRows(database, accountUserId);
  return rows.map(mapCaptureRow);
}

export async function claimPendingCapture(
  captureId: string,
  accountUserId: number,
  uploadStartedAt: string,
): Promise<StoredCapture | null> {
  const database = await initialize();
  const claimed = await claimPendingCaptureRow(database, captureId, accountUserId, uploadStartedAt);
  return claimed ? getStoredCapture(captureId, accountUserId) : null;
}

export async function markCaptureUploaded(
  captureId: string,
  accountUserId: number,
  draftId: number,
  draftExpiresAt: string,
): Promise<boolean> {
  return markCaptureUploadedRow(
    await initialize(),
    captureId,
    accountUserId,
    draftId,
    draftExpiresAt,
  );
}

export async function markCaptureSubmitted(
  captureId: string,
  accountUserId: number,
  draftId: number,
  reportId: number,
  reportStatus: string,
): Promise<boolean> {
  return markCaptureSubmittedRow(
    await initialize(),
    captureId,
    accountUserId,
    draftId,
    reportId,
    reportStatus,
  );
}

export async function returnCaptureToPending(
  captureId: string,
  accountUserId: number,
  error: string,
): Promise<boolean> {
  return returnCaptureToPendingRow(await initialize(), captureId, accountUserId, error);
}

export async function markCaptureFailed(
  captureId: string,
  accountUserId: number,
  error: string,
): Promise<boolean> {
  return markCaptureFailedRow(await initialize(), captureId, accountUserId, error);
}

export async function recoverInterruptedUploads(
  accountUserId: number,
  staleBefore: string,
): Promise<number> {
  return recoverStaleUploadRows(
    await initialize(),
    accountUserId,
    staleBefore,
    'Upload was interrupted and is available to retry.',
  );
}

export async function retryFailedCapture(
  captureId: string,
  accountUserId: number,
): Promise<boolean> {
  return (await retryFailedCaptureRows(await initialize(), accountUserId, captureId)) > 0;
}

export async function retryFailedCaptures(accountUserId: number): Promise<number> {
  return retryFailedCaptureRows(await initialize(), accountUserId);
}

export async function getUnboundCaptureCount(): Promise<number> {
  const database = await initialize();
  const result = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM captures WHERE account_user_id IS NULL',
  );
  return result?.count ?? 0;
}

export async function claimUnboundCaptures(
  captureIds: readonly string[] | null,
  accountUserId: number,
): Promise<number> {
  const database = await initialize();
  return claimUnboundCaptureRows(database, captureIds, accountUserId);
}

export async function getStoredCapture(
  captureId: string,
  accountUserId: number | null = null,
): Promise<StoredCapture | null> {
  const database = await initialize();
  const ownerFilter = captureOwnerFilter(accountUserId);
  const row = await database.getFirstAsync<CaptureDatabaseRow>(
    `SELECT capture_id, captured_at, latitude, longitude, accuracy,
            location_status, photo_uri, sync_status, account_user_id,
            upload_attempt_count, upload_started_at, last_sync_error,
            draft_id, draft_expires_at, report_id, report_status
     FROM captures WHERE capture_id = ? AND ${ownerFilter.clause}`,
    captureId,
    ...ownerFilter.parameters,
  );

  if (!row) return null;

  return mapCaptureRow(row);
}

export async function getStoredCaptures(
  accountUserId: number | null = null,
): Promise<StoredCapture[]> {
  const database = await initialize();
  const ownerFilter = captureOwnerFilter(accountUserId);
  const rows = await database.getAllAsync<CaptureDatabaseRow>(
    `SELECT capture_id, captured_at, latitude, longitude, accuracy,
            location_status, photo_uri, sync_status, account_user_id,
            upload_attempt_count, upload_started_at, last_sync_error,
            draft_id, draft_expires_at, report_id, report_status
     FROM captures
     WHERE ${ownerFilter.clause}
     ORDER BY captured_at DESC`,
    ...ownerFilter.parameters,
  );

  return rows.map(mapCaptureRow);
}

export async function deleteCapturePhotoAfterSubmission(
  captureId: string,
  accountUserId: number,
  reportId: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(accountUserId) || accountUserId < 1) {
    throw new Error('The authenticated account ID is invalid.');
  }
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    throw new Error('The report ID is invalid.');
  }

  const database = await initialize();
  const row = await database.getFirstAsync<{ photo_uri: string }>(
    `SELECT photo_uri FROM captures
     WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'uploaded'
       AND report_id = ? AND report_status IS NOT NULL`,
    captureId,
    accountUserId,
    reportId,
  );
  if (!row) return false;

  const directory = new Directory(Paths.document, CAPTURE_DIRECTORY_NAME);
  const photo = ['.jpg', '.jpeg', '.png']
    .map((extension) => new File(directory, `${captureId}${extension}`))
    .find((candidate) => candidate.uri === row.photo_uri);
  if (!photo) {
    throw new Error('The stored capture photo path is invalid; the photo was preserved.');
  }
  if (photo.exists) photo.delete();
  return true;
}

function mapCaptureRow(row: CaptureDatabaseRow): StoredCapture {
  return {
    captureId: row.capture_id,
    capturedAt: row.captured_at,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracy: row.accuracy,
    locationStatus: row.location_status,
    photoUri: row.photo_uri,
    syncStatus: row.sync_status,
    accountUserId: row.account_user_id,
    uploadAttemptCount: row.upload_attempt_count,
    uploadStartedAt: row.upload_started_at,
    lastSyncError: row.last_sync_error,
    draftId: row.draft_id,
    draftExpiresAt: row.draft_expires_at,
    reportId: row.report_id,
    reportStatus: row.report_status,
  };
}

/** Persist a confirmed camera capture without replacing any existing capture file. */
export function saveCapture(
  capture: CaptureMetadata,
  accountUserId: number | null = null,
): Promise<StoredCapture> {
  const saveKey = `${capture.captureId}:${accountUserId ?? 'unbound'}`;
  const inProgress = savesInProgress.get(saveKey);
  if (inProgress) return inProgress;

  const savePromise = saveCaptureOnce(capture, accountUserId).finally(() => {
    savesInProgress.delete(saveKey);
  });
  savesInProgress.set(saveKey, savePromise);
  return savePromise;
}

async function saveCaptureOnce(
  capture: CaptureMetadata,
  accountUserId: number | null,
): Promise<StoredCapture> {
  const database = await initialize();
  const existing = await getStoredCapture(capture.captureId, accountUserId);
  if (existing) return existing;

  const directory = new Directory(Paths.document, CAPTURE_DIRECTORY_NAME);
  const extension = getPhotoExtension(capture.photoUri);
  const permanentFile = new File(directory, `${capture.captureId}${extension}`);

  // An existing destination without a database row may be an interrupted earlier
  // attempt. Verify it and attach metadata without changing the existing file.
  if (permanentFile.exists) {
    const racedRecord = await getStoredCapture(capture.captureId, accountUserId);
    if (racedRecord) return racedRecord;
    const size = permanentFile.size;
    if (!permanentFile.exists || size === null || size <= 0) {
      throw new Error(
        `The existing capture photo for ${capture.captureId} could not be verified (missing or empty); it was preserved.`,
      );
    }
    return insertCaptureMetadata(database, capture, permanentFile.uri, accountUserId);
  }

  const temporaryFile = new File(
    directory,
    `.${capture.captureId}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp${extension}`,
  );
  let createdPermanentFile = false;

  try {
    await new File(capture.photoUri).copy(temporaryFile);
    if (!temporaryFile.exists) throw new Error('The temporary capture photo copy could not be verified.');

    // move() does not overwrite an existing destination by default.
    await temporaryFile.move(permanentFile);
    createdPermanentFile = true;
    if (!permanentFile.exists) throw new Error('The permanent capture photo could not be verified.');

    return await insertCaptureMetadata(database, capture, permanentFile.uri, accountUserId);
  } catch (error) {
    // Clean only this invocation's uniquely named temporary file. The permanent
    // file is removed only if this invocation moved it and no row references it.
    if (temporaryFile.exists) temporaryFile.delete();
    if (createdPermanentFile) {
      const row = await database.getFirstAsync<{ capture_id: string }>(
        'SELECT capture_id FROM captures WHERE photo_uri = ? LIMIT 1',
        permanentFile.uri,
      );
      if (!row && permanentFile.exists) permanentFile.delete();
    }
    throw error;
  }
}

async function insertCaptureMetadata(
  database: SQLite.SQLiteDatabase,
  capture: CaptureMetadata,
  permanentPhotoUri: string,
  accountUserId: number | null,
): Promise<StoredCapture> {
  const stored: StoredCapture = {
    captureId: capture.captureId,
    capturedAt: capture.capturedAt,
    latitude: capture.latitude,
    longitude: capture.longitude,
    accuracy: capture.accuracy,
    locationStatus: capture.locationStatus,
    photoUri: permanentPhotoUri,
    syncStatus: 'pending',
    accountUserId,
    uploadAttemptCount: 0,
    uploadStartedAt: null,
    lastSyncError: null,
    draftId: null,
    draftExpiresAt: null,
    reportId: null,
    reportStatus: null,
  };

  try {
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(
        `INSERT INTO captures (
           capture_id, captured_at, latitude, longitude, accuracy,
           location_status, photo_uri, sync_status, account_user_id,
           upload_attempt_count, upload_started_at, last_sync_error,
           draft_id, draft_expires_at, report_id, report_status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, 0, NULL, NULL, NULL, NULL, NULL, NULL)`,
        stored.captureId,
        stored.capturedAt,
        stored.latitude,
        stored.longitude,
        stored.accuracy,
        stored.locationStatus,
        stored.photoUri,
        stored.accountUserId,
      );
    });
  } catch (error) {
    const racedRecord = await getStoredCapture(capture.captureId, accountUserId);
    if (racedRecord) return racedRecord;
    throw error;
  }

  return stored;
}

function getPhotoExtension(uri: string): string {
  const path = uri.split(/[?#]/, 1)[0] ?? uri;
  const match = path.match(/\.[A-Za-z0-9]+$/);
  return match?.[0] ?? '.jpg';
}
