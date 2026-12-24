// Runs when the server starts, before it answers any request: encrypts what is still
// readable in the database. Does nothing when everything already is.
import { Client, PoolClient, types } from 'pg';
import { PREFIX, REF_PREFIX, decrypt, emailIndex, encrypt, importIndex, isEncrypted } from '@/lib/crypto';

const COLUMNS: [table: string, column: string, where?: string][] = [
  ['users', 'email'],
  ['users', 'first_name'],
  ['users', 'last_name'],
  ['wallets', 'name'],
  ['wallets', 'description'],
  ['transactions', 'description'],
  ['transactions', 'category'],
  ['transactions', 'amount'],
  ['wallets', 'initial_balance'],
  // System categories are the same for everyone: nothing to hide
  ['categories', 'name', 'NOT is_system'],
];
const LOCK = 7_203_118;
const CHECK = 'grigou';

type Db = Client | PoolClient;

/**
 * The key must be the one the data was encrypted with: with another, new data would be mixed with old.
 * Returns true the very first time, when nothing is encrypted yet.
 */
async function checkKey(db: Db): Promise<boolean> {
  const { rows } = await db.query('SELECT value FROM encryption_check');
  if (rows.length === 0) {
    const { rows: [any] } = await db.query(`SELECT EXISTS (SELECT 1 FROM users WHERE email_index IS NOT NULL) AS found`);
    if (any.found) throw new Error('encryption_check is empty but the data is encrypted');
    await db.query('INSERT INTO encryption_check (value) VALUES ($1)', [encrypt(CHECK)]);
    return true;
  }
  encrypt(CHECK); // a missing key gives its own message
  let ok = false;
  try {
    ok = decrypt(rows[0].value) === CHECK;
  } catch { /* wrong key */ }
  if (!ok) throw new Error('The data key is not the one this database was encrypted with');
  return false;
}

/** Amounts were numbers for the database. Done here rather than in a migration: the site is stopped. */
async function amountsAsText(db: Db) {
  const { rows } = await db.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'amount' AND data_type = 'numeric'`
  );
  if (rows.length === 0) return;
  await db.query(`ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_amount_check, ALTER COLUMN amount TYPE TEXT`);
  await db.query(`ALTER TABLE wallets ALTER COLUMN initial_balance DROP DEFAULT, ALTER COLUMN initial_balance TYPE TEXT`);
}

async function encryptColumn(db: Db, first: boolean, table: string, column: string, where = 'TRUE'): Promise<number> {
  // The first time, everything is readable, even a text that would look encrypted
  const { rows } = await db.query(
    `SELECT id, ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL ${first ? '' : `AND ${column} NOT LIKE '${PREFIX}%'`} AND ${where}`
  );
  if (rows.length === 0) return 0;
  const values = rows.map((r) => encrypt(r.value as string));
  await db.query(
    `UPDATE ${table} AS t SET ${column} = v.value FROM unnest($1::int[], $2::text[]) AS v(id, value) WHERE t.id = v.id`,
    [rows.map((r) => r.id), values]
  );
  // Read back what was really stored
  const stored = await db.query(`SELECT id, ${column} AS value FROM ${table} WHERE id = ANY($1::int[])`, [rows.map((r) => r.id)]);
  const before = new Map(rows.map((r) => [r.id, r.value]));
  for (const r of stored.rows) {
    if (!isEncrypted(r.value) || decrypt(r.value) !== before.get(r.id)) throw new Error(`${table}.${column}: row ${r.id} does not read back the same`);
  }
  return rows.length;
}

async function encryptExisting() {
  // Own connection: here the values are wanted as they are stored
  const db = new Client({ connectionString: process.env.DATABASE_URL, types });
  await db.connect();
  try {
    await db.query('BEGIN'); // all or nothing
    await db.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
    const first = await checkKey(db);
    // Not a change made by the users: updated_at stays as it is
    await db.query(`SET LOCAL session_replication_role = replica`);

    const users = await db.query(`SELECT id, email FROM users WHERE email_index IS NULL`);
    for (const u of users.rows) {
      await db.query('UPDATE users SET email_index = $1 WHERE id = $2', [emailIndex(first || !isEncrypted(u.email) ? u.email : decrypt(u.email)), u.id]);
    }

    await amountsAsText(db);
    let count = 0;
    for (const [table, column, where] of COLUMNS) count += await encryptColumn(db, first, table, column, where);

    const refs = await db.query(`SELECT id, import_ref FROM transactions WHERE import_ref IS NOT NULL AND import_ref NOT LIKE '${REF_PREFIX}%'`);
    if (refs.rows.length > 0) {
      await db.query(
        `UPDATE transactions AS t SET import_ref = v.ref FROM unnest($1::int[], $2::text[]) AS v(id, ref) WHERE t.id = v.id`,
        [refs.rows.map((r) => r.id), refs.rows.map((r) => importIndex(r.import_ref))]
      );
    }

    // The activity log keeps what was done, not the e-mail, and forgets the IP address after a while
    await db.query(`UPDATE audit_logs SET details = details - 'email' WHERE details ? 'email'`);
    for (const table of ['audit_logs', 'password_reset_tokens']) {
      await db.query(
        `UPDATE ${table} SET ip_address = NULL, user_agent = NULL
         WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '90 days' AND (ip_address IS NOT NULL OR user_agent IS NOT NULL)`
      );
    }
    await db.query('COMMIT');
    if (count + refs.rows.length > 0) {
      console.log(`Encryption: ${count} values and ${refs.rows.length} import references encrypted`);
      // The old versions of the rows are still in the files until they are rewritten
      for (const table of ['users', 'wallets', 'transactions', 'categories', 'audit_logs']) await db.query(`VACUUM FULL ${table}`);
    }
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}

/** The way back, before going to an older version: DECRYPT_DATA=1 makes everything readable again, then stops. */
async function decryptAll() {
  const db = new Client({ connectionString: process.env.DATABASE_URL, types });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
    if (await checkKey(db)) throw new Error('This database is not encrypted');
    await db.query(`SET LOCAL session_replication_role = replica`);
    for (const [table, column] of COLUMNS) {
      const { rows } = await db.query(`SELECT id, ${column} AS value FROM ${table} WHERE ${column} LIKE '${PREFIX}%'`);
      await db.query(
        `UPDATE ${table} AS t SET ${column} = v.value FROM unnest($1::int[], $2::text[]) AS v(id, value) WHERE t.id = v.id`,
        [rows.map((r) => r.id), rows.map((r) => decrypt(r.value))]
      );
    }
    await db.query(`ALTER TABLE transactions ALTER COLUMN amount TYPE NUMERIC(10,2) USING amount::numeric, ADD CONSTRAINT transactions_amount_check CHECK (amount > 0)`);
    await db.query(`ALTER TABLE wallets ALTER COLUMN initial_balance TYPE NUMERIC(15,2) USING initial_balance::numeric, ALTER COLUMN initial_balance SET DEFAULT 0`);
    // Next start with encryption: as the first time
    await db.query('UPDATE users SET email_index = NULL');
    await db.query('DELETE FROM encryption_check');
    await db.query('COMMIT');
    console.log('Encryption: everything is readable again. Start the older version now.');
  } finally {
    await db.end(); // an open transaction is rolled back
  }
}

/** Better no site than one that mixes readable and encrypted data. */
export async function encryptExistingOrExit() {
  try {
    if (process.env.DECRYPT_DATA === '1') {
      await decryptAll();
      process.exit(0);
    }
    await encryptExisting();
  } catch (error) {
    console.error('Encryption: the server cannot start.', error);
    process.exit(1);
  }
}
