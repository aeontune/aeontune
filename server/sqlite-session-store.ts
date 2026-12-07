import type { DatabaseSync } from 'node:sqlite';
import type { Identity, LoginTransaction, SessionStore } from './auth.js';

export class SqliteSessionStore implements SessionStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  }

  async saveLogin(id: string, value: LoginTransaction, expires: number): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO auth_login_transactions (id_digest, state, nonce, verifier, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, value.state, value.nonce, value.verifier, expires);
  }

  async consumeLogin(id: string): Promise<LoginTransaction | undefined> {
    const row = this.db
      .prepare(
        `DELETE FROM auth_login_transactions WHERE id_digest = ?
         RETURNING state, nonce, verifier, expires_at`,
      )
      .get(id) as (LoginTransaction & { expires_at: number }) | undefined;
    if (!row || row.expires_at <= Date.now()) return undefined;
    return { state: row.state, nonce: row.nonce, verifier: row.verifier };
  }

  async saveSession(id: string, value: Identity, expires: number): Promise<void> {
    if (value.emailVerified !== true) throw new Error('Unverified identity');
    this.#writeTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO auth_users (google_subject, email) VALUES (?, ?)
           ON CONFLICT (google_subject) DO UPDATE SET email = excluded.email`,
        )
        .run(value.subject, value.email);
      this.db
        .prepare(
          'INSERT INTO auth_sessions (id_digest, google_subject, expires_at) VALUES (?, ?, ?)',
        )
        .run(id, value.subject, expires);
    });
  }

  async getSession(id: string): Promise<Identity | undefined> {
    const row = this.db
      .prepare(
        `SELECT users.google_subject AS subject, users.email
         FROM auth_sessions AS sessions
         JOIN auth_users AS users USING (google_subject)
         WHERE sessions.id_digest = ? AND sessions.expires_at > ?`,
      )
      .get(id, Date.now()) as Pick<Identity, 'subject' | 'email'> | undefined;
    return row && { ...row, emailVerified: true };
  }

  async revokeSession(id: string): Promise<void> {
    this.db.prepare('DELETE FROM auth_sessions WHERE id_digest = ?').run(id);
  }

  async purgeExpired(): Promise<void> {
    const now = Date.now();
    this.#writeTransaction(() => {
      this.db.prepare('DELETE FROM auth_login_transactions WHERE expires_at <= ?').run(now);
      this.db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
    });
  }

  #writeTransaction(write: () => void): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      write();
      this.db.exec('COMMIT');
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
