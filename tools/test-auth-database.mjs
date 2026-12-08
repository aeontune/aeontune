import console from 'node:console';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import pg from 'pg';

const DATABASE = 'aeontune_testing';
const RENDER_TEST_SERVICE_ID = 'srv-dcbergq9lscs73eh9rjg';
const DEFAULT_MIGRATION_DIR = fileURLToPath(new URL('../server/migrations', import.meta.url));
const MIGRATION_FILE = /^[0-9]{4}-[a-z0-9-]+\.sql$/;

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

async function migrate(client, directory) {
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
        'The selected commit does not match the applied test migration history.',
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
        ? 'Test authentication schema migrated.'
        : 'Test authentication schema is current.',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function check(client) {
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
    ), false) AS ready
    FROM (VALUES
      ('auth_users', 'SELECT'), ('auth_users', 'INSERT'), ('auth_users', 'UPDATE'),
      ('auth_login_transactions', 'SELECT'), ('auth_login_transactions', 'INSERT'),
      ('auth_login_transactions', 'DELETE'),
      ('auth_sessions', 'SELECT'), ('auth_sessions', 'INSERT'), ('auth_sessions', 'DELETE'),
      ('auth_user_access', 'SELECT')
    ) AS required(table_name, privilege)`);
  if (!rows[0].ready)
    throw new SetupError('Test authentication tables or runtime grants are missing.');
  console.log('Test authentication database and runtime grants verified.');
}

async function main() {
  const operation = process.argv[2];
  if (operation !== 'migrate' && operation !== 'check') {
    throw new SetupError('Usage: npm run auth:db -- migrate [directory] | check');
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
    await (operation === 'migrate'
      ? migrate(client, process.argv[3] ?? DEFAULT_MIGRATION_DIR)
      : check(client));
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
