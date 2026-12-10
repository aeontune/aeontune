import type { Pool } from 'pg';
import type { Identity, LoginTransaction, SessionStore } from './auth.js';

export class PostgresSessionStore implements SessionStore {
  constructor(private readonly pool: Pool) {}

  async saveLogin(id: string, value: LoginTransaction, expires: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO auth_login_transactions (id_digest, state, nonce, verifier, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, value.state, value.nonce, value.verifier, new Date(expires)],
    );
  }

  async consumeLogin(id: string): Promise<LoginTransaction | undefined> {
    const { rows } = await this.pool.query<LoginTransaction>(
      `WITH consumed AS (
         DELETE FROM auth_login_transactions WHERE id_digest = $1
         RETURNING state, nonce, verifier, expires_at
       )
       SELECT state, nonce, verifier FROM consumed WHERE expires_at > statement_timestamp()`,
      [id],
    );
    return rows[0];
  }

  async saveSession(id: string, value: Identity, expires: number): Promise<boolean> {
    if (value.emailVerified !== true) throw new Error('Unverified identity');
    const result = await this.pool.query(
      `WITH saved_user AS (
         INSERT INTO auth_users (google_subject, email) VALUES ($2, $3)
         ON CONFLICT (google_subject) DO UPDATE SET email = EXCLUDED.email
         WHERE NOT auth_users.login_blocked
         RETURNING google_subject
       )
       INSERT INTO auth_sessions (id_digest, google_subject, expires_at)
       SELECT $1, google_subject, $4 FROM saved_user`,
      [id, value.subject, value.email, new Date(expires)],
    );
    return result.rowCount === 1;
  }

  async getSession(id: string): Promise<Identity | undefined> {
    const { rows } = await this.pool.query<Identity>(
      `SELECT users.google_subject AS subject, users.email, true AS "emailVerified"
       FROM auth_sessions AS sessions
       JOIN auth_users AS users USING (google_subject)
       WHERE sessions.id_digest = $1 AND sessions.expires_at > statement_timestamp()
         AND NOT users.login_blocked`,
      [id],
    );
    return rows[0];
  }

  async revokeSession(id: string): Promise<void> {
    await this.pool.query('DELETE FROM auth_sessions WHERE id_digest = $1', [id]);
  }

  async purgeExpired(): Promise<void> {
    await this.pool.query(
      `WITH expired_logins AS (
         DELETE FROM auth_login_transactions WHERE expires_at <= statement_timestamp()
       )
       DELETE FROM auth_sessions WHERE expires_at <= statement_timestamp()`,
    );
  }
}
