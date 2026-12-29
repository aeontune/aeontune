import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { PostgresAccessStore } from '../server/access.js';
import { PostgresSessionStore } from '../server/postgres-session-store.js';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('../tools/auth-database.mjs', import.meta.url));
const connectionString = process.env.AUTH_TEST_DATABASE_URL;

function run(operation: string, env: Record<string, string>, directory?: string) {
  const args = directory ? [script, operation, directory] : [script, operation];
  return execute(process.execPath, args, { env: { ...process.env, ...env } });
}

describe('test authentication database command', () => {
  it('refuses production without including credentials in the error', async () => {
    await expect(
      run('migrate', {
        AUTH_MIGRATION_DATABASE_URL: 'postgresql://test:test-password@127.0.0.1/aeontune_testing',
        RENDER_SERVICE_ID: 'srv-dcbelvqfngtc73bsj2f0',
      }),
    ).rejects.toMatchObject({
      stderr: 'Run this command only on the Render test API or a development machine.\n',
    });
  });

  it('rejects a production database URL before connecting', async () => {
    await expect(
      run('check', {
        DATABASE_URL: 'postgresql://test:test-password@127.0.0.1/aeontune_production',
        RENDER_SERVICE_ID: '',
      }),
    ).rejects.toMatchObject({
      stderr: 'DATABASE_URL must target aeontune_testing and contain a username and password.\n',
    });
  });

  it('never switches AI in production', async () => {
    await expect(
      run('enable-test-ai', {
        AUTH_MIGRATION_DATABASE_URL:
          'postgresql://test:test-password@127.0.0.1/aeontune_production',
        RENDER_SERVICE_ID: '',
      }),
    ).rejects.toMatchObject({
      stderr:
        'AUTH_MIGRATION_DATABASE_URL must target aeontune_testing and contain a username and password.\n',
    });
  });

  it('rejects a testing URL for production operations before connecting', async () => {
    await expect(
      run('create-production', {
        AUTH_MIGRATION_DATABASE_URL: 'postgresql://test:test-password@127.0.0.1/aeontune_testing',
        RENDER_SERVICE_ID: '',
      }),
    ).rejects.toMatchObject({
      stderr:
        'AUTH_MIGRATION_DATABASE_URL must target aeontune_production and contain a username and password.\n',
    });
  });

  it('refuses to check production runtime grants from the Render test service', async () => {
    await expect(
      run('check-production-runtime', {
        DATABASE_URL: 'postgresql://test:test-password@127.0.0.1/aeontune_production',
        RENDER_SERVICE_ID: 'srv-dcbergq9lscs73eh9rjg',
      }),
    ).rejects.toMatchObject({
      stderr: 'Run this command only on the Render production API or a development machine.\n',
    });
  });

  it.skipIf(!connectionString)(
    'creates a restricted production database and applies pending migrations',
    async () => {
      const url = connectionString!;
      const targetUrl = new URL(url);
      expect(targetUrl.hostname).toBe('127.0.0.1');
      expect(targetUrl.pathname).toBe('/aeontune_test');
      targetUrl.pathname = '/aeontune_production';
      const admin = new Pool({ connectionString: url });
      const target = new Pool({ connectionString: targetUrl.href });
      const settings = { AUTH_MIGRATION_DATABASE_URL: targetUrl.href, RENDER_SERVICE_ID: '' };
      let databaseCreated = false;
      let roleCreated = false;
      try {
        expect((await run('create-production', settings)).stdout.trim()).toBe(
          'Production database created.',
        );
        databaseCreated = true;
        expect((await run('create-production', settings)).stdout.trim()).toBe(
          'Production database already exists.',
        );
        expect(
          (await target.query("SELECT to_regclass('public.auth_users') AS relation")).rows[0],
        ).toEqual({ relation: null });
        expect((await run('migrate-production', settings)).stdout.trim()).toBe(
          'Production authentication schema migrated.',
        );
        expect((await run('migrate-production', settings)).stdout.trim()).toBe(
          'Production authentication schema is current.',
        );
        expect(
          (await target.query('SELECT count(*)::int AS applied FROM auth_schema_migrations'))
            .rows[0],
        ).toEqual({ applied: 5 });
        const check = (url: URL) =>
          run('check-production-runtime', { DATABASE_URL: url.href, RENDER_SERVICE_ID: '' });
        const restrictedError = {
          stderr:
            'Production runtime role is overprivileged or lacks administrator function access.\n',
        };
        await expect(check(targetUrl)).rejects.toMatchObject(restrictedError);

        await admin.query(
          "CREATE ROLE aeontune_ci_production LOGIN PASSWORD 'disposable_test_password'",
        );
        roleCreated = true;
        const runtimeUrl = new URL(targetUrl);
        runtimeUrl.username = 'aeontune_ci_production';
        runtimeUrl.password = 'disposable_test_password';
        await target.query(`
          GRANT CONNECT ON DATABASE aeontune_production TO aeontune_ci_production;
          GRANT USAGE ON SCHEMA public TO aeontune_ci_production;
          GRANT SELECT, INSERT, UPDATE ON auth_users TO aeontune_ci_production;
          GRANT SELECT, INSERT, DELETE ON auth_login_transactions, auth_sessions TO aeontune_ci_production;
          GRANT SELECT, INSERT (google_subject, ai_beta), UPDATE (ai_beta)
            ON auth_user_access TO aeontune_ci_production;
        `);
        await expect(check(runtimeUrl)).rejects.toMatchObject(restrictedError);
        await target.query(`
          GRANT EXECUTE ON FUNCTION public.set_account_administrator(text, text, boolean)
            TO aeontune_ci_production;
        `);
        await expect(check(runtimeUrl)).rejects.toMatchObject({
          stderr: 'Production authentication tables or runtime grants are missing.\n',
        });
        await target.query(`
          GRANT EXECUTE ON FUNCTION public.claim_ai_usage(text, text, bigint, integer),
            public.settle_ai_usage(uuid, bigint), public.stop_ai(text),
            public.ai_usage_report(text) TO aeontune_ci_production;
        `);
        expect((await check(runtimeUrl)).stdout.trim()).toBe(
          'Production authentication database and runtime grants verified.',
        );
        const helper = new URL('../tools/render-runtime-database.mjs', import.meta.url).href;
        await execute(
          process.execPath,
          [
            '--input-type=module',
            '-e',
            `import pg from 'pg';
             import { provisionRole } from ${JSON.stringify(helper)};
             const url = new URL(process.env.TEST_OPERATOR_URL);
             const owner = new pg.Client({ connectionString: url.href });
             await owner.connect();
             try {
               const password = await provisionRole(owner, 'production');
               url.username = 'aeontune_production_render_runtime';
               url.password = password;
               const runtime = new pg.Client({ connectionString: url.href });
               await runtime.connect();
               try {
                 const { rows } = await runtime.query(\`SELECT
                   has_function_privilege('public.set_account_administrator(text, text, boolean)', 'EXECUTE') AS grant_admin,
                   has_column_privilege('public.auth_user_access', 'administrator', 'UPDATE') AS update_admin\`);
                 if (!rows[0].grant_admin || rows[0].update_admin) throw new Error('Unexpected administrator grants');
                 const { rows: usage } = await runtime.query(\`SELECT
                   (SELECT outcome FROM public.claim_ai_usage('nobody', 'edit', 1, 60)) AS claim,
                   (SELECT public.ai_usage_report('nobody')) AS report,
                   has_table_privilege('public.ai_limits', 'SELECT, UPDATE') AS limits,
                   has_table_privilege('public.ai_usage', 'SELECT, UPDATE, DELETE') AS usage\`);
                 if (usage[0].claim !== 'disabled' || usage[0].report !== null || usage[0].limits || usage[0].usage) throw new Error('Unexpected AI usage grants');
               } finally {
                 await runtime.end();
               }
             } finally {
               await owner.end();
             }`,
          ],
          { env: { ...process.env, TEST_OPERATOR_URL: targetUrl.href } },
        );
        const bootstrap = (email: string) =>
          run('bootstrap-production-administrator', { ...settings, ADMIN_EMAIL: email });
        await expect(bootstrap('first@example.com')).rejects.toMatchObject({
          stderr: 'No unique, unblocked production account matches the configured email.\n',
        });
        await target.query(`
          INSERT INTO auth_users (google_subject, email) VALUES
            ('first-subject', 'first@example.com'), ('second-subject', 'second@example.com')
        `);
        expect((await bootstrap(' FIRST@example.com ')).stdout.trim()).toBe(
          'The first production administrator was granted.',
        );
        expect((await bootstrap('first@example.com')).stdout.trim()).toBe(
          'The configured production account is already an administrator.',
        );
        await expect(bootstrap('second@example.com')).rejects.toMatchObject({
          stderr:
            'A production administrator already exists. Use the existing administrator account.\n',
        });
        await target.query(
          'GRANT UPDATE (administrator) ON auth_user_access TO aeontune_ci_production',
        );
        await expect(check(runtimeUrl)).rejects.toMatchObject({
          stderr: 'Production authentication tables or runtime grants are missing.\n',
        });
      } finally {
        await target.end();
        try {
          if (databaseCreated) await admin.query('DROP DATABASE aeontune_production');
          if (roleCreated) await admin.query('DROP ROLE aeontune_ci_production');
          await admin.query('DROP ROLE IF EXISTS aeontune_production_render_runtime');
        } finally {
          await admin.end();
        }
      }
    },
  );

  it.skipIf(!connectionString)('migrates once and checks a restricted runtime role', async () => {
    const url = connectionString!;
    const targetUrl = new URL(url);
    expect(targetUrl.hostname).toBe('127.0.0.1');
    expect(targetUrl.pathname).toBe('/aeontune_test');
    targetUrl.pathname = '/aeontune_testing';
    const admin = new Pool({ connectionString: url });
    const target = new Pool({ connectionString: targetUrl.href });
    const runtimeUrl = new URL(targetUrl);
    runtimeUrl.username = 'aeontune_ci_runtime';
    runtimeUrl.password = 'disposable_test_password';
    const runtime = { DATABASE_URL: runtimeUrl.href, RENDER_SERVICE_ID: '' };
    const app = new Pool({ connectionString: runtimeUrl.href });
    const migration = { AUTH_MIGRATION_DATABASE_URL: targetUrl.href, RENDER_SERVICE_ID: '' };
    const selected = await mkdtemp(join(tmpdir(), 'aeontune-reviewed-migrations-'));
    let databaseCreated = false;
    let roleCreated = false;
    try {
      await admin.query('CREATE DATABASE aeontune_testing');
      databaseCreated = true;
      expect((await run('migrate', migration)).stdout.trim()).toBe(
        'Test authentication schema migrated.',
      );
      expect((await run('migrate', migration)).stdout.trim()).toBe(
        'Test authentication schema is current.',
      );
      await admin.query(
        "CREATE ROLE aeontune_ci_runtime LOGIN PASSWORD 'disposable_test_password'",
      );
      roleCreated = true;
      await expect(run('check', runtime)).rejects.toMatchObject({
        stderr: 'Test authentication tables or runtime grants are missing.\n',
      });
      await target.query(`
        GRANT USAGE ON SCHEMA public TO aeontune_ci_runtime;
        GRANT SELECT, INSERT, UPDATE ON auth_users TO aeontune_ci_runtime;
        GRANT SELECT, INSERT, DELETE ON auth_login_transactions, auth_sessions TO aeontune_ci_runtime;
        GRANT SELECT, INSERT (google_subject, ai_beta), UPDATE (ai_beta)
          ON auth_user_access TO aeontune_ci_runtime;
        GRANT EXECUTE ON FUNCTION public.set_account_administrator(text, text, boolean),
          public.claim_ai_usage(text, text, bigint, integer),
          public.settle_ai_usage(uuid, bigint), public.stop_ai(text),
          public.ai_usage_report(text) TO aeontune_ci_runtime
      `);
      expect((await run('check', runtime)).stdout.trim()).toBe(
        'Test authentication database and runtime grants verified.',
      );

      const enabled = async () =>
        (await target.query('SELECT enabled FROM ai_limits')).rows.map((row) => row.enabled);
      expect((await run('enable-test-ai', migration)).stdout.trim()).toBe(
        'AI requests are on in the test database.',
      );
      expect(await enabled()).toEqual([true]);
      expect((await run('disable-test-ai', migration)).stdout.trim()).toBe(
        'AI requests are off in the test database.',
      );
      expect(await enabled()).toEqual([false]);

      const helper = new URL('../tools/render-runtime-database.mjs', import.meta.url).href;
      const verification = await execute(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import pg from 'pg';
           import { provisionRole } from ${JSON.stringify(helper)};
           const owner = new pg.Client({ connectionString: process.env.TEST_OPERATOR_URL });
           await owner.connect();
           try {
             const password = await provisionRole(owner);
             const url = new URL(process.env.TEST_OPERATOR_URL);
             url.username = 'aeontune_testing_render_runtime';
             url.password = password;
             const runtime = new pg.Client({ connectionString: url.href });
             try {
               await runtime.connect();
               await runtime.query('SELECT google_subject FROM auth_users');
               await runtime.query('DELETE FROM auth_sessions WHERE false');
               await runtime.query('UPDATE auth_user_access SET ai_beta = true WHERE false');
               try {
                 await runtime.query('UPDATE auth_user_access SET administrator = true WHERE false');
                 throw new Error('Test runtime unexpectedly changed administrator privileges.');
               } catch (error) {
                 if (error.code !== '42501') throw error;
               }
             } finally {
               await runtime.end();
             }
           } finally {
             await owner.end();
           }`,
        ],
        { env: { ...process.env, TEST_OPERATOR_URL: targetUrl.href } },
      );
      expect(verification.stdout).toBe('');

      await target.query(`
        INSERT INTO auth_users (google_subject, email) VALUES
          ('admin', 'admin@example.com'), ('tester', 'tester@example.com')
      `);
      const bootstrap = (email: string) =>
        run('bootstrap-test-administrator', { ...migration, ADMIN_EMAIL: email });
      await expect(bootstrap('absent@example.com')).rejects.toMatchObject({
        stderr: 'No unique, unblocked test account matches the configured email.\n',
      });
      expect((await bootstrap(' ADMIN@example.com ')).stdout.trim()).toBe(
        'The first test administrator was granted.',
      );
      expect((await bootstrap('admin@example.com')).stdout.trim()).toBe(
        'The configured test account is already an administrator.',
      );
      await expect(bootstrap('tester@example.com')).rejects.toMatchObject({
        stderr: 'A test administrator already exists. Use the existing administrator account.\n',
      });
      const access = new PostgresAccessStore(app);
      expect(await access.getAccess('tester')).toEqual({ administrator: false, aiBeta: false });
      expect(await access.getAccess('admin')).toEqual({ administrator: true, aiBeta: false });
      expect(await access.findAccounts('tester', 'admin@example.com')).toBeUndefined();
      expect(await access.findAccounts('admin', 'unknown@example.com')).toEqual([]);
      expect(await access.findAccounts('admin', 'TESTER@example.com')).toEqual([
        {
          subject: 'tester',
          email: 'tester@example.com',
          aiBeta: false,
          administrator: false,
          loginBlocked: false,
        },
      ]);
      expect(await access.setBetaAccess('tester', 'tester', true)).toBe('forbidden');
      expect(await access.setBetaAccess('admin', 'unknown', true)).toBe('missing');
      expect(await access.setBetaAccess('admin', 'tester', true)).toBe('updated');
      expect(await access.getAccess('tester')).toEqual({ administrator: false, aiBeta: true });
      expect(await access.findAccounts('admin', 'tester@example.com')).toEqual([
        {
          subject: 'tester',
          email: 'tester@example.com',
          aiBeta: true,
          administrator: false,
          loginBlocked: false,
        },
      ]);
      expect(await access.setBetaAccess('admin', 'tester', false)).toBe('updated');
      expect(await access.getAccess('tester')).toEqual({ administrator: false, aiBeta: false });
      await expect(
        app.query(
          "UPDATE auth_user_access SET administrator = true WHERE google_subject = 'tester'",
        ),
      ).rejects.toMatchObject({ code: '42501' });

      const users = await access.listAccounts('admin', 'admin');
      expect(users?.map((user) => user.subject)).toEqual(['tester']);
      expect(await access.listAccounts('tester')).toBeUndefined();
      expect(await access.setAdministrator('tester', 'admin', false)).toBe('forbidden');
      expect(await access.setAdministrator('admin', 'admin', false)).toBe('protected');
      expect(await access.setAdministrator('admin', 'tester', true)).toBe('updated');
      expect(await access.setLoginBlocked('admin', 'tester', true)).toBe('protected');
      expect(await access.setAdministrator('admin', 'tester', false)).toBe('updated');

      const store = new PostgresSessionStore(app);
      const oldSession = 'a'.repeat(64);
      const newSession = 'b'.repeat(64);
      const testerIdentity = {
        subject: 'tester',
        email: 'tester@example.com',
        emailVerified: true,
      } as const;
      const expires = Date.now() + 60_000;
      expect(await store.saveSession(oldSession, testerIdentity, expires)).toBe(true);
      expect(await access.setLoginBlocked('tester', 'admin', true)).toBe('forbidden');
      expect(await access.setLoginBlocked('admin', 'tester', true)).toBe('updated');
      expect(await store.getSession(oldSession)).toBeUndefined();
      expect(await store.saveSession(newSession, testerIdentity, expires)).toBe(false);
      expect(await access.setAdministrator('admin', 'tester', true)).toBe('protected');
      expect(await access.setLoginBlocked('admin', 'tester', false)).toBe('updated');
      expect(await store.getSession(oldSession)).toBeUndefined();
      expect(await store.saveSession(newSession, testerIdentity, expires)).toBe(true);

      const initial = new URL('../server/migrations/0001-auth-storage.sql', import.meta.url);
      await copyFile(initial, join(selected, '0001-auth-storage.sql'));
      const roles = new URL('../server/migrations/0002-user-access.sql', import.meta.url);
      await copyFile(roles, join(selected, '0002-user-access.sql'));
      const loginBlock = new URL('../server/migrations/0003-login-block.sql', import.meta.url);
      await copyFile(loginBlock, join(selected, '0003-login-block.sql'));
      const usage = new URL('../server/migrations/0004-ai-usage.sql', import.meta.url);
      await copyFile(usage, join(selected, '0004-ai-usage.sql'));
      const report = new URL('../server/migrations/0005-ai-usage-report.sql', import.meta.url);
      await copyFile(report, join(selected, '0005-ai-usage-report.sql'));
      const next = join(selected, '0006-add-test-note.sql');
      await writeFile(next, 'ALTER TABLE auth_users ADD COLUMN test_note text;');
      expect((await run('migrate', migration, selected)).stdout.trim()).toBe(
        'Test authentication schema migrated.',
      );
      expect((await run('migrate', migration, selected)).stdout.trim()).toBe(
        'Test authentication schema is current.',
      );
      expect((await target.query('SELECT test_note FROM auth_users')).rowCount).toBe(2);
      await writeFile(next, 'ALTER TABLE auth_users DROP COLUMN email;');
      const mismatch = {
        stderr: 'The selected commit does not match the applied test migration history.\n',
      };
      await expect(run('migrate', migration, selected)).rejects.toMatchObject(mismatch);
      await expect(run('migrate', migration)).rejects.toMatchObject(mismatch);
      expect((await target.query('SELECT email FROM auth_users')).rowCount).toBe(2);
    } finally {
      await app.end();
      await target.end();
      try {
        if (databaseCreated) await admin.query('DROP DATABASE aeontune_testing');
        if (roleCreated) await admin.query('DROP ROLE aeontune_ci_runtime');
        await admin.query('DROP ROLE IF EXISTS aeontune_testing_render_runtime');
      } finally {
        await admin.end();
        await rm(selected, { recursive: true, force: true });
      }
    }
  });
});
