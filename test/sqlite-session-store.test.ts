import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Identity } from '../server/auth.js';
import { SqliteSessionStore } from '../server/sqlite-session-store.js';

const transaction = { state: 'test-state', nonce: 'test-nonce', verifier: 'test-verifier' };
const digest = () => createHash('sha256').update(randomUUID()).digest('hex');
const identity = (subject = randomUUID()): Identity => ({
  subject,
  email: 'user@example.com',
  emailVerified: true,
});
const future = () => Date.now() + 60_000;

describe('SQLite authentication storage', () => {
  let directory: string;
  let databasePath: string;
  let db: DatabaseSync;
  let store: SqliteSessionStore;

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'aeontune-auth-'));
    databasePath = join(directory, 'auth.sqlite');
    db = new DatabaseSync(databasePath);
    store = new SqliteSessionStore(db);
    const migration = new URL('../server/migrations/0001-auth-storage.sql', import.meta.url);
    db.exec(readFileSync(migration, 'utf8'));
  });

  afterAll(() => {
    db?.close();
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it('atomically consumes an unexpired login at most once across separate connections', async () => {
    const otherDb = new DatabaseSync(databasePath);
    try {
      const login = digest();
      await store.saveLogin(login, transaction, future());
      const otherStore = new SqliteSessionStore(otherDb);
      const outcomes = await Promise.all([
        store.consumeLogin(login),
        otherStore.consumeLogin(login),
      ]);
      expect(outcomes.filter((outcome) => outcome !== undefined)).toEqual([transaction]);
      expect(await store.consumeLogin(login)).toBeUndefined();
    } finally {
      otherDb.close();
    }
  });

  it('discards expired login transactions upon consumption', async () => {
    const login = digest();
    await store.saveLogin(login, transaction, Date.now() - 1000);
    expect(await store.consumeLogin(login)).toBeUndefined();
    expect(
      db.prepare('SELECT 1 FROM auth_login_transactions WHERE id_digest = ?').get(login),
    ).toBeUndefined();
  });

  it('persists sessions after closing the writer connection and revokes them for all connections', async () => {
    const session = digest();
    const user = identity();
    const otherDb = new DatabaseSync(databasePath);
    try {
      await new SqliteSessionStore(otherDb).saveSession(session, user, future());
    } finally {
      otherDb.close();
    }
    expect(await store.getSession(session)).toEqual(user);
    await store.revokeSession(session);
    await store.revokeSession(session);
    expect(await store.getSession(session)).toBeUndefined();
    expect(
      db.prepare('SELECT email FROM auth_users WHERE google_subject = ?').get(user.subject),
    ).toEqual({ email: user.email });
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
    ).rejects.toThrow('UNIQUE constraint failed');
    expect(await store.getSession(session)).toEqual(user);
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
      db.prepare('SELECT 1 FROM auth_sessions WHERE id_digest = ?').get(expired),
    ).toBeUndefined();
    expect(
      db.prepare('SELECT 1 FROM auth_login_transactions WHERE id_digest = ?').get(expiredLogin),
    ).toBeUndefined();
    expect(
      db.prepare('SELECT 1 AS present FROM auth_users WHERE google_subject = ?').get(user.subject),
    ).toEqual({ present: 1 });
  });
});
