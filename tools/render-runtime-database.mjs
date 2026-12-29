import { randomBytes } from 'node:crypto';
import { URL } from 'node:url';
import pg from 'pg';

const targets = {
  test: {
    serviceId: 'srv-dcbergq9lscs73eh9rjg',
    domain: 'api-test.aeontune.com',
    serviceVariable: 'RENDER_TEST_SERVICE_ID',
    database: 'aeontune_testing',
    role: 'aeontune_testing_render_runtime',
  },
  production: {
    serviceId: 'srv-dcbelvqfngtc73bsj2f0',
    domain: 'api.aeontune.com',
    serviceVariable: 'RENDER_PRODUCTION_SERVICE_ID',
    database: 'aeontune_production',
    role: 'aeontune_production_render_runtime',
  },
};

export class RuntimeSetupError extends Error {}

async function renderRequest(fetcher, key, serviceId, path, body) {
  const response = await fetcher('https://api.render.com/v1/services/' + serviceId + path, {
    method: body ? 'PUT' : 'GET',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: globalThis.AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new RuntimeSetupError('Render rejected the service configuration request.');
  return body ? undefined : response.json();
}

export async function provisionRole(client, target = 'test') {
  const { database, role } = targets[target];
  const password = randomBytes(32).toString('hex');
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [role]);
    const { rows: active } = await client.query('SELECT current_database() AS database');
    if (active[0]?.database !== database)
      throw new RuntimeSetupError('Unexpected runtime database.');
    const { rows } = await client.query(
      `SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) AS restricted
       FROM pg_roles WHERE rolname = $1`,
      [role],
    );
    if (rows[0] && !rows[0].restricted) {
      throw new RuntimeSetupError(
        'The dedicated runtime role has unexpected privileges or memberships.',
      );
    }
    // The fixed role name and generated hexadecimal password are safe SQL literals.
    const operation = rows.length ? 'ALTER' : 'CREATE';
    await client.query(`${operation} ROLE ${role} LOGIN NOINHERIT PASSWORD '${password}'`);
    if (target === 'test') {
      await requireTestRoleIsolation(client, role);
    }
    await client.query(`
      GRANT CONNECT ON DATABASE ${database} TO ${role};
      GRANT USAGE ON SCHEMA public TO ${role};
      GRANT SELECT, INSERT, UPDATE ON public.auth_users TO ${role};
      GRANT SELECT, INSERT, DELETE ON public.auth_login_transactions, public.auth_sessions TO ${role};
      GRANT SELECT, INSERT (google_subject, ai_beta), UPDATE (ai_beta)
        ON public.auth_user_access TO ${role}
    `);
    const { rows: functions } = await client.query(
      "SELECT to_regprocedure('public.set_account_administrator(text,text,boolean)') AS installed",
    );
    if (!functions[0]?.installed && target === 'production') {
      throw new RuntimeSetupError(
        'Apply production authentication migrations before configuring the runtime role.',
      );
    }
    if (functions[0]?.installed) {
      await client.query(
        `GRANT EXECUTE ON FUNCTION public.set_account_administrator(text, text, boolean) TO ${role}`,
      );
    }
    const { rows: usage } = await client.query(
      "SELECT to_regprocedure('public.claim_ai_usage(text,text,bigint,integer)') AS installed",
    );
    if (usage[0]?.installed) {
      await client.query(`
        GRANT EXECUTE ON FUNCTION public.claim_ai_usage(text, text, bigint, integer),
          public.settle_ai_usage(uuid, bigint), public.stop_ai(text) TO ${role}
      `);
    }
    const { rows: report } = await client.query(
      "SELECT to_regprocedure('public.ai_usage_report(text)') AS installed",
    );
    if (report[0]?.installed) {
      await client.query(`GRANT EXECUTE ON FUNCTION public.ai_usage_report(text) TO ${role}`);
    }
    await client.query('COMMIT');
    return password;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function requireTestRoleIsolation(client, role) {
  const { rows } = await client.query(
    `SELECT datname FROM pg_database
     WHERE datname = 'aeontune_production' AND has_database_privilege($1, oid, 'CONNECT')`,
    [role],
  );
  if (rows.length) {
    throw new RuntimeSetupError('The test role can connect to the production database.');
  }
}

export async function prepareRenderRuntime(
  target,
  client,
  connection,
  check,
  env,
  fetcher = globalThis.fetch,
) {
  const { serviceVariable, serviceId, domain, database, role } = targets[target];
  const key = env.RENDER_API_KEY;
  if (env[serviceVariable] !== serviceId || !key) {
    throw new RuntimeSetupError(`Set the Render key and exact AeonTune ${target} service ID.`);
  }
  const service = await renderRequest(fetcher, key, serviceId, '');
  const domainInfo = await renderRequest(fetcher, key, serviceId, '/custom-domains/' + domain);
  if (
    service.id !== serviceId ||
    service.type !== 'web_service' ||
    domainInfo.name !== domain ||
    domainInfo.verificationStatus !== 'verified' ||
    (domainInfo.server?.id != null && domainInfo.server.id !== serviceId)
  ) {
    throw new RuntimeSetupError(
      `Render did not confirm the expected ${target} service and domain.`,
    );
  }

  const path = '/env-vars/DATABASE_URL';
  const { value } = await renderRequest(fetcher, key, serviceId, path);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new RuntimeSetupError(`Render must already have an internal ${target} DATABASE_URL.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/' + database ||
    !/^dpg-[a-z0-9-]+$/.test(url.hostname) ||
    connection.host !== url.hostname + '.frankfurt-postgres.render.com' ||
    connection.port !== Number(url.port || 5432) ||
    !url.username ||
    !url.password ||
    url.search ||
    url.hash
  ) {
    throw new RuntimeSetupError(
      `The Render and migration URLs must identify the same ${target} database.`,
    );
  }

  const configured = decodeURIComponent(url.username) === role;
  const password = configured
    ? decodeURIComponent(url.password)
    : await provisionRole(client, target);
  const runtime = new pg.Client({ ...connection, user: role, password });
  try {
    await runtime.connect();
    if (target === 'test') await requireTestRoleIsolation(runtime, role);
    await check(runtime);
  } finally {
    await runtime.end().catch(() => undefined);
  }
  if (configured) return false;

  if ((await renderRequest(fetcher, key, serviceId, path)).value !== value) {
    throw new RuntimeSetupError(
      `The ${target} service database configuration changed during setup.`,
    );
  }
  url.username = role;
  url.password = password;
  await renderRequest(fetcher, key, serviceId, path, { value: url.href });
  if ((await renderRequest(fetcher, key, serviceId, path)).value !== url.href) {
    throw new RuntimeSetupError(`Render did not confirm the ${target} runtime configuration.`);
  }
  return true;
}
