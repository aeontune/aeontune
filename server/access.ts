import type { Pool } from 'pg';

export interface UserAccess {
  administrator: boolean;
  aiBeta: boolean;
}

export interface AccessAccount extends UserAccess {
  subject: string;
  email: string;
  loginBlocked: boolean;
}

export const ACCOUNT_PAGE_SIZE = 25;
type AdminChange = 'updated' | 'forbidden' | 'missing' | 'protected';

export interface AccessStore {
  getAccess(subject: string): Promise<UserAccess>;
  findAccounts(actor: string, email: string): Promise<AccessAccount[] | undefined>;
  listAccounts(actor: string, after?: string): Promise<AccessAccount[] | undefined>;
  setLoginBlocked(actor: string, subject: string, blocked: boolean): Promise<AdminChange>;
  setAdministrator(actor: string, subject: string, enabled: boolean): Promise<AdminChange>;
  setBetaAccess(
    actor: string,
    subject: string,
    enabled: boolean,
  ): Promise<'updated' | 'forbidden' | 'missing'>;
}

export class PostgresAccessStore implements AccessStore {
  constructor(private readonly pool: Pool) {}

  async getAccess(subject: string): Promise<UserAccess> {
    const { rows } = await this.pool.query<UserAccess>(
      'SELECT administrator, ai_beta AS "aiBeta" FROM auth_user_access WHERE google_subject = $1',
      [subject],
    );
    return rows[0] ?? { administrator: false, aiBeta: false };
  }

  async findAccounts(actor: string, email: string) {
    return this.readAccounts(actor, email, null, null);
  }

  async listAccounts(actor: string, after?: string) {
    return this.readAccounts(actor, null, after ?? null, ACCOUNT_PAGE_SIZE + 1);
  }

  private async readAccounts(
    actor: string,
    email: string | null,
    after: string | null,
    limit: number | null,
  ) {
    const { rows } = await this.pool.query<{ accounts: AccessAccount[] }>(
      `SELECT ARRAY(
         SELECT json_build_object(
           'subject', users.google_subject, 'email', users.email,
           'aiBeta', COALESCE(access.ai_beta, false), 'administrator', COALESCE(access.administrator, false),
           'loginBlocked', users.login_blocked
         )
         FROM auth_users AS users
         LEFT JOIN auth_user_access AS access USING (google_subject)
         WHERE ($2::text IS NULL OR lower(users.email) = lower($2))
           AND ($3::text IS NULL OR users.google_subject > $3)
         ORDER BY users.google_subject
         LIMIT $4
       ) AS accounts
       FROM auth_user_access AS administrator
       JOIN auth_users AS actor USING (google_subject)
       WHERE administrator.google_subject = $1 AND administrator.administrator AND NOT actor.login_blocked`,
      [actor, email, after, limit],
    );
    return rows[0]?.accounts;
  }

  async setLoginBlocked(actor: string, subject: string, blocked: boolean) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('aeontune-account-administration'))",
      );
      const { rows } = await client.query<{
        authorized: boolean;
        changed: boolean;
        protected: boolean;
      }>(
        `WITH actor AS (
           SELECT 1 FROM auth_user_access JOIN auth_users USING (google_subject)
           WHERE google_subject = $1 AND administrator AND NOT login_blocked
         ), protected AS (
           SELECT 1 FROM auth_user_access WHERE google_subject = $2 AND administrator
         ), changed AS (
           UPDATE auth_users SET login_blocked = $3 WHERE google_subject = $2
             AND EXISTS (SELECT 1 FROM actor) AND NOT EXISTS (SELECT 1 FROM protected)
           RETURNING google_subject
         )
         SELECT EXISTS (SELECT 1 FROM actor) AS authorized,
           EXISTS (SELECT 1 FROM changed) AS changed,
           EXISTS (SELECT 1 FROM protected) AS protected`,
        [actor, subject, blocked],
      );
      const result = rows[0];
      // The update serializes with session creation. Delete with a fresh transaction snapshot.
      if (result.changed && blocked) {
        await client.query('DELETE FROM auth_sessions WHERE google_subject = $1', [subject]);
      }
      await client.query('COMMIT');
      if (!result.authorized) return 'forbidden';
      if (result.protected) return 'protected';
      return result.changed ? 'updated' : 'missing';
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async setAdministrator(actor: string, subject: string, enabled: boolean) {
    const { rows } = await this.pool.query<{ result: AdminChange }>(
      'SELECT public.set_account_administrator($1, $2, $3) AS result',
      [actor, subject, enabled],
    );
    return rows[0].result;
  }

  async setBetaAccess(actor: string, subject: string, enabled: boolean) {
    const { rows } = await this.pool.query<{ administrator: boolean; changed: boolean }>(
      `WITH actor AS (
         SELECT 1 FROM auth_user_access JOIN auth_users USING (google_subject)
         WHERE google_subject = $1 AND administrator AND NOT login_blocked
       ), changed AS (
         INSERT INTO auth_user_access (google_subject, ai_beta)
         SELECT google_subject, $3 FROM auth_users WHERE google_subject = $2
           AND EXISTS (SELECT 1 FROM actor)
         ON CONFLICT (google_subject) DO UPDATE SET ai_beta = EXCLUDED.ai_beta
         RETURNING 1
       )
       SELECT EXISTS (SELECT 1 FROM actor) AS administrator,
              EXISTS (SELECT 1 FROM changed) AS changed`,
      [actor, subject, enabled],
    );
    if (!rows[0].administrator) return 'forbidden';
    return rows[0].changed ? 'updated' : 'missing';
  }
}
