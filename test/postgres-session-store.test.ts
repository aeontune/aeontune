import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresAccessStore } from '../server/access.js';
import type { Identity } from '../server/auth.js';
import { PostgresSessionStore } from '../server/postgres-session-store.js';

const connectionString = process.env.AUTH_TEST_DATABASE_URL;
const transaction = { state: 'test-state', nonce: 'test-nonce', verifier: 'test-verifier' };
const digest = () => createHash('sha256').update(randomUUID()).digest('hex');
const identity = (subject = randomUUID()): Identity => ({
  subject,
  email: 'user@example.com',
  emailVerified: true,
});
const future = () => Date.now() + 60_000;

describe.skipIf(!connectionString)('PostgreSQL authentication storage', () => {
  const schema = 'auth_test_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  const options = { connectionString, options: `-c search_path=${schema}` };
  const pool = new Pool(options);
  const store = new PostgresSessionStore(pool);

  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA ${schema}`);
    const migration = new URL('../server/migrations/0001-auth-storage.sql', import.meta.url);
    await pool.query(await readFile(migration, 'utf8'));
    for (const file of ['0002-user-access.sql', '0003-login-block.sql']) {
      const sql = await readFile(new URL('../server/migrations/' + file, import.meta.url), 'utf8');
      await pool.query(sql.replaceAll('public.', schema + '.'));
    }
  });

  afterAll(async () => {
    await pool.end();
    try {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  });

  it('atomically consumes an unexpired login at most once across separate pools', async () => {
    const otherPool = new Pool(options);
    try {
      const login = digest();
      await store.saveLogin(login, transaction, future());
      const otherStore = new PostgresSessionStore(otherPool);
      const outcomes = await Promise.all([
        store.consumeLogin(login),
        otherStore.consumeLogin(login),
      ]);
      expect(outcomes.filter((outcome) => outcome !== undefined)).toEqual([transaction]);
      expect(await store.consumeLogin(login)).toBeUndefined();
    } finally {
      await otherPool.end();
    }
  });

  it('discards expired login transactions upon consumption', async () => {
    const login = digest();
    await store.saveLogin(login, transaction, Date.now() - 1000);
    expect(await store.consumeLogin(login)).toBeUndefined();
    const result = await pool.query('SELECT 1 FROM auth_login_transactions WHERE id_digest = $1', [
      login,
    ]);
    expect(result.rowCount).toBe(0);
  });

  it('persists sessions across pool restarts and revokes them for all connections', async () => {
    const session = digest();
    const user = identity();
    const otherPool = new Pool(options);
    try {
      await new PostgresSessionStore(otherPool).saveSession(session, user, future());
    } finally {
      await otherPool.end();
    }
    expect(await store.getSession(session)).toEqual(user);
    await store.revokeSession(session);
    await store.revokeSession(session);
    expect(await store.getSession(session)).toBeUndefined();
    const result = await pool.query('SELECT email FROM auth_users WHERE google_subject = $1', [
      user.subject,
    ]);
    expect(result.rows).toEqual([{ email: user.email }]);
  });

  it('keys identities by Google subject and updates email without merging two subjects', async () => {
    const first = identity();
    const second = identity();
    const firstSession = digest();
    const secondSession = digest();
    await store.saveSession(firstSession, first, future());
    await store.saveSession(secondSession, second, future());
    const changed = { ...first, email: 'updated@example.com' };
    await store.saveSession(digest(), changed, future());
    expect(await store.getSession(firstSession)).toEqual(changed);
    expect(await store.getSession(secondSession)).toEqual(second);
  });

  it('rolls back the user update when the session insert fails', async () => {
    const user = identity();
    const session = digest();
    await store.saveSession(session, user, future());
    await expect(
      store.saveSession(session, { ...user, email: 'updated@example.com' }, future()),
    ).rejects.toMatchObject({ code: '23505' });
    expect(await store.getSession(session)).toEqual(user);
  });

  it('lets only an active administrator block an account, ending its sessions until sign-in is restored', async () => {
    const access = new PostgresAccessStore(pool);
    const [administrator, user, other] = [identity(), identity(), identity()];
    const [first, second, otherSession] = [digest(), digest(), digest()];
    await store.saveSession(digest(), administrator, future());
    await store.saveSession(first, user, future());
    await store.saveSession(second, user, future());
    await store.saveSession(otherSession, other, future());
    await pool.query(
      'INSERT INTO auth_user_access (google_subject, administrator) VALUES ($1, true)',
      [administrator.subject],
    );

    expect(await access.setLoginBlocked(other.subject, user.subject, true)).toBe('forbidden');
    expect(await store.getSession(first)).toEqual(user);
    expect(await access.setLoginBlocked(administrator.subject, user.subject, true)).toBe('updated');
    expect(await store.getSession(first)).toBeUndefined();
    expect(await store.getSession(second)).toBeUndefined();
    expect(await store.getSession(otherSession)).toEqual(other);
    expect(await store.saveSession(digest(), user, future())).toBe(false);

    expect(await access.setLoginBlocked(administrator.subject, user.subject, false)).toBe(
      'updated',
    );
    expect(await store.getSession(first)).toBeUndefined();
    const fresh = digest();
    expect(await store.saveSession(fresh, user, future())).toBe(true);
    expect(await store.getSession(fresh)).toEqual(user);
  });

  it('grants and removes administrator rights without allowing self-changes or blocked targets', async () => {
    const access = new PostgresAccessStore(pool);
    const [administrator, user] = [identity(), identity()];
    await store.saveSession(digest(), administrator, future());
    await store.saveSession(digest(), user, future());
    await pool.query(
      'INSERT INTO auth_user_access (google_subject, administrator) VALUES ($1, true)',
      [administrator.subject],
    );
    // The access store calls the function in public; this suite installs it in a private schema.
    const setAdministrator = async (actor: string, target: string, enabled: boolean) =>
      (
        await pool.query<{ result: string }>(
          `SELECT ${schema}.set_account_administrator($1, $2, $3) AS result`,
          [actor, target, enabled],
        )
      ).rows[0].result;

    expect(await setAdministrator(user.subject, user.subject, true)).toBe('forbidden');
    expect(await setAdministrator(administrator.subject, administrator.subject, false)).toBe(
      'protected',
    );
    expect(await access.listAccounts(user.subject)).toBeUndefined();
    expect(await setAdministrator(administrator.subject, user.subject, true)).toBe('updated');
    expect(await access.getAccess(user.subject)).toEqual({ administrator: true, aiBeta: false });
    expect(await access.setLoginBlocked(administrator.subject, user.subject, true)).toBe(
      'protected',
    );
    expect(await setAdministrator(administrator.subject, user.subject, false)).toBe('updated');
    expect(await access.listAccounts(user.subject)).toBeUndefined();
    expect(await access.setLoginBlocked(administrator.subject, user.subject, true)).toBe('updated');
    expect(await setAdministrator(administrator.subject, user.subject, true)).toBe('protected');
  });

  it('purges expired logins and sessions without deleting users or valid entries', async () => {
    const active = digest();
    const expired = digest();
    const activeLogin = digest();
    const expiredLogin = digest();
    const user = identity();
    const past = Date.now() - 1000;
    await store.saveLogin(activeLogin, transaction, future());
    await store.saveLogin(expiredLogin, transaction, past);
    await store.saveSession(active, user, future());
    await store.saveSession(expired, user, past);
    expect(await store.getSession(expired)).toBeUndefined();

    await store.purgeExpired();
    expect(await store.consumeLogin(activeLogin)).toEqual(transaction);
    expect(await store.getSession(active)).toEqual(user);
    expect(
      (await pool.query('SELECT 1 FROM auth_sessions WHERE id_digest = $1', [expired])).rowCount,
    ).toBe(0);
    expect(
      (
        await pool.query('SELECT 1 FROM auth_login_transactions WHERE id_digest = $1', [
          expiredLogin,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (await pool.query('SELECT 1 FROM auth_users WHERE google_subject = $1', [user.subject]))
        .rowCount,
    ).toBe(1);
  });
});
