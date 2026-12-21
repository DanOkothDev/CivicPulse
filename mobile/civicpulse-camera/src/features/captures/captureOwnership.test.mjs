import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  captureOwnerFilter,
  claimUnboundCaptureRows,
  ensureCaptureOwnershipSchema,
  isCaptureVisibleToAccount,
  runClaimAfterConfirmation,
} from './captureOwnership.ts';

function createClaimDatabase(initialRows, failOnUpdate = null) {
  const rows = initialRows.map((row) => ({ ...row }));
  return {
    rows,
    async getAllAsync(statement) {
      if (statement === 'SELECT capture_id FROM captures WHERE account_user_id IS NULL') {
        return rows.filter((row) => row.account_user_id === null)
          .map((row) => ({ capture_id: row.capture_id }));
      }
      throw new Error(`Unexpected query: ${statement}`);
    },
    async withExclusiveTransactionAsync(callback) {
      const transactionRows = rows.map((row) => ({ ...row }));
      let updates = 0;
      const transaction = {
        async runAsync(statement, ...parameters) {
          updates += 1;
          if (updates === failOnUpdate) throw new Error('simulated interrupted claim');

          const query = statement.replace(/\s+/g, ' ').trim().toLowerCase();
          let selected;
          if (query === 'update captures set account_user_id = ? where account_user_id is null') {
            selected = transactionRows.filter((row) => row.account_user_id === null);
            for (const row of selected) row.account_user_id = parameters[0];
          } else if (query === 'update captures set account_user_id = ? where capture_id = ? and account_user_id is null') {
            selected = transactionRows.filter((row) => (
              row.capture_id === parameters[1] && row.account_user_id === null
            ));
            for (const row of selected) row.account_user_id = parameters[0];
          } else {
            throw new Error(`Unexpected claim query: ${statement}`);
          }
          return { changes: selected.length };
        },
      };

      await callback(transaction);
      rows.splice(0, rows.length, ...transactionRows);
    },
  };
}

const captures = [
  { capture_id: 'offline-1', account_user_id: null, photo_uri: 'captures/1.jpg' },
  { capture_id: 'resident-a', account_user_id: 12, photo_uri: 'captures/a.jpg' },
  { capture_id: 'resident-b', account_user_id: 19, photo_uri: 'captures/b.jpg' },
];

describe('offline capture ownership', () => {
  it('shows only unbound captures while signed out', () => {
    assert.deepEqual(captureOwnerFilter(null), {
      clause: 'account_user_id IS NULL',
      parameters: [],
    });
    assert.equal(isCaptureVisibleToAccount(null, null), true);
    assert.equal(isCaptureVisibleToAccount(12, null), false);
    assert.equal(isCaptureVisibleToAccount(19, null), false);
  });

  it('shows Resident A only Resident A captures and hides unbound captures', () => {
    assert.deepEqual(captureOwnerFilter(12), {
      clause: 'account_user_id = ?',
      parameters: [12],
    });
    assert.equal(isCaptureVisibleToAccount(12, 12), true);
    assert.equal(isCaptureVisibleToAccount(null, 12), false);
    assert.equal(isCaptureVisibleToAccount(19, 12), false);
  });

  it('shows Resident B only Resident B captures and hides unbound captures', () => {
    assert.equal(isCaptureVisibleToAccount(19, 19), true);
    assert.equal(isCaptureVisibleToAccount(null, 19), false);
    assert.equal(isCaptureVisibleToAccount(12, 19), false);
  });

  it('does not expose prior account details after account switching', () => {
    const selectedCapture = { account_user_id: 12 };
    assert.equal(isCaptureVisibleToAccount(selectedCapture.account_user_id, 12), true);
    assert.equal(isCaptureVisibleToAccount(selectedCapture.account_user_id, 19), false);
    assert.equal(isCaptureVisibleToAccount(selectedCapture.account_user_id, null), false);
  });

  it('claims only explicitly selected unbound captures and preserves photo references', async () => {
    const database = createClaimDatabase(captures);
    const confirmed = await runClaimAfterConfirmation(
      async () => true,
      () => claimUnboundCaptureRows(database, ['offline-1', 'resident-a'], 19),
    );

    assert.equal(confirmed, 1);
    assert.deepEqual(database.rows, [
      { capture_id: 'offline-1', account_user_id: 19, photo_uri: 'captures/1.jpg' },
      { capture_id: 'resident-a', account_user_id: 12, photo_uri: 'captures/a.jpg' },
      { capture_id: 'resident-b', account_user_id: 19, photo_uri: 'captures/b.jpg' },
    ]);
  });

  it('can explicitly claim all unbound captures', async () => {
    const database = createClaimDatabase([
      captures[0],
      { capture_id: 'offline-2', account_user_id: null, photo_uri: 'captures/2.jpg' },
    ]);

    assert.equal(await claimUnboundCaptureRows(database, null, 12), 2);
    assert.deepEqual(database.rows.map((row) => row.account_user_id), [12, 12]);
  });

  it('leaves ownership unchanged when claiming is cancelled', async () => {
    const database = createClaimDatabase(captures);
    let claimAttempted = false;
    const result = await runClaimAfterConfirmation(
      async () => false,
      async () => {
        claimAttempted = true;
        return claimUnboundCaptureRows(database, null, 12);
      },
    );

    assert.equal(result, null);
    assert.equal(claimAttempted, false);
    assert.deepEqual(database.rows, captures);
  });

  it('never reassigns captures already bound to another resident', async () => {
    const database = createClaimDatabase(captures);
    assert.equal(await claimUnboundCaptureRows(database, ['resident-a'], 19), 0);
    assert.equal(database.rows[1].account_user_id, 12);
    assert.equal(database.rows[1].photo_uri, 'captures/a.jpg');
  });

  it('rolls back a partially interrupted claim transaction', async () => {
    const database = createClaimDatabase([
      captures[0],
      { capture_id: 'offline-2', account_user_id: null, photo_uri: 'captures/2.jpg' },
    ], 2);

    await assert.rejects(
      claimUnboundCaptureRows(database, ['offline-1', 'offline-2'], 12),
      /simulated interrupted claim/,
    );
    assert.deepEqual(database.rows.map((row) => row.account_user_id), [null, null]);
    assert.deepEqual(database.rows.map((row) => row.photo_uri), ['captures/1.jpg', 'captures/2.jpg']);
  });

  it('adds the nullable ownership column without dropping legacy captures', async () => {
    const columns = ['capture_id', 'captured_at', 'photo_uri'];
    const legacyCaptures = [
      { capture_id: 'offline-1', photo_uri: 'captures/offline-1.jpg' },
    ];
    const statements = [];
    const database = {
      async getAllAsync() {
        return columns.map((name) => ({ name }));
      },
      async execAsync(statement) {
        statements.push(statement);
        if (statement.includes('ALTER TABLE captures ADD COLUMN account_user_id')) {
          columns.push('account_user_id');
          legacyCaptures.forEach((capture) => { capture.account_user_id = null; });
        }
      },
    };

    await ensureCaptureOwnershipSchema(database);
    await ensureCaptureOwnershipSchema(database);

    assert.equal(statements.filter((sql) => sql.includes('ALTER TABLE')).length, 1);
    assert.equal(statements.filter((sql) => sql.includes('CREATE INDEX')).length, 2);
    assert.deepEqual(legacyCaptures, [{
      capture_id: 'offline-1',
      photo_uri: 'captures/offline-1.jpg',
      account_user_id: null,
    }]);
  });
});
