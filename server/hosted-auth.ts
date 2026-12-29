import { Pool } from 'pg';
import { PostgresAccessStore } from './access.js';
import { PostgresAiUsageStore } from './ai-usage.js';
import { createGoogleIdentityProvider } from './google-oidc.js';
import { PostgresSessionStore } from './postgres-session-store.js';
import { startSessionCleanup } from './session-cleanup.js';

const TEST_FRONTEND = 'https://previews.aeontune.com';
const TEST_API = 'https://api-test.aeontune.com';
const TEST_SERVICE_ID = 'srv-dcbergq9lscs73eh9rjg';
const TEST_DATABASE = 'aeontune_testing';
const PRODUCTION_FRONTEND = 'https://aeontune.com';
const PRODUCTION_API = 'https://api.aeontune.com';
const PRODUCTION_SERVICE_ID = 'srv-dcbelvqfngtc73bsj2f0';
const PRODUCTION_DATABASE = 'aeontune_production';

export function readTestAuthSettings(env: NodeJS.ProcessEnv) {
  if (env.RENDER_SERVICE_ID !== TEST_SERVICE_ID) return undefined;
  if (
    !/^[0-9a-f]{40}$/.test(env.AUTH_TEST_REVIEWED_SHA ?? '') ||
    env.AUTH_TEST_REVIEWED_SHA !== env.RENDER_GIT_COMMIT
  ) {
    throw new Error('The running test commit does not match AUTH_TEST_REVIEWED_SHA.');
  }
  const preview = env.AUTH_TEST_PREVIEW_PR;
  if (!preview || !/^[1-9][0-9]*$/.test(preview)) {
    throw new Error('Hosted test authentication requires a reviewed PR number.');
  }
  const allowedEmails = new Set(
    (env.ALLOWED_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
  if (
    allowedEmails.size === 0 ||
    [...allowedEmails].some((email) => email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email))
  ) {
    throw new Error('Set ALLOWED_EMAILS to the complete email addresses of invited testers.');
  }
  return {
    ...connectionSettings(env, TEST_DATABASE),
    frontendOrigin: TEST_FRONTEND,
    callbackUrl: TEST_API + '/auth/google/callback',
    frontendPath: `/pr-${preview}/`,
    allowedEmails,
  };
}

export function readProductionAuthSettings(env: NodeJS.ProcessEnv) {
  if (env.AUTH_PRODUCTION_ENABLED !== 'true') return undefined;
  if (env.RENDER_SERVICE_ID !== PRODUCTION_SERVICE_ID) {
    throw new Error('Production authentication requires the AeonTune Render production service.');
  }
  return {
    ...connectionSettings(env, PRODUCTION_DATABASE),
    frontendOrigin: PRODUCTION_FRONTEND,
    callbackUrl: PRODUCTION_API + '/auth/google/callback',
  };
}

function connectionSettings(env: NodeJS.ProcessEnv, database: string) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error('Set the Google OAuth credentials.');

  let url: URL;
  try {
    url = new URL(env.DATABASE_URL ?? '');
  } catch {
    throw new Error('Set DATABASE_URL to the authentication runtime connection.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/' + database ||
    !/^dpg-[a-z0-9-]+(?:\.frankfurt-postgres\.render\.com)?$/.test(url.hostname) ||
    !url.username ||
    !url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(`DATABASE_URL must target ${database} on Render without URL options.`);
  }
  return { clientId, clientSecret, url, database };
}

export async function createHostedAuth(env: NodeJS.ProcessEnv) {
  const production = readProductionAuthSettings(env);
  const preview = production ? undefined : readTestAuthSettings(env);
  const settings = production ?? preview;
  if (!settings) return undefined;

  const { clientId, clientSecret, url, database, callbackUrl, frontendOrigin } = settings;
  const label = preview ? 'Test' : 'Production';
  const pool = new Pool({
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    database,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: url.hostname.includes('.') ? { rejectUnauthorized: true } : false,
    options: '-c search_path=public',
    max: 4,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
  });
  pool.on('error', () => console.error(`${label} authentication database connection interrupted.`));
  try {
    const { rows } = await pool
      .query<{ restricted: boolean }>(
        `
        SELECT current_database() = $1
          AND NOT has_column_privilege('auth_user_access', 'administrator', 'INSERT')
          AND NOT has_column_privilege('auth_user_access', 'administrator', 'UPDATE')
          AND NOT has_table_privilege('auth_user_access', 'DELETE')
          AND ($2::boolean OR (
            NOT has_schema_privilege('public', 'CREATE')
            AND has_function_privilege('public.set_account_administrator(text, text, boolean)', 'EXECUTE')
            AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user
              AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
              AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid))
          )) AS restricted
      `,
        [database, Boolean(preview)],
      )
      .catch(() => {
        throw new Error(
          `${label} authentication could not connect to PostgreSQL or check the auth_user_access table.`,
        );
      });
    if (!rows[0]?.restricted) {
      throw new Error(
        `${label} DATABASE_URL must use a restricted runtime role with the required authentication grants.`,
      );
    }
    const store = new PostgresSessionStore(pool);
    await store.purgeExpired().catch(() => {
      throw new Error(
        `${label} authentication could not delete expired login transactions and sessions.`,
      );
    });
    const provider = await createGoogleIdentityProvider({ clientId, clientSecret, callbackUrl });
    startSessionCleanup(store, label);
    return {
      frontendOrigin,
      ...(preview
        ? { frontendPath: preview.frontendPath, allowedEmails: preview.allowedEmails }
        : {}),
      callbackUrl,
      provider,
      store,
      access: new PostgresAccessStore(pool),
      usage: new PostgresAiUsageStore(pool),
      loginRequestsPerMinute: 60,
    };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
