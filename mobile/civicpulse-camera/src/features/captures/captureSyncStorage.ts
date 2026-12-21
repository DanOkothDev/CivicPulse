export type CaptureSyncStatus = 'pending' | 'uploading' | 'uploaded' | 'failed';

export interface CaptureSyncSchemaDatabase {
  getAllAsync<T>(source: string, ...parameters: (number | string)[]): Promise<T[]>;
  execAsync(source: string): Promise<void>;
}

export interface CaptureSyncTransaction {
  runAsync(source: string, ...parameters: (number | string)[]): Promise<{ changes: number }>;
}

export interface CaptureSyncDatabase extends CaptureSyncSchemaDatabase {
  withExclusiveTransactionAsync(
    task: (transaction: CaptureSyncTransaction) => Promise<void>,
  ): Promise<void>;
}

export type CaptureSyncRow = {
  capture_id: string;
  captured_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  location_status: 'available' | 'unavailable';
  photo_uri: string;
  sync_status: CaptureSyncStatus;
  account_user_id: number | null;
  upload_attempt_count: number;
  upload_started_at: string | null;
  last_sync_error: string | null;
  draft_id: number | null;
  draft_expires_at: string | null;
  report_id: number | null;
  report_status: string | null;
};

function requireAccountUserId(accountUserId: number): void {
  if (!Number.isSafeInteger(accountUserId) || accountUserId < 1) {
    throw new Error('The authenticated account ID is invalid.');
  }
}

