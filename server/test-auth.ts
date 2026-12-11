import { Pool } from 'pg';
import { PostgresAccessStore } from './access.js';
import { createGoogleIdentityProvider } from './google-oidc.js';
import { PostgresSessionStore } from './postgres-session-store.js';

const TEST_FRONTEND = 'https://previews.aeontune.com';
const TEST_API = 'https://api-test.aeontune.com';
const TEST_SERVICE_ID = 'srv-dcbergq9lscs73eh9rjg';
const TEST_DATABASE = 'aeontune_testing';

export function readTestAuthSettings(env: NodeJS.ProcessEnv) {
  if (env.AUTH_TEST_ENABLED !== 'true') return undefined;
  if (env.RENDER_SERVICE_ID !== TEST_SERVICE_ID) {
    throw new Error('Hosted test authentication requires the AeonTune Render test service.');
  }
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
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error('Set the test Google OAuth credentials.');

  let url: URL;
  try {
    url = new URL(env.DATABASE_URL ?? '');
  } catch {
    throw new Error('Set DATABASE_URL to the test database runtime connection.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/' + TEST_DATABASE ||
    !/^dpg-[a-z0-9-]+(?:\.frankfurt-postgres\.render\.com)?$/.test(url.hostname) ||
    !url.username ||
    !url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('DATABASE_URL must target the Render test database without URL options.');
  }
  return { allowedEmails, clientId, clientSecret, url, frontendPath: `/pr-${preview}/` };
}

export async function createTestAuth(env: NodeJS.ProcessEnv) {
  const settings = readTestAuthSettings(env);
  if (!settings) return undefined;

  const { allowedEmails, clientId, clientSecret, url } = settings;
  const pool = new Pool({
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    database: TEST_DATABASE,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: url.hostname.includes('.') ? { rejectUnauthorized: true } : false,
    options: '-c search_path=public',
    max: 4,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
  });
  pool.on('error', () => console.error('Test authentication database connection interrupted.'));
  try {
    const { rows } = await pool
      .query<{ restricted: boolean }>(
        `
        SELECT current_database() = 'aeontune_testing'
          AND NOT has_column_privilege('auth_user_access', 'administrator', 'INSERT')
          AND NOT has_column_privilege('auth_user_access', 'administrator', 'UPDATE')
          AND NOT has_table_privilege('auth_user_access', 'DELETE') AS restricted
      `,
      )
      .catch(() => {
        throw new Error(
          'Test authentication could not connect to PostgreSQL or check the auth_user_access table.',
        );
      });
    if (!rows[0]?.restricted) {
      throw new Error(
        'Test DATABASE_URL must use a restricted runtime role without administrator write access.',
      );
    }
    const store = new PostgresSessionStore(pool);
    await store.purgeExpired().catch(() => {
      throw new Error(
        'Test authentication could not delete expired login transactions and sessions.',
      );
    });
    const callbackUrl = TEST_API + '/auth/google/callback';
    const provider = await createGoogleIdentityProvider({ clientId, clientSecret, callbackUrl });
    return {
      frontendOrigin: TEST_FRONTEND,
      frontendPath: settings.frontendPath,
      callbackUrl,
      provider,
      store,
      access: new PostgresAccessStore(pool),
      allowedEmails,
      loginRequestsPerMinute: 60,
    };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
