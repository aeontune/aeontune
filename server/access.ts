import type { Pool } from 'pg';

export interface UserAccess {
  administrator: boolean;
  aiBeta: boolean;
}

export interface AccessStore {
  getAccess(subject: string): Promise<UserAccess>;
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

  async setBetaAccess(actor: string, subject: string, enabled: boolean) {
    const { rows } = await this.pool.query<{ administrator: boolean; changed: boolean }>(
      `WITH actor AS (
         SELECT 1 FROM auth_user_access WHERE google_subject = $1 AND administrator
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
