import * as SQLite from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import type { CaptureMetadata } from '../camera/types';

export type StoredCapture = Omit<CaptureMetadata, 'photoUri'> & {
  photoUri: string;
  syncStatus: string;
};

const DATABASE_NAME = 'civicpulse-captures.db';
const CAPTURE_DIRECTORY_NAME = 'captures';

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
            sync_status TEXT NOT NULL DEFAULT 'pending'
          );
          CREATE INDEX IF NOT EXISTS captures_sync_status_idx
            ON captures(sync_status);
        `);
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

export async function getPendingCaptureCount(): Promise<number> {
  const database = await initialize();
  const result = await database.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM captures WHERE sync_status = 'pending'",
  );
  return result?.count ?? 0;
}

export async function getStoredCapture(captureId: string): Promise<StoredCapture | null> {
  const database = await initialize();
  const row = await database.getFirstAsync<{
    capture_id: string;
    captured_at: string;
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    location_status: CaptureMetadata['locationStatus'];
    photo_uri: string;
    sync_status: string;
  }>(
    `SELECT capture_id, captured_at, latitude, longitude, accuracy,
            location_status, photo_uri, sync_status
     FROM captures WHERE capture_id = ?`,
    captureId,
  );

  if (!row) return null;

  return {
    captureId: row.capture_id,
    capturedAt: row.captured_at,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracy: row.accuracy,
    locationStatus: row.location_status,
    photoUri: row.photo_uri,
    syncStatus: row.sync_status,
  };
}

export async function getStoredCaptures(): Promise<StoredCapture[]> {
  const database = await initialize();
  const rows = await database.getAllAsync<{
    capture_id: string;
    captured_at: string;
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    location_status: CaptureMetadata['locationStatus'];
    photo_uri: string;
    sync_status: string;
  }>(
    `SELECT capture_id, captured_at, latitude, longitude, accuracy,
            location_status, photo_uri, sync_status
     FROM captures
     ORDER BY captured_at DESC`,
  );

  return rows.map((row) => ({
    captureId: row.capture_id,
    capturedAt: row.captured_at,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracy: row.accuracy,
    locationStatus: row.location_status,
    photoUri: row.photo_uri,
    syncStatus: row.sync_status,
  }));
}

/** Persist a confirmed camera capture without replacing any existing capture file. */
export function saveCapture(capture: CaptureMetadata): Promise<StoredCapture> {
  const inProgress = savesInProgress.get(capture.captureId);
  if (inProgress) return inProgress;

  const savePromise = saveCaptureOnce(capture).finally(() => {
    savesInProgress.delete(capture.captureId);
  });
  savesInProgress.set(capture.captureId, savePromise);
  return savePromise;
}

async function saveCaptureOnce(capture: CaptureMetadata): Promise<StoredCapture> {
  const database = await initialize();
  const existing = await getStoredCapture(capture.captureId);
  if (existing) return existing;

  const directory = new Directory(Paths.document, CAPTURE_DIRECTORY_NAME);
  const extension = getPhotoExtension(capture.photoUri);
  const permanentFile = new File(directory, `${capture.captureId}${extension}`);

  // An existing destination without a database row may be an interrupted earlier
  // attempt. Verify it and attach metadata without changing the existing file.
  if (permanentFile.exists) {
    const racedRecord = await getStoredCapture(capture.captureId);
    if (racedRecord) return racedRecord;
    const size = permanentFile.size;
    if (!permanentFile.exists || size === null || size <= 0) {
      throw new Error(
        `The existing capture photo for ${capture.captureId} could not be verified (missing or empty); it was preserved.`,
      );
    }
    return insertCaptureMetadata(database, capture, permanentFile.uri);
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

    return await insertCaptureMetadata(database, capture, permanentFile.uri);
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
  };

  try {
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(
        `INSERT INTO captures (
           capture_id, captured_at, latitude, longitude, accuracy,
           location_status, photo_uri, sync_status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
        stored.captureId,
        stored.capturedAt,
        stored.latitude,
        stored.longitude,
        stored.accuracy,
        stored.locationStatus,
        stored.photoUri,
      );
    });
  } catch (error) {
    const racedRecord = await getStoredCapture(capture.captureId);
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