export async function ensureCaptureSyncSchema(
  database: CaptureSyncSchemaDatabase,
): Promise<void> {
  const columns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(captures)',
  );
  const existingColumns = new Set(columns.map((column) => column.name));
  const additions: Array<[string, string]> = [
    ['upload_attempt_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['upload_started_at', 'TEXT'],
    ['last_sync_error', 'TEXT'],
    ['draft_id', 'INTEGER'],
    ['draft_expires_at', 'TEXT'],
    ['report_id', 'INTEGER'],
    ['report_status', 'TEXT'],
  ];

  for (const [name, definition] of additions) {
    if (!existingColumns.has(name)) {
      await database.execAsync(`ALTER TABLE captures ADD COLUMN ${name} ${definition}`);
    }
  }

  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS captures_account_sync_time_idx
      ON captures(account_user_id, sync_status, captured_at);
  `);
}

export async function selectPendingCaptureRows(
  database: CaptureSyncSchemaDatabase,
  accountUserId: number,
): Promise<CaptureSyncRow[]> {
  requireAccountUserId(accountUserId);
  return database.getAllAsync<CaptureSyncRow>(
    `SELECT capture_id, captured_at, latitude, longitude, accuracy,
            location_status, photo_uri, sync_status, account_user_id,
            upload_attempt_count, upload_started_at, last_sync_error,
            draft_id, draft_expires_at, report_id, report_status
     FROM captures
     WHERE account_user_id = ? AND sync_status = 'pending'
     ORDER BY captured_at ASC`,
    accountUserId,
  );
}

async function updateInTransaction(
  database: CaptureSyncDatabase,
  statement: string,
  ...parameters: (number | string)[]
): Promise<boolean> {
  let changed = false;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    const result = await transaction.runAsync(statement, ...parameters);
    changed = result.changes === 1;
  });
  return changed;
}

export async function claimPendingCaptureRow(
  database: CaptureSyncDatabase,
  captureId: string,
  accountUserId: number,
  uploadStartedAt: string,
): Promise<boolean> {
  requireAccountUserId(accountUserId);
  return updateInTransaction(
    database,
    `UPDATE captures
     SET sync_status = 'uploading',
         upload_attempt_count = upload_attempt_count + 1,
         upload_started_at = ?,
         last_sync_error = NULL
     WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'pending'`,
    uploadStartedAt,
    captureId,
    accountUserId,
  );
}

export async function markCaptureUploadedRow(
  database: CaptureSyncDatabase,
  captureId: string,
  accountUserId: number,
  draftId: number,
  draftExpiresAt: string,
): Promise<boolean> {
  requireAccountUserId(accountUserId);
  return updateInTransaction(
    database,
    `UPDATE captures
     SET sync_status = 'uploaded', draft_id = ?, draft_expires_at = ?,
         upload_started_at = NULL, last_sync_error = NULL
     WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'uploading'`,
    draftId,
    draftExpiresAt,
    captureId,
    accountUserId,
  );
}

export async function markCaptureSubmittedRow(
  database: CaptureSyncDatabase,
  captureId: string,
  accountUserId: number,
  draftId: number,
  reportId: number,
  reportStatus: string,
): Promise<boolean> {
  requireAccountUserId(accountUserId);
  if (!Number.isSafeInteger(draftId) || draftId < 1) {
    throw new Error('The report draft ID is invalid.');
  }
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    throw new Error('The report ID is invalid.');
  }
  if (typeof reportStatus !== 'string' || reportStatus.trim().length === 0) {
    throw new Error('The report status is invalid.');
  }
  return updateInTransaction(
    database,
    `UPDATE captures
     SET report_id = ?, report_status = ?
     WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'uploaded'
       AND draft_id = ?
       AND (report_id IS NULL OR (report_id = ? AND report_status = ?))`,
    reportId,
    reportStatus,
    captureId,
    accountUserId,
    draftId,
    reportId,
    reportStatus,
  );
}

export async function returnCaptureToPendingRow(
  database: CaptureSyncDatabase,
  captureId: string,
  accountUserId: number,
  error: string,
): Promise<boolean> {
  requireAccountUserId(accountUserId);
  return updateInTransaction(
    database,
    `UPDATE captures
     SET sync_status = 'pending', upload_started_at = NULL, last_sync_error = ?
     WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'uploading'`,
    error,
    captureId,
    accountUserId,
  );
}

export async function markCaptureFailedRow(
  database: CaptureSyncDatabase,
  captureId: string,
  accountUserId: number,
  error: string,
): Promise<boolean> {
  requireAccountUserId(accountUserId);
  return updateInTransaction(
    database,
    `UPDATE captures
     SET sync_status = 'failed', upload_started_at = NULL, last_sync_error = ?
     WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'uploading'`,
    error,
    captureId,
    accountUserId,
  );
}

export async function recoverStaleUploadRows(
  database: CaptureSyncDatabase,
  accountUserId: number,
  staleBefore: string,
  error: string,
): Promise<number> {
  requireAccountUserId(accountUserId);
  const staleRows = await database.getAllAsync<{ capture_id: string }>(
    `SELECT capture_id FROM captures
     WHERE account_user_id = ? AND sync_status = 'uploading'
       AND (upload_started_at IS NULL OR upload_started_at < ?)`,
    accountUserId,
    staleBefore,
  );
  let recoveredCount = 0;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    for (const { capture_id: captureId } of staleRows) {
      const result = await transaction.runAsync(
        `UPDATE captures
         SET sync_status = 'pending', upload_started_at = NULL, last_sync_error = ?
         WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'uploading'
           AND (upload_started_at IS NULL OR upload_started_at < ?)`,
        error,
        captureId,
        accountUserId,
        staleBefore,
      );
      recoveredCount += result.changes;
    }
  });
  return recoveredCount;
}

export async function retryFailedCaptureRows(
  database: CaptureSyncDatabase,
  accountUserId: number,
  captureId?: string,
): Promise<number> {
  requireAccountUserId(accountUserId);
  if (captureId !== undefined && !captureId.trim()) {
    throw new Error('Capture ID must not be empty.');
  }
  const failedRows = captureId === undefined
    ? await database.getAllAsync<{ capture_id: string }>(
      `SELECT capture_id FROM captures
       WHERE account_user_id = ? AND sync_status = 'failed'`,
      accountUserId,
    )
    : [{ capture_id: captureId }];
  let retriedCount = 0;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    for (const { capture_id: failedCaptureId } of failedRows) {
      const result = await transaction.runAsync(
        `UPDATE captures
         SET sync_status = 'pending', upload_started_at = NULL, last_sync_error = NULL
         WHERE capture_id = ? AND account_user_id = ? AND sync_status = 'failed'`,
        failedCaptureId,
        accountUserId,
      );
      retriedCount += result.changes;
    }
  });
  return retriedCount;
}
