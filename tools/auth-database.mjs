import console from 'node:console';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import pg from 'pg';
import { prepareRenderRuntime, RuntimeSetupError } from './render-runtime-database.mjs';

const TEST_DATABASE = 'aeontune_testing';
const PRODUCTION_DATABASE = 'aeontune_production';
const RENDER_TEST_SERVICE_ID = 'srv-dcbergq9lscs73eh9rjg';
const RENDER_PRODUCTION_SERVICE_ID = 'srv-dcbelvqfngtc73bsj2f0';
const DEFAULT_MIGRATION_DIR = fileURLToPath(new URL('../server/migrations', import.meta.url));
const MIGRATION_FILE = /^[0-9]{4}-[a-z0-9-]+\.sql$/;

class SetupError extends Error {}

function connectionFor(variable, database, allowRenderPrivateConnection) {
  let url;
  try {
    url = new URL(process.env[variable]);
  } catch {
    throw new SetupError(`Set ${variable} to the PostgreSQL connection URL for ${database}.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== `/${database}` ||
    !url.hostname ||
    !url.username ||
    !url.password
  ) {
    throw new SetupError(
      `${variable} must target ${database} and contain a username and password.`,
    );
  }

  // Parse the fields explicitly so URL options cannot weaken server certificate verification.
  const privateRenderHost = allowRenderPrivateConnection && /^dpg-[a-z0-9-]+$/.test(url.hostname);
  return {
    database,
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: url.hostname === '127.0.0.1' || privateRenderHost ? false : { rejectUnauthorized: true },
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
  };
}

async function productionDatabaseAccess(client) {
  const { rows } = await client.query(
    `
    SELECT datallowconn,
      NOT EXISTS (
        SELECT 1 FROM aclexplode(COALESCE(datacl, acldefault('d', datdba)))
        WHERE grantee = 0 AND privilege_type = 'CONNECT'
      ) AS restricted
    FROM pg_database WHERE datname = $1`,
    [PRODUCTION_DATABASE],
  );
  return rows[0];
}

function assertRestrictedProductionDatabase(database) {
  if (!database?.datallowconn || !database.restricted) {
    throw new SetupError('Production database must allow connections and deny PUBLIC access.');
  }
}

async function createProductionDatabase(client) {
  const existing = await productionDatabaseAccess(client);
  if (!existing) {
    await client.query('CREATE DATABASE aeontune_production ALLOW_CONNECTIONS false');
    await client.query('REVOKE ALL ON DATABASE aeontune_production FROM PUBLIC');
    await client.query('ALTER DATABASE aeontune_production ALLOW_CONNECTIONS true');
  }
  assertRestrictedProductionDatabase(await productionDatabaseAccess(client));
  console.log(existing ? 'Production database already exists.' : 'Production database created.');
}

async function migrate(client, directory, label) {
  const files = (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  );
  if (
    !files.length ||
    files.some((file) => !file.isFile() || !MIGRATION_FILE.test(file.name)) ||
    new Set(files.map((file) => file.name.slice(0, 4))).size !== files.length
  ) {
    throw new SetupError('Expected uniquely numbered SQL migration files.');
  }
  const migrations = await Promise.all(
    files.map(async ({ name }) => {
      const sql = await readFile(join(directory, name), 'utf8');
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }),
  );
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('aeontune-auth-storage'))");
    await client.query(`CREATE TABLE IF NOT EXISTS auth_schema_migrations (
      migration text PRIMARY KEY,
      checksum text NOT NULL
    )`);
    const { rows: applied } = await client.query(
      'SELECT migration, checksum FROM auth_schema_migrations ORDER BY migration COLLATE "C"',
    );
    if (
      applied.some(
        (row, index) =>
          migrations[index]?.name !== row.migration || migrations[index].checksum !== row.checksum,
      )
    ) {
      throw new SetupError(
        `The selected commit does not match the applied ${label.toLowerCase()} migration history.`,
      );
    }
    const pending = migrations.slice(applied.length);
    for (const { name, sql, checksum } of pending) {
      await client.query(sql);
      await client.query('INSERT INTO auth_schema_migrations VALUES ($1, $2)', [name, checksum]);
    }
    await client.query('COMMIT');
    console.log(
      pending.length
        ? `${label} authentication schema migrated.`
        : `${label} authentication schema is current.`,
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function check(client, label = 'Test') {
  const { rows } = await client.query(`
    SELECT has_schema_privilege('public', 'USAGE') AND bool_and(
      COALESCE(has_table_privilege(to_regclass('public.' || table_name), privilege), false)
    ) AND COALESCE((
      SELECT has_column_privilege(access_table, 'google_subject', 'INSERT')
         AND has_column_privilege(access_table, 'ai_beta', 'INSERT')
         AND has_column_privilege(access_table, 'ai_beta', 'UPDATE')
         AND NOT has_column_privilege(access_table, 'administrator', 'INSERT')
         AND NOT has_column_privilege(access_table, 'administrator', 'UPDATE')
         AND NOT has_table_privilege(access_table, 'DELETE')
      FROM (SELECT to_regclass('public.auth_user_access') AS access_table) AS access
      WHERE access_table IS NOT NULL
    ), false) AND NOT EXISTS (
      SELECT 1 FROM (VALUES ('ai_limits'), ('ai_usage')) AS usage(table_name)
      WHERE has_table_privilege(to_regclass('public.' || table_name), 'INSERT, UPDATE, DELETE, TRUNCATE')
    ) AND NOT EXISTS (
      SELECT 1 FROM (VALUES
        ('public.claim_ai_usage(text,text,bigint,integer)'), ('public.settle_ai_usage(uuid,bigint)'),
        ('public.stop_ai(text)'), ('public.ai_usage_report(text)')
      ) AS usage(signature)
      WHERE NOT has_function_privilege(to_regprocedure(signature), 'EXECUTE')
    ) AS ready
    FROM (VALUES
      ('auth_users', 'SELECT'), ('auth_users', 'INSERT'), ('auth_users', 'UPDATE'),
      ('auth_login_transactions', 'SELECT'), ('auth_login_transactions', 'INSERT'),
      ('auth_login_transactions', 'DELETE'),
      ('auth_sessions', 'SELECT'), ('auth_sessions', 'INSERT'), ('auth_sessions', 'DELETE'),
      ('auth_user_access', 'SELECT')
    ) AS required(table_name, privilege)`);
  if (!rows[0].ready)
    throw new SetupError(`${label} authentication tables or runtime grants are missing.`);
  console.log(`${label} authentication database and runtime grants verified.`);
}

async function checkProductionRuntime(client) {
  const { rows } = await client.query(`
    SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid)
      AND NOT has_schema_privilege('public', 'CREATE')
      AND COALESCE(NOT has_table_privilege(to_regclass('public.auth_users'), 'DELETE, TRUNCATE'), false)
      AND COALESCE(NOT has_table_privilege(to_regclass('public.auth_user_access'), 'TRUNCATE'), false)
      AND COALESCE(has_function_privilege(
        to_regprocedure('public.set_account_administrator(text, text, boolean)'), 'EXECUTE'
      ), false) AS restricted
    FROM pg_roles WHERE rolname = current_user`);
  if (!rows[0]?.restricted) {
    throw new SetupError(
      'Production runtime role is overprivileged or lacks administrator function access.',
    );
  }
  await check(client, 'Production');
}

async function bootstrapAdministrator(client, email, label) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('aeontune-account-administration'))");
    const { rows } = await client.query(
      `SELECT google_subject, COALESCE((to_jsonb(auth_users)->>'login_blocked')::boolean, false) AS blocked
       FROM public.auth_users WHERE lower(email) = $1 LIMIT 2 FOR UPDATE`,
      [email],
    );
    if (rows.length !== 1 || rows[0].blocked) {
      throw new SetupError(`No unique, unblocked ${label} account matches the configured email.`);
    }
    const subject = rows[0].google_subject;
    const { rows: administrators } = await client.query(
      `SELECT EXISTS (SELECT 1 FROM public.auth_user_access WHERE administrator) AS any_admin,
              EXISTS (SELECT 1 FROM public.auth_user_access
                      WHERE administrator AND google_subject = $1) AS selected_admin`,
      [subject],
    );
    const { any_admin: anyAdmin, selected_admin: selectedAdmin } = administrators[0];
    if (anyAdmin && !selectedAdmin) {
      throw new SetupError(
        `A ${label} administrator already exists. Use the existing administrator account.`,
      );
    }
    if (!selectedAdmin) {
      await client.query(
        `INSERT INTO public.auth_user_access (google_subject, administrator) VALUES ($1, true)
         ON CONFLICT (google_subject) DO UPDATE SET administrator = true`,
        [subject],
      );
    }
    await client.query('COMMIT');
    console.log(
      selectedAdmin
        ? `The configured ${label} account is already an administrator.`
        : `The first ${label} administrator was granted.`,
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function switchTestAi(client, enabled) {
  const { rowCount } = await client.query('UPDATE public.ai_limits SET enabled = $1', [enabled]);
  if (rowCount !== 1) throw new SetupError('The AI limits are missing.');
  console.log(`AI requests are ${enabled ? 'on' : 'off'} in the test database.`);
}

async function main() {
  const operation = process.argv[2];
  const productionBootstrap = operation === 'bootstrap-production-administrator';
  const productionPrepare = operation === 'prepare-production-runtime';
  const production =
    operation === 'create-production' ||
    operation === 'migrate-production' ||
    productionBootstrap ||
    productionPrepare;
  const checkProduction = operation === 'check-production-runtime';
  const prepare = operation === 'prepare-test-runtime' || productionPrepare;
  const bootstrap = operation === 'bootstrap-test-administrator' || productionBootstrap;
  const testAi = operation === 'enable-test-ai' || operation === 'disable-test-ai';
  if (
    operation !== 'migrate' &&
    operation !== 'check' &&
    !production &&
    !checkProduction &&
    !prepare &&
    !bootstrap &&
    !testAi
  ) {
    throw new SetupError(
      'Usage: npm run auth:db -- migrate [directory] | check | prepare-test-runtime | bootstrap-test-administrator | enable-test-ai | disable-test-ai | create-production | migrate-production | check-production-runtime | prepare-production-runtime | bootstrap-production-administrator',
    );
  }
  const renderService = process.env.RENDER_SERVICE_ID;
  if (production && renderService) {
    throw new SetupError('Run production database operations outside Render web services.');
  }
  if ((prepare || bootstrap) && renderService) {
    throw new SetupError('Prepare the test runtime outside Render web services.');
  }
  if (testAi && renderService) {
    throw new SetupError('Switch the test AI outside Render web services.');
  }
  const expectedRenderService = checkProduction
    ? RENDER_PRODUCTION_SERVICE_ID
    : RENDER_TEST_SERVICE_ID;
  if (renderService && renderService !== expectedRenderService) {
    throw new SetupError(
      `Run this command only on the Render ${checkProduction ? 'production' : 'test'} API or a development machine.`,
    );
  }
  const database = production || checkProduction ? PRODUCTION_DATABASE : TEST_DATABASE;
  const variable =
    operation === 'check' || checkProduction ? 'DATABASE_URL' : 'AUTH_MIGRATION_DATABASE_URL';
  const connection = connectionFor(
    variable,
    database,
    checkProduction && renderService === expectedRenderService,
  );
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (
    bootstrap &&
    (!adminEmail || adminEmail.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(adminEmail))
  ) {
    throw new SetupError('Set ADMIN_EMAIL to the verified email of the first administrator.');
  }
  if (operation === 'create-production') connection.database = 'postgres';
  const client = new pg.Client(connection);
  try {
    await client.connect();
    const { rows } = await client.query('SELECT current_database() AS database');
    if (rows[0].database !== connection.database) throw new SetupError('Unexpected database.');
    if (operation === 'create-production') {
      await createProductionDatabase(client);
      return;
    }
    if (checkProduction) {
      await client.query('SET default_transaction_read_only TO on');
      assertRestrictedProductionDatabase(await productionDatabaseAccess(client));
      await checkProductionRuntime(client);
      return;
    }
    if (production) assertRestrictedProductionDatabase(await productionDatabaseAccess(client));
    await client.query('SET search_path TO public');
    if (bootstrap) {
      await bootstrapAdministrator(client, adminEmail, productionBootstrap ? 'production' : 'test');
    } else if (prepare) {
      const target = productionPrepare ? 'production' : 'test';
      const verify = productionPrepare ? checkProductionRuntime : check;
      const changed = await prepareRenderRuntime(target, client, connection, verify, process.env);
      console.log(
        `The ${target} service runtime credential is ${changed ? 'configured' : 'current'}.`,
      );
    } else if (testAi) {
      await switchTestAi(client, operation === 'enable-test-ai');
    } else if (operation === 'check') {
      await check(client);
    } else {
      const directory = production
        ? DEFAULT_MIGRATION_DIR
        : (process.argv[3] ?? DEFAULT_MIGRATION_DIR);
      await migrate(client, directory, production ? 'Production' : 'Test');
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch((error) => {
  const code = error?.code;
  const detail = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : '';
  console.error(
    error instanceof SetupError || error instanceof RuntimeSetupError
      ? error.message
      : `Database operation failed${detail}.`,
  );
  process.exitCode = 1;
});
