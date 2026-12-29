import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresAiUsageStore } from '../server/ai-usage.js';
import { createApp } from '../server/app.js';
import { mockSongProvider } from '../server/mock-song-provider.js';
import { AI_SONG_VERSION } from '../shared/ai-song.js';
import type { SongRequest } from '../shared/ai-song.js';
import { FRONTEND, hostedAuth } from './fixtures/hosted-ai.js';

const connectionString = process.env.AUTH_TEST_DATABASE_URL;

describe('AI usage store', () => {
  const store = (rows: unknown[]) =>
    new PostgresAiUsageStore({ query: vi.fn().mockResolvedValue({ rows }) } as unknown as Pool);

  it('treats an unknown or missing answer as an error, never as permission', async () => {
    for (const rows of [[], [{ outcome: 'claimed', id: null }], [{ outcome: 'new', id: null }]])
      await expect(store(rows).claim('user', 'edit', 1, 60)).rejects.toThrow('Unexpected');
  });

  it('refuses costs that are not whole, positive amounts', async () => {
    const usage = store([{ outcome: 'claimed', id: randomUUID() }]);
    for (const cost of [-1, 0.5, NaN, Infinity]) {
      await expect(usage.claim('user', 'edit', cost, 60)).rejects.toThrow('Invalid AI cost');
      await expect(usage.settle(randomUUID(), cost)).rejects.toThrow('Invalid AI cost');
    }
  });
});

