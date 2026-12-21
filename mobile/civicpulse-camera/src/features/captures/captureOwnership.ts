export type CaptureOwnerFilter = {
  clause: string;
  parameters: number[];
};

export interface CaptureSchemaDatabase {
  getAllAsync<T>(source: string): Promise<T[]>;
  execAsync(source: string): Promise<void>;
}

export interface CaptureClaimTransaction {
  runAsync(source: string, ...parameters: (number | string)[]): Promise<{ changes: number }>;
}

export interface CaptureClaimDatabase {
  getAllAsync<T>(source: string, ...parameters: (number | string)[]): Promise<T[]>;
  withExclusiveTransactionAsync(
    task: (transaction: CaptureClaimTransaction) => Promise<void>,
  ): Promise<void>;
}

export async function ensureCaptureOwnershipSchema(
  database: CaptureSchemaDatabase,
): Promise<void> {
  const columns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(captures)',
  );
  if (!columns.some((column) => column.name === 'account_user_id')) {
    await database.execAsync(
      'ALTER TABLE captures ADD COLUMN account_user_id INTEGER',
    );
  }
  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS captures_account_user_time_idx
      ON captures(account_user_id, captured_at);
  `);
}

export function captureOwnerFilter(accountUserId: number | null): CaptureOwnerFilter {
  if (accountUserId === null) {
    return { clause: 'account_user_id IS NULL', parameters: [] };
  }
  if (!Number.isSafeInteger(accountUserId) || accountUserId < 1) {
    throw new Error('The authenticated account ID is invalid.');
  }
  return {
    clause: 'account_user_id = ?',
    parameters: [accountUserId],
  };
}

export function isCaptureVisibleToAccount(
  captureAccountUserId: number | null,
  activeAccountUserId: number | null,
): boolean {
  return activeAccountUserId === null
    ? captureAccountUserId === null
    : captureAccountUserId === activeAccountUserId;
}

export async function claimUnboundCaptureRows(
  database: CaptureClaimDatabase,
  captureIds: readonly string[] | null,
  accountUserId: number,
): Promise<number> {
  if (!Number.isSafeInteger(accountUserId) || accountUserId < 1) {
    throw new Error('The authenticated account ID is invalid.');
  }
  if (captureIds !== null && captureIds.some((captureId) => !captureId.trim())) {
    throw new Error('Capture IDs must not be empty.');
  }

  const selectedCaptureIds = captureIds === null
    ? (await database.getAllAsync<{ capture_id: string }>(
      'SELECT capture_id FROM captures WHERE account_user_id IS NULL',
    )).map((row) => row.capture_id)
    : [...new Set(captureIds)];
  if (selectedCaptureIds.length === 0) return 0;

  let claimedCount = 0;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    for (const captureId of selectedCaptureIds) {
      const result = await transaction.runAsync(
        `UPDATE captures SET account_user_id = ?
         WHERE capture_id = ? AND account_user_id IS NULL`,
        accountUserId,
        captureId,
      );
      claimedCount += result.changes;
    }
  });
  return claimedCount;
}

export async function runClaimAfterConfirmation(
  confirm: () => Promise<boolean>,
  claim: () => Promise<number>,
): Promise<number | null> {
  if (!await confirm()) return null;
  return claim();
}
