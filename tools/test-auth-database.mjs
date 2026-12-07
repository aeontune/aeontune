import console from 'node:console';
import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';

const DATABASE = 'aeontune_testing';
const RENDER_TEST_SERVICE_ID = 'srv-dcbergq9lscs73eh9rjg';
const MIGRATION = '0001-auth-storage';

class SetupError extends Error {}

function connectionFor(variable) {
  let url;
  try {
    url = new URL(process.env[variable]);
  } catch {
    throw new SetupError(`Set ${variable} to the test PostgreSQL connection URL.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== `/${DATABASE}` ||
    !url.hostname ||
    !url.username ||
    !url.password
  ) {
    throw new SetupError(
      `${variable} must target ${DATABASE} and contain a username and password.`,
    );
  }

  // Parse the fields explicitly so URL options cannot weaken server certificate verification.
  return {
    database: DATABASE,
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: url.hostname === '127.0.0.1' ? false : { rejectUnauthorized: true },
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
  };
}

async function migrate(client) {
  const migration = new URL('../server/migrations/0001-auth-storage.sql', import.meta.url);
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('aeontune-auth-storage'))");
    await client.query(`CREATE TABLE IF NOT EXISTS auth_schema_migrations (
      migration text PRIMARY KEY
    )`);
    const applied = await client.query(
      'SELECT 1 FROM auth_schema_migrations WHERE migration = $1',
      [MIGRATION],
    );
    if (!applied.rowCount) {
      await client.query(await readFile(migration, 'utf8'));
      await client.query('INSERT INTO auth_schema_migrations VALUES ($1)', [MIGRATION]);
    }
    await client.query('COMMIT');
    console.log(
      applied.rowCount
        ? 'Test authentication schema is current.'
        : 'Test authentication schema migrated.',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function check(client) {
  const { rows } = await client.query(`
    SELECT bool_and(
      COALESCE(has_table_privilege(to_regclass('public.' || table_name), privilege), false)
    ) AS ready
    FROM (VALUES
      ('auth_users', 'SELECT'), ('auth_users', 'INSERT'), ('auth_users', 'UPDATE'),
      ('auth_login_transactions', 'SELECT'), ('auth_login_transactions', 'INSERT'),
      ('auth_login_transactions', 'DELETE'),
      ('auth_sessions', 'SELECT'), ('auth_sessions', 'INSERT'), ('auth_sessions', 'DELETE')
    ) AS required(table_name, privilege)`);
  if (!rows[0].ready)
    throw new SetupError('Test authentication tables or runtime grants are missing.');
  console.log('Test authentication database and runtime grants verified.');
}

async function main() {
  const operation = process.argv[2];
  if (operation !== 'migrate' && operation !== 'check') {
    throw new SetupError('Usage: npm run auth:db -- migrate|check');
  }
  const renderService = process.env.RENDER_SERVICE_ID;
  if (renderService && renderService !== RENDER_TEST_SERVICE_ID) {
    throw new SetupError('Run this command only on the Render test API or a development machine.');
  }
  const variable = operation === 'migrate' ? 'AUTH_MIGRATION_DATABASE_URL' : 'DATABASE_URL';
  const client = new pg.Client(connectionFor(variable));
  try {
    await client.connect();
    const { rows } = await client.query('SELECT current_database() AS database');
    if (rows[0].database !== DATABASE) throw new SetupError('Unexpected database.');
    await client.query('SET search_path TO public');
    await (operation === 'migrate' ? migrate(client) : check(client));
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch((error) => {
  const code = error?.code;
  const detail = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : '';
  console.error(
    error instanceof SetupError ? error.message : `Test database operation failed${detail}.`,
  );
  process.exitCode = 1;
});
