import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
} from './captureSyncStorage.ts';

const initialColumns = [
  'capture_id',
  'captured_at',
  'latitude',
  'longitude',
  'accuracy',
  'location_status',
  'photo_uri',
  'sync_status',
  'account_user_id',
];

function createDatabase(initialRows, columns = [...initialColumns]) {
  const rows = initialRows.map((row) => ({ ...row }));
  const schemaColumns = [...columns];
  const statements = [];
  const queries = [];
  const updates = [];
  return {
    rows,
    schemaColumns,
    statements,
    queries,
    updates,
    async getAllAsync(statement, ...parameters) {
      queries.push(statement);
      if (statement === 'PRAGMA table_info(captures)') {
        return schemaColumns.map((name) => ({ name }));
      }
      if (statement.includes("WHERE account_user_id = ? AND sync_status = 'pending'")) {
        return rows
          .filter((row) => row.account_user_id === parameters[0] && row.sync_status === 'pending')
          .sort((left, right) => left.captured_at.localeCompare(right.captured_at))
          .map((row) => ({ ...row }));
      }
      if (statement.includes("sync_status = 'failed'")) {
        return rows.filter((row) => (
          row.account_user_id === parameters[0] && row.sync_status === 'failed'
        )).map((row) => ({ capture_id: row.capture_id }));
      }
      if (statement.includes("sync_status = 'uploading'")) {
        return rows.filter((row) => (
          row.account_user_id === parameters[0]
          && row.sync_status === 'uploading'
          && (row.upload_started_at === null || row.upload_started_at < parameters[1])
        )).map((row) => ({ capture_id: row.capture_id }));
      }
      throw new Error(`Unexpected query: ${statement}`);
    },
    async execAsync(statement) {
      statements.push(statement);
      const addition = statement.match(/ALTER TABLE captures ADD COLUMN ([a-z_]+) (.+)/);
      if (addition) {
        const [, name, definition] = addition;
        schemaColumns.push(name);
        for (const row of rows) {
          row[name] = definition.includes('DEFAULT 0') ? 0 : null;
        }
      }
    },
    async withExclusiveTransactionAsync(callback) {
      const transactionRows = rows.map((row) => ({ ...row }));
      const transaction = {
        async runAsync(statement, ...parameters) {
          const query = statement.replace(/\s+/g, ' ').trim().toLowerCase();
          updates.push(query);
          let selected = [];
          if (query.startsWith("update captures set sync_status = 'uploading'")) {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[1]
              && row.account_user_id === parameters[2]
              && row.sync_status === 'pending'
            ));
            selected.forEach((row) => {
              row.sync_status = 'uploading';
              row.upload_attempt_count += 1;
              row.upload_started_at = parameters[0];
              row.last_sync_error = null;
            });
          } else if (query.startsWith("update captures set sync_status = 'uploaded'")) {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[2]
              && row.account_user_id === parameters[3]
              && row.sync_status === 'uploading'
            ));
            selected.forEach((row) => {
              row.sync_status = 'uploaded';
              row.draft_id = parameters[0];
              row.draft_expires_at = parameters[1];
              row.upload_started_at = null;
              row.last_sync_error = null;
            });
          } else if (query.startsWith('update captures set report_id = ?')) {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[2]
              && row.account_user_id === parameters[3]
              && row.sync_status === 'uploaded'
              && row.draft_id === parameters[4]
              && (row.report_id === null
                || (row.report_id === parameters[5] && row.report_status === parameters[6]))
            ));
            selected.forEach((row) => {
              row.report_id = parameters[0];
              row.report_status = parameters[1];
            });
          } else if (query.startsWith("update captures set sync_status = 'pending'") && query.includes("sync_status = 'uploading'") && !query.includes('upload_started_at < ?')) {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[1]
              && row.account_user_id === parameters[2]
              && row.sync_status === 'uploading'
            ));
            selected.forEach((row) => {
              row.sync_status = 'pending';
              row.upload_started_at = null;
              row.last_sync_error = parameters[0];
            });
          } else if (query.startsWith("update captures set sync_status = 'pending'") && query.includes("upload_started_at < ?")) {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[1]
              && row.account_user_id === parameters[2]
              && row.sync_status === 'uploading'
              && (row.upload_started_at === null || row.upload_started_at < parameters[3])
            ));
            selected.forEach((row) => {
              row.sync_status = 'pending';
              row.upload_started_at = null;
              row.last_sync_error = parameters[0];
            });
          } else if (query.startsWith("update captures set sync_status = 'failed'")) {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[1]
              && row.account_user_id === parameters[2]
              && row.sync_status === 'uploading'
            ));
            selected.forEach((row) => {
              row.sync_status = 'failed';
              row.upload_started_at = null;
              row.last_sync_error = parameters[0];
            });
          } else if (query.startsWith("update captures set sync_status = 'pending'") && query.includes("sync_status = 'failed'")) {
            selected = query.includes('where capture_id = ?')
              ? transactionRows.filter((row) => (
                row.capture_id === parameters[0]
                && row.account_user_id === parameters[1]
                && row.sync_status === 'failed'
              ))
              : transactionRows.filter((row) => (
                row.account_user_id === parameters[0] && row.sync_status === 'failed'
              ));
            selected.forEach((row) => {
              row.sync_status = 'pending';
              row.upload_started_at = null;
              row.last_sync_error = null;
            });
          } else {
            throw new Error(`Unexpected update: ${statement}`);
          }
          return { changes: selected.length };
        },
      };
      await callback(transaction);
      rows.splice(0, rows.length, ...transactionRows);
    },
  };
}

