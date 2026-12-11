import { spawnSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

let runtime;
try {
  runtime = new URL(JSON.parse(process.env.RENDER_RUNTIME_RESPONSE).value);
  const migration = new URL(process.env.AUTH_MIGRATION_DATABASE_URL);
  if (
    !['postgresql:', 'postgres:'].includes(runtime.protocol) ||
    runtime.pathname !== '/aeontune_production' ||
    runtime.pathname !== migration.pathname ||
    !/^dpg-[a-z0-9-]+$/.test(runtime.hostname) ||
    migration.hostname !== runtime.hostname + '.frankfurt-postgres.render.com' ||
    (runtime.port || '5432') !== (migration.port || '5432') ||
    !runtime.username ||
    !runtime.password ||
    runtime.search ||
    runtime.hash
  ) {
    throw new Error('Invalid runtime target');
  }
  runtime.hostname = migration.hostname;
} catch {
  console.error('Render and migration configuration must identify the same production database.');
  process.exit(1);
}

const checker = fileURLToPath(new URL('./auth-database.mjs', import.meta.url));
const verification = spawnSync(process.execPath, [checker, 'check-production-runtime'], {
  env: { DATABASE_URL: runtime.href },
  stdio: 'inherit',
});
process.exitCode = verification.status ?? 1;
