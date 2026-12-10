import { randomBytes } from 'node:crypto';
import { URL } from 'node:url';
import pg from 'pg';

const ROLE = 'aeontune_testing_render_runtime';
const SERVICE_ID = 'srv-dcbergq9lscs73eh9rjg';
const DOMAIN = 'api-test.aeontune.com';

export class RuntimeSetupError extends Error {}

async function renderRequest(fetcher, key, path, body) {
  const response = await fetcher('https://api.render.com/v1/services/' + SERVICE_ID + path, {
    method: body ? 'PUT' : 'GET',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: globalThis.AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new RuntimeSetupError('Render rejected the test service configuration request.');
  return body ? undefined : response.json();
}

export async function provisionRole(client) {
  const password = randomBytes(32).toString('hex');
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('aeontune-test-render-runtime'))");
    const { rows } = await client.query(
      `SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) AS restricted
       FROM pg_roles WHERE rolname = $1`,
      [ROLE],
    );
    if (rows[0] && !rows[0].restricted) {
      throw new RuntimeSetupError(
        'The dedicated test role has unexpected privileges or memberships.',
      );
    }
    // The fixed role name and generated hexadecimal password are safe SQL literals.
    const operation = rows.length ? 'ALTER' : 'CREATE';
    await client.query(`${operation} ROLE ${ROLE} LOGIN NOINHERIT PASSWORD '${password}'`);
    const { rows: databases } = await client.query(
      `SELECT datname FROM pg_database
       WHERE datname = 'aeontune_production' AND has_database_privilege($1, oid, 'CONNECT')`,
      [ROLE],
    );
    if (databases.length) {
      throw new RuntimeSetupError('The test role can connect to the production database.');
    }
    await client.query(`
      GRANT CONNECT ON DATABASE aeontune_testing TO ${ROLE};
      GRANT USAGE ON SCHEMA public TO ${ROLE};
      GRANT SELECT, INSERT, UPDATE ON public.auth_users TO ${ROLE};
      GRANT SELECT, INSERT, DELETE ON public.auth_login_transactions, public.auth_sessions TO ${ROLE};
      GRANT SELECT, INSERT (google_subject, ai_beta), UPDATE (ai_beta)
        ON public.auth_user_access TO ${ROLE}
    `);
    const { rows: functions } = await client.query(
      "SELECT to_regprocedure('public.set_account_administrator(text,text,boolean)') AS installed",
    );
    if (functions[0]?.installed) {
      await client.query(
        `GRANT EXECUTE ON FUNCTION public.set_account_administrator(text, text, boolean) TO ${ROLE}`,
      );
    }
    await client.query('COMMIT');
    return password;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export async function prepareTestRuntime(
  client,
  connection,
  check,
  env,
  fetcher = globalThis.fetch,
) {
  const key = env.RENDER_API_KEY;
  if (env.RENDER_TEST_SERVICE_ID !== SERVICE_ID || !key) {
    throw new RuntimeSetupError('Set the Render key and exact AeonTune test service ID.');
  }
  const service = await renderRequest(fetcher, key, '');
  const domain = await renderRequest(fetcher, key, '/custom-domains/' + DOMAIN);
  if (
    service.id !== SERVICE_ID ||
    service.type !== 'web_service' ||
    domain.name !== DOMAIN ||
    domain.verificationStatus !== 'verified' ||
    (domain.server?.id != null && domain.server.id !== SERVICE_ID)
  ) {
    throw new RuntimeSetupError('Render did not confirm the expected test service and domain.');
  }

  const path = '/env-vars/DATABASE_URL';
  const { value } = await renderRequest(fetcher, key, path);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new RuntimeSetupError('Render must already have an internal test DATABASE_URL.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/aeontune_testing' ||
    !/^dpg-[a-z0-9-]+$/.test(url.hostname) ||
    connection.host !== url.hostname + '.frankfurt-postgres.render.com' ||
    connection.port !== Number(url.port || 5432) ||
    !url.username ||
    !url.password ||
    url.search ||
    url.hash
  ) {
    throw new RuntimeSetupError(
      'The Render and migration URLs must identify the same test database.',
    );
  }

  const configured = url.username === ROLE;
  const password = configured ? decodeURIComponent(url.password) : await provisionRole(client);
  const runtime = new pg.Client({ ...connection, user: ROLE, password });
  try {
    await runtime.connect();
    const { rows } = await runtime.query(
      `SELECT datname FROM pg_database
       WHERE datname = 'aeontune_production' AND has_database_privilege(oid, 'CONNECT')`,
    );
    if (rows.length) {
      throw new RuntimeSetupError('The test role can connect to the production database.');
    }
    await check(runtime);
  } finally {
    await runtime.end().catch(() => undefined);
  }
  if (configured) return false;

  if ((await renderRequest(fetcher, key, path)).value !== value) {
    throw new RuntimeSetupError('The test service database configuration changed during setup.');
  }
  url.username = ROLE;
  url.password = password;
  await renderRequest(fetcher, key, path, { value: url.href });
  return true;
}