function assertAccountScopedUpdates(database) {
  for (const statement of database.updates) {
    assert.match(statement, /where capture_id = \? and account_user_id = \?/);
  }
}

function row(captureId, owner, syncStatus, overrides = {}) {
  return {
    capture_id: captureId,
    captured_at: '2026-12-19T10:00:00.000Z',
    latitude: -1,
    longitude: 36,
    accuracy: 3,
    location_status: 'available',
    photo_uri: `file:///captures/${captureId}.jpg`,
    sync_status: syncStatus,
    account_user_id: owner,
    upload_attempt_count: 0,
    upload_started_at: null,
    last_sync_error: null,
    draft_id: null,
    draft_expires_at: null,
    report_id: null,
    report_status: null,
    ...overrides,
  };
}

describe('capture sync SQLite operations', () => {
  it('adds sync metadata columns without recreating or changing existing captures', async () => {
    const original = row('legacy', 12, 'pending');
    const database = createDatabase([original], initialColumns);
    await ensureCaptureSyncSchema(database);
    await ensureCaptureSyncSchema(database);

    assert.deepEqual(database.rows[0], original);
    assert.equal(database.statements.filter((sql) => sql.includes('ALTER TABLE')).length, 7);
    assert.equal(database.statements.filter((sql) => sql.includes('CREATE INDEX')).length, 2);
    assert.ok(database.statements.some((sql) => sql.includes('ADD COLUMN draft_id INTEGER')));
    assert.ok(database.statements.some((sql) => sql.includes('ADD COLUMN draft_expires_at TEXT')));
    assert.ok(database.statements.some((sql) => sql.includes('ADD COLUMN report_id INTEGER')));
    assert.ok(database.statements.some((sql) => sql.includes('ADD COLUMN report_status TEXT')));
  });

  it('preserves existing capture and sync metadata when adding draft columns', async () => {
    const original = row('legacy-with-sync-state', 12, 'failed', {
      upload_attempt_count: 6,
      upload_started_at: '2026-12-20T09:00:00.000Z',
      last_sync_error: 'Previous error',
    });
    const database = createDatabase([original], [
      ...initialColumns,
      'upload_attempt_count',
      'upload_started_at',
      'last_sync_error',
    ]);

    await ensureCaptureSyncSchema(database);

    assert.deepEqual(database.rows[0], original);
    assert.ok(database.schemaColumns.includes('draft_id'));
    assert.ok(database.schemaColumns.includes('draft_expires_at'));
  });

  it('preserves an existing report receipt during schema initialization', async () => {
    const original = row('submitted', 12, 'uploaded', {
      draft_id: 73,
      draft_expires_at: '2026-12-22T10:00:00.000Z',
      report_id: 126,
      report_status: 'reported',
    });
    const database = createDatabase([original], [
      ...initialColumns,
      'upload_attempt_count',
      'upload_started_at',
      'last_sync_error',
      'draft_id',
      'draft_expires_at',
      'report_id',
      'report_status',
    ]);

    await ensureCaptureSyncSchema(database);

    assert.deepEqual(database.rows[0], original);
    assert.equal(database.statements.filter((sql) => sql.includes('ALTER TABLE')).length, 0);
  });

  it('is safe when either or both draft columns already exist', async () => {
    const expiry = '2026-12-22T10:00:00.000Z';
    const cases = [
      { columns: ['draft_id'], expected: { draft_id: 73, draft_expires_at: null }, alterCount: 1 },
      { columns: ['draft_expires_at'], expected: { draft_id: null, draft_expires_at: expiry }, alterCount: 1 },
      { columns: ['draft_id', 'draft_expires_at'], expected: { draft_id: 73, draft_expires_at: expiry }, alterCount: 0 },
    ];

    for (const testCase of cases) {
      const original = row('existing-draft-fields', 12, 'uploaded', {
        draft_id: 73,
        draft_expires_at: expiry,
      });
      const database = createDatabase([original], [
        ...initialColumns,
        'upload_attempt_count',
        'upload_started_at',
        'last_sync_error',
        ...testCase.columns,
        'report_id',
        'report_status',
      ]);

      await ensureCaptureSyncSchema(database);

      assert.equal(database.rows[0].draft_id, testCase.expected.draft_id);
      assert.equal(database.rows[0].draft_expires_at, testCase.expected.draft_expires_at);
      assert.equal(
        database.statements.filter((sql) => sql.includes('ALTER TABLE')).length,
        testCase.alterCount,
      );
    }
  });

  it('selects only pending captures for the requested resident, excluding unbound and other states', async () => {
    const database = createDatabase([
      row('a-pending', 12, 'pending'),
      row('a-uploading', 12, 'uploading'),
      row('a-failed', 12, 'failed'),
      row('a-uploaded', 12, 'uploaded'),
      row('b-pending', 19, 'pending'),
      row('unbound', null, 'pending'),
    ]);

    const pending = await selectPendingCaptureRows(database, 12);
    assert.deepEqual(pending.map((capture) => capture.capture_id), ['a-pending']);
    assert.match(database.queries.join('\n'), /WHERE account_user_id = \? AND sync_status = 'pending'/);
    assert.match(database.queries.join('\n'), /draft_id, draft_expires_at/);
  });

  it('claims a pending capture atomically and updates attempt metadata only for its owner', async () => {
    const database = createDatabase([
      row('mine', 12, 'pending'),
      row('other', 19, 'pending'),
      row('offline', null, 'pending'),
    ]);

    assert.equal(await claimPendingCaptureRow(database, 'mine', 12, '2026-12-20T10:00:00.000Z'), true);
    assert.equal(await claimPendingCaptureRow(database, 'other', 12, '2026-12-20T10:00:00.000Z'), false);
    assert.equal(await claimPendingCaptureRow(database, 'offline', 12, '2026-12-20T10:00:00.000Z'), false);
    assert.deepEqual(database.rows[0], row('mine', 12, 'uploading', {
      upload_attempt_count: 1,
      upload_started_at: '2026-12-20T10:00:00.000Z',
    }));
    assert.equal(database.rows[1].sync_status, 'pending');
    assert.equal(database.rows[2].sync_status, 'pending');
    assertAccountScopedUpdates(database);
  });

  it('persists draft metadata only for the uploading capture owner', async () => {
    const expiry = '2026-12-22T10:00:00.000Z';
    const database = createDatabase([
      row('mine', 12, 'uploading'),
      row('other', 19, 'uploading'),
    ]);
    assert.equal(await markCaptureUploadedRow(database, 'mine', 19, 73, expiry), false);
    assert.equal(await markCaptureUploadedRow(database, 'mine', 12, 73, expiry), true);
    assert.equal(await markCaptureUploadedRow(database, 'mine', 12, 74, expiry), false);
    assert.equal(await retryFailedCaptureRows(database, 12, 'mine'), 0);
    assert.equal(database.rows[0].sync_status, 'uploaded');
    assert.equal(database.rows[0].draft_id, 73);
    assert.equal(database.rows[0].draft_expires_at, expiry);
    assert.equal(database.rows[1].sync_status, 'uploading');
    assert.equal(database.rows[1].draft_id, null);
    assertAccountScopedUpdates(database);
  });

  it('persists report receipts only for the uploaded capture owner and matching draft', async () => {
    const database = createDatabase([
      row('mine', 12, 'uploaded', { draft_id: 73 }),
      row('other', 19, 'uploaded', { draft_id: 73 }),
      row('pending', 12, 'pending', { draft_id: 73 }),
    ]);

    assert.equal(await markCaptureSubmittedRow(database, 'mine', 19, 73, 126, 'reported'), false);
    assert.equal(await markCaptureSubmittedRow(database, 'mine', 12, 74, 126, 'reported'), false);
    assert.equal(await markCaptureSubmittedRow(database, 'pending', 12, 73, 126, 'reported'), false);
    assert.equal(await markCaptureSubmittedRow(database, 'mine', 12, 73, 126, 'reported'), true);
    assert.equal(await markCaptureSubmittedRow(database, 'mine', 12, 73, 126, 'reported'), true);
    assert.equal(await markCaptureSubmittedRow(database, 'mine', 12, 73, 127, 'reported'), false);
    assert.equal(await markCaptureSubmittedRow(database, 'mine', 12, 73, 126, 'in_progress'), false);
    assert.equal(database.rows[0].report_id, 126);
    assert.equal(database.rows[0].report_status, 'reported');
    assert.equal(database.rows[1].report_id, null);
    assert.equal(database.rows[2].report_id, null);
    assertAccountScopedUpdates(database);
  });

  it('returns transient failures to pending and marks permanent failures for attention', async () => {
    const database = createDatabase([
      row('network', 12, 'uploading'),
      row('invalid', 12, 'uploading'),
    ]);
    assert.equal(await returnCaptureToPendingRow(database, 'network', 12, 'No network'), true);
    assert.equal(await markCaptureFailedRow(database, 'invalid', 12, 'Invalid photo'), true);
    assert.equal(database.rows[0].sync_status, 'pending');
    assert.equal(database.rows[0].last_sync_error, 'No network');
    assert.equal(database.rows[1].sync_status, 'failed');
    assert.equal(database.rows[1].last_sync_error, 'Invalid photo');
    assertAccountScopedUpdates(database);
  });

  it('recovers only stale interrupted uploads for the requested resident', async () => {
    const database = createDatabase([
      row('stale-owned', 12, 'uploading', { upload_started_at: '2026-12-20T09:00:00.000Z' }),
      row('fresh-owned', 12, 'uploading', { upload_started_at: '2026-12-20T10:00:00.000Z' }),
      row('stale-other', 19, 'uploading', { upload_started_at: '2026-12-20T09:00:00.000Z' }),
      row('stale-unbound', null, 'uploading', { upload_started_at: '2026-12-20T09:00:00.000Z' }),
    ]);

    assert.equal(await recoverStaleUploadRows(
      database,
      12,
      '2026-12-20T09:30:00.000Z',
      'Recovered',
    ), 1);
    assert.equal(database.rows[0].sync_status, 'pending');
    assert.equal(database.rows[1].sync_status, 'uploading');
    assert.equal(database.rows[2].sync_status, 'uploading');
    assert.equal(database.rows[3].sync_status, 'uploading');
    assertAccountScopedUpdates(database);
  });

  it('retries failed captures only on explicit owner-scoped requests', async () => {
    const database = createDatabase([
      row('mine', 12, 'failed', { last_sync_error: 'Validation failed' }),
      row('other', 19, 'failed', { last_sync_error: 'Validation failed' }),
      row('offline', null, 'failed', { last_sync_error: 'Validation failed' }),
      row('uploaded', 12, 'uploaded'),
    ]);

    assert.equal(await retryFailedCaptureRows(database, 12, 'other'), 0);
    assert.equal(await retryFailedCaptureRows(database, 12, 'mine'), 1);
    assert.equal(database.rows[0].sync_status, 'pending');
    assert.equal(database.rows[0].last_sync_error, null);
    assert.equal(database.rows[1].sync_status, 'failed');
    assert.equal(database.rows[2].sync_status, 'failed');
    assert.equal(database.rows[3].sync_status, 'uploaded');
    assertAccountScopedUpdates(database);
  });

  it('rejects empty capture IDs for targeted failed-capture retries', async () => {
    const database = createDatabase([
      row('mine', 12, 'failed'),
    ]);

    await assert.rejects(
      retryFailedCaptureRows(database, 12, ''),
      /Capture ID must not be empty/,
    );
    await assert.rejects(
      retryFailedCaptureRows(database, 12, '   '),
      /Capture ID must not be empty/,
    );
    assert.equal(database.rows[0].sync_status, 'failed');
  });
});