describe.skipIf(!connectionString)('AI usage limits in PostgreSQL', () => {
  // The functions name the public schema, so the tests need a database of their own.
  const database = 'ai_usage_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  let pool: Pool;
  let usage: PostgresAiUsageStore;
  let initial: unknown[];

  beforeAll(async () => {
    await admin.query(`CREATE DATABASE ${database}`);
    const url = new URL(connectionString!);
    url.pathname = '/' + database;
    pool = new Pool({ connectionString: url.href, max: 10 });
    const directory = new URL('../server/migrations/', import.meta.url);
    for (const file of (await readdir(directory)).sort())
      await pool.query(await readFile(new URL(file, directory), 'utf8'));
    usage = new PostgresAiUsageStore(pool);
    initial = (await pool.query('SELECT * FROM ai_limits')).rows;
    await pool.query(`
      INSERT INTO auth_users (google_subject, email) VALUES
        ('tester', 't@example.com'), ('other', 'o@example.com'), ('plain', 'p@example.com'),
        ('admin', 'a@example.com');
      INSERT INTO auth_user_access (google_subject, administrator, ai_beta) VALUES
        ('tester', false, true), ('other', false, true), ('admin', true, false)`);
  });

  afterAll(async () => {
    await pool?.end();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${database}`);
    } finally {
      await admin.end();
    }
  });

  const limits = (values: Record<string, number | boolean>) =>
    pool.query(
      'UPDATE ai_limits SET ' +
        Object.entries(values)
          .map(([name, value]) => `${name} = ${value}`)
          .join(', '),
    );
  const claim = async (subject = 'tester', cost = 100) =>
    (await usage.claim(subject, 'edit', cost, 60)).outcome;
  const claimId = async (subject = 'tester', cost = 100) => {
    const result = await usage.claim(subject, 'edit', cost, 60);
    if (result.outcome !== 'claimed') throw new Error(result.outcome);
    return result.id;
  };
  const tally = (outcomes: string[]) =>
    Object.fromEntries(
      [...new Set(outcomes)]
        .sort()
        .map((name) => [name, outcomes.filter((o) => o === name).length]),
    );

  beforeEach(async () => {
    await pool.query('DELETE FROM ai_usage');
    await pool.query('UPDATE auth_users SET login_blocked = false');
    await limits({
      enabled: true,
      user_daily_requests: 100,
      user_minute_requests: 100,
      user_concurrent_requests: 100,
      global_concurrent_requests: 100,
      request_cost_micros: 1000,
      monthly_cost_micros: 1_000_000,
    });
  });

  it('is off with the chosen limits after the migration, and stays off without limits', async () => {
    expect(initial).toEqual([
      {
        only_row: true,
        enabled: false,
        user_daily_requests: 60,
        user_minute_requests: 12,
        user_concurrent_requests: 6,
        global_concurrent_requests: 12,
        request_cost_micros: '200000',
        monthly_cost_micros: '20000000',
      },
    ]);
    await limits({ enabled: false });
    expect(await claim()).toBe('disabled');
    const { rows } = await pool.query('DELETE FROM ai_limits RETURNING *');
    expect(await claim()).toBe('disabled');
    await pool.query('INSERT INTO ai_limits VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
      ...Object.values(rows[0]),
    ]);
  });

  it('needs a current permission and an account that is not blocked', async () => {
    expect(await claim()).toBe('claimed');
    expect(await claim('plain')).toBe('forbidden');
    expect(await claim('admin')).toBe('forbidden');
    expect(await claim('unknown')).toBe('forbidden');
    await pool.query("UPDATE auth_users SET login_blocked = true WHERE google_subject = 'tester'");
    expect(await claim()).toBe('forbidden');
  });

  it('limits the requests of each user in a day and in a minute', async () => {
    await limits({ user_daily_requests: 2 });
    expect([await claim(), await claim(), await claim()]).toEqual([
      'claimed',
      'claimed',
      'daily-limit',
    ]);
    expect(await claim('other')).toBe('claimed');
    await pool.query("UPDATE ai_usage SET claimed_at = claimed_at - interval '1 day'");
    await limits({ user_minute_requests: 1 });
    expect([await claim(), await claim()]).toEqual(['claimed', 'rate-limit']);
    await pool.query("UPDATE ai_usage SET claimed_at = claimed_at - interval '61 seconds'");
    await limits({ user_daily_requests: 100 });
    expect(await claim()).toBe('claimed');
  });

  it('limits running requests until they settle or expire', async () => {
    await limits({ user_concurrent_requests: 1, global_concurrent_requests: 2 });
    const first = await claimId();
    expect(await claim()).toBe('busy');
    expect(await claim('other')).toBe('claimed');
    await usage.settle(first, 0);
    expect(await claim()).toBe('claimed');
    await limits({ user_concurrent_requests: 5 });
    expect(await claim()).toBe('busy');
    await pool.query('UPDATE ai_usage SET expires_at = claimed_at');
    expect(await claim()).toBe('claimed');
  });

  it('never lets simultaneous requests pass the budget or a quota', async () => {
    await limits({ monthly_cost_micros: 550 });
    const budget = await Promise.all(Array.from({ length: 20 }, () => claim()));
    expect(tally(budget)).toEqual({ budget: 15, claimed: 5 });
    await pool.query('DELETE FROM ai_usage');
    await limits({ user_daily_requests: 7 });
    await limits({ monthly_cost_micros: 1_000_000 });
    const quota = await Promise.all(Array.from({ length: 20 }, () => claim()));
    expect(tally(quota)).toEqual({ claimed: 7, 'daily-limit': 13 });
  });

  it('calls the provider only as often as the budget allows, whatever arrives at once', async () => {
    await limits({ request_cost_micros: 20_000, monthly_cost_micros: 50_000 });
    const cookie = 'a'.repeat(43);
    const sessions = new Map([[createHash('sha256').update(cookie).digest('hex'), 'tester']]);
    const ask = vi.fn(async (request: SongRequest, { signal }: { signal: AbortSignal }) => ({
      proposal: await mockSongProvider(request, signal),
    }));
    const app = createApp({
      origins: [FRONTEND],
      auth: hostedAuth(sessions, () => true, usage).auth,
      // Each song reserves its 1200 tokens of output, or 12 000 micros.
      mockSong: { price: { input: 0, output: 10_000_000 }, maxInputTokens: () => 0, ask },
    });
    const server = app.listen(0, '127.0.0.1');
    try {
      await new Promise((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      const post = () =>
        fetch(`http://127.0.0.1:${port}/api/v1/song`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: FRONTEND,
            Cookie: '__Host-aeontune-session=' + cookie,
          },
          body: JSON.stringify({ version: AI_SONG_VERSION, prompt: 'Trance', variation: 0 }),
        });
      const answers = await Promise.all(Array.from({ length: 12 }, post));
      expect(tally(answers.map(({ status }) => String(status)))).toEqual({ '200': 4, '503': 8 });
      expect(ask).toHaveBeenCalledTimes(4);
      await usage.stop('admin');
      expect(await (await post()).json()).toMatchObject({ reason: 'disabled' });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    const { rows } = await pool.query(
      'SELECT DISTINCT google_subject, operation, cost_micros, settled_at IS NOT NULL AS settled FROM ai_usage',
    );
    expect(rows).toEqual([
      { google_subject: 'tester', operation: 'song', cost_micros: '12000', settled: true },
    ]);
  });

  it('counts the real cost once, and the reservation when the cost is unknown', async () => {
    await limits({ monthly_cost_micros: 1000 });
    const id = await claimId('tester', 1000);
    expect(await claim('other', 1)).toBe('budget');
    expect(await usage.settle(id, 300)).toBe(true);
    expect(await usage.settle(id, 0)).toBe(false);
    expect(await usage.settle(randomUUID(), 0)).toBe(false);
    const failed = await claimId('other', 700);
    expect(await usage.settle(failed)).toBe(true);
    expect(await claim('other', 1)).toBe('budget');
    // A crash leaves the claim open. Its reservation stays in the sum after it expires.
    await pool.query(
      'UPDATE ai_usage SET settled_at = NULL, cost_micros = NULL, expires_at = now()',
    );
    expect(await claim('other', 1)).toBe('budget');
    await pool.query("UPDATE ai_usage SET claimed_at = claimed_at - interval '32 days'");
    expect(await claim('other', 1000)).toBe('claimed');
  });

  it('refuses a request that could cost too much, and invalid claims', async () => {
    expect(await claim('tester', 1001)).toBe('too-expensive');
    await expect(usage.claim('tester', 'edit', 1, 0)).rejects.toThrow('Invalid AI usage claim');
    await expect(usage.claim('tester', 'compose' as 'edit', 1, 60)).rejects.toThrow();
    expect((await pool.query('SELECT 1 FROM ai_usage')).rowCount).toBe(0);
  });

  it('keeps the cost of a deleted account in the monthly sum', async () => {
    await pool.query(`
      INSERT INTO auth_users (google_subject, email) VALUES ('leaving', 'l@example.com');
      INSERT INTO auth_user_access (google_subject, ai_beta) VALUES ('leaving', true)`);
    await limits({ monthly_cost_micros: 1000 });
    await usage.settle(await claimId('leaving', 1000), 1000);
    await pool.query("DELETE FROM auth_users WHERE google_subject = 'leaving'");
    expect(await claim()).toBe('budget');
  });

  it('reports usage to an active administrator only', async () => {
    for (const actor of ['tester', 'unknown']) expect(await usage.report(actor)).toBeUndefined();
    const empty = {
      enabled: true,
      limits: { userDailyRequests: 100, userMinuteRequests: 100, monthlyCostMicros: 1_000_000 },
      monthRequests: 0,
      monthCostMicros: 0,
      todayRequests: 0,
      running: 0,
      accounts: [],
    };
    expect(await usage.report('admin')).toEqual(empty);
    await pool.query("UPDATE auth_users SET login_blocked = true WHERE google_subject = 'admin'");
    expect(await usage.report('admin')).toBeUndefined();
    await pool.query("UPDATE auth_users SET login_blocked = false WHERE google_subject = 'admin'");

    await pool.query(`
      INSERT INTO auth_users (google_subject, email) VALUES ('leaving', 'l@example.com');
      INSERT INTO auth_user_access (google_subject, ai_beta) VALUES ('leaving', true)`);
    await usage.settle(await claimId('leaving', 500), 400);
    await pool.query("DELETE FROM auth_users WHERE google_subject = 'leaving'");
    await usage.settle(await claimId('other', 1000), 30);
    await usage.settle(await claimId('other', 1000));
    await claimId('tester', 100);
    // A request of the last month is not in the report.
    await pool.query(
      "UPDATE ai_usage SET claimed_at = claimed_at - interval '32 days' WHERE id = $1",
      [await claimId('tester', 700)],
    );
    expect(await usage.report('admin')).toEqual({
      ...empty,
      monthRequests: 4,
      monthCostMicros: 1530,
      todayRequests: 4,
      running: 1,
      accounts: [
        { email: 'o@example.com', todayRequests: 2, monthRequests: 2, monthCostMicros: 1030 },
        { email: 't@example.com', todayRequests: 1, monthRequests: 1, monthCostMicros: 100 },
      ],
    });
    // The report and the claims must agree on what is left of the budget.
    await limits({ monthly_cost_micros: 1630 });
    expect([await claim('tester', 101), await claim('tester', 100)]).toEqual(['budget', 'claimed']);
    await usage.stop('admin');
    expect((await usage.report('admin'))?.enabled).toBe(false);
  });

  it('lets only an active administrator stop AI, and nobody start it', async () => {
    expect(await usage.stop('tester')).toBe('forbidden');
    expect(await claim()).toBe('claimed');
    expect(await usage.stop('admin')).toBe('stopped');
    expect(await claim()).toBe('disabled');
    expect(await usage.stop('admin')).toBe('stopped');
  });
});
