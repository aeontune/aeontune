import { createHash } from 'node:crypto';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { costMicros, freeProvider, MAX_OUTPUT_TOKENS } from '../server/ai-provider.js';
import type { AiProvider } from '../server/ai-provider.js';
import { AI_REFUSALS } from '../server/ai-usage.js';
import type { AiClaim, AiUsageStore } from '../server/ai-usage.js';
import { createApp } from '../server/app.js';
import type { Config } from '../server/app.js';
import { mockSongProvider } from '../server/mock-song-provider.js';
import { AI_SONG_VERSION } from '../shared/ai-song.js';
import type { SongRequest } from '../shared/ai-song.js';
import { FRONTEND, hostedAuth } from './fixtures/hosted-ai.js';

const cookieOf = (name: string) => name.padEnd(43, 'x');
const digest = (name: string) => createHash('sha256').update(cookieOf(name)).digest('hex');
const REPORT = {
  enabled: true,
  limits: { userDailyRequests: 60, userMinuteRequests: 12, monthlyCostMicros: 20_000_000 },
  monthRequests: 0,
  monthCostMicros: 0,
  todayRequests: 0,
  running: 0,
  accounts: [],
};
const song: SongRequest = { version: AI_SONG_VERSION, prompt: 'Trance', variation: 0 };

describe('cost of an AI request', () => {
  it('rounds up and refuses amounts that are not real', () => {
    const price = { input: 2_000_000, output: 10_000_000 };
    expect(costMicros(price, { input: 1000, output: 100 })).toBe(3000);
    expect(costMicros({ input: 1, output: 0 }, { input: 1, output: 0 })).toBe(1);
    for (const input of [-1, NaN, Infinity, Number.MAX_SAFE_INTEGER])
      expect(() => costMicros(price, { input, output: 0 })).toThrow('Invalid AI cost');
  });
});

describe('hosted AI routes', () => {
  let server: Server | undefined;
  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
    server = undefined;
  });

  function usageStore(
    claim: () => Promise<AiClaim> = async () => ({ outcome: 'claimed', id: 'c' }),
  ) {
    return {
      claim: vi.fn<AiUsageStore['claim']>(claim),
      settle: vi.fn<AiUsageStore['settle']>(async () => true),
      stop: vi.fn<AiUsageStore['stop']>(async (actor) =>
        actor === 'admin' ? 'stopped' : 'forbidden',
      ),
      report: vi.fn<AiUsageStore['report']>(async (actor) =>
        actor === 'admin' ? REPORT : undefined,
      ),
    };
  }

  async function start({
    usage = usageStore(),
    config = {},
  }: { usage?: ReturnType<typeof usageStore>; config?: Partial<Config> } = {}) {
    const beta = new Set(['tester']);
    const sessions = new Map(['tester', 'plain', 'admin'].map((name) => [digest(name), name]));
    const hosted = hostedAuth(sessions, (subject) => beta.has(subject), usage);
    const ask = vi.fn<AiProvider<SongRequest>['ask']>(async (request, { signal }) => ({
      proposal: await mockSongProvider(request, signal),
      tokens: { input: 100, output: 200 },
    }));
    const mockSong: AiProvider<SongRequest> = {
      price: { input: 1_000_000, output: 10_000_000 },
      maxInputTokens: ({ prompt }) => 500 + prompt.length,
      ask,
    };
    const app = createApp({ origins: [FRONTEND], auth: hosted.auth, mockSong, ...config });
    server = await new Promise<Server>((resolve) => {
      const started = app.listen(0, '127.0.0.1', () => resolve(started));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test address');
    const url = `http://127.0.0.1:${address.port}/api/v1/`;
    const headers = (name?: string) =>
      name ? { Cookie: '__Host-aeontune-session=' + cookieOf(name) } : undefined;
    const post = (name?: string, body: unknown = song, origin = FRONTEND, path = 'song') =>
      fetch(url + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin, ...headers(name) },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    const capabilities = async (name?: string) =>
      (await fetch(url + 'capabilities', { headers: headers(name) })).json();
    return { ...hosted, usage, ask, post, capabilities, beta, sessions };
  }

  it('offers the mock only where previews, permissions and limits exist', () => {
    const { auth } = hostedAuth(new Map(), () => true, usageStore());
    const mockSong = freeProvider(mockSongProvider);
    const create = (changes: object) =>
      createApp({ origins: [], auth: { ...auth, ...changes }, mockSong });
    expect(() => create({})).not.toThrow();
    // Production has no preview path.
    for (const missing of ['frontendPath', 'usage', 'access'])
      expect(() => create({ [missing]: undefined })).toThrow('test service with AI limits only');
  });

  it('answers a beta tester, and reserves and records the cost', async () => {
    const { post, usage, ask, capabilities } = await start();
    expect(await capabilities('tester')).toEqual({ apiVersion: 1, ai: false, mockSong: true });
    const response = await post('tester');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ plan: { genre: 'Trance' } });
    // 506 tokens in, and the output limit of a song at 10 micros each
    expect(usage.claim).toHaveBeenCalledWith('tester', 'song', 506 + 12_000, 60);
    expect(ask.mock.calls[0]![1].maxOutputTokens).toBe(MAX_OUTPUT_TOKENS.song);
    expect(usage.settle).toHaveBeenCalledExactlyOnceWith('c', 100 + 2000);
    expect((await post('tester', song, FRONTEND, 'edit')).status).toBe(503);
    expect((await post('tester', song, FRONTEND, 'compose')).status).toBe(503);
  });

  it('refuses others before it reads the request or claims anything', async () => {
    const { post, usage, ask, capabilities, beta, sessions } = await start();
    const statuses = async (name?: string, origin?: string) =>
      [await post(name, song, origin), await post(name, '{', origin)].map(({ status }) => status);
    expect(await statuses()).toEqual([401, 401]);
    expect(await statuses('forged')).toEqual([401, 401]);
    expect(await statuses('plain')).toEqual([403, 403]);
    expect(await statuses('admin')).toEqual([403, 403]);
    expect(await statuses('tester', 'https://aeontune.com')).toEqual([403, 403]);
    for (const name of [undefined, 'forged', 'plain', 'admin'])
      expect(await capabilities(name)).toEqual({ apiVersion: 1, ai: false });
    // A role in the request changes nothing.
    expect((await post('plain', { ...song, aiBeta: true, subject: 'tester' })).status).toBe(403);
    beta.clear();
    expect((await post('tester')).status).toBe(403);
    beta.add('tester');
    sessions.clear();
    expect((await post('tester')).status).toBe(401);
    expect(usage.claim).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it('shows usage and the emergency stop to administrators only', async () => {
    const { post, usage } = await start();
    for (const path of ['admin/ai', 'admin/ai/stop']) {
      const status = async (name?: string, origin?: string) =>
        (await post(name, {}, origin, path)).status;
      expect(await status()).toBe(401);
      expect(await status('admin', 'https://aeontune.com')).toBe(403);
      expect(usage.report.mock.calls.length + usage.stop.mock.calls.length).toBe(
        path === 'admin/ai' ? 0 : 2,
      );
      expect(await status('tester')).toBe(403);
      expect(await status('admin')).toBe(path === 'admin/ai' ? 200 : 204);
    }
    const response = await post('admin', {}, FRONTEND, 'admin/ai');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(REPORT);
    usage.stop.mockRejectedValueOnce(new Error('secret'));
    const failed = await post('admin', {}, FRONTEND, 'admin/ai/stop');
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain('secret');
  });

  it('does not count a request that is not valid, and never logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { post, usage } = await start();
    expect((await post('tester', { ...song, prompt: '' })).status).toBe(400);
    const broken = await post('tester', '{"prompt": secret melody}');
    expect(broken.status).toBe(400);
    expect(await broken.text()).not.toContain('secret');
    expect((await post('tester', { prompt: 'a'.repeat(20_000) })).status).toBe(413);
    expect(usage.claim).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses with the reason and never calls the provider', async () => {
    const usage = usageStore();
    const { post, ask } = await start({ usage });
    const statuses: Record<string, number> = {};
    for (const outcome of AI_REFUSALS) {
      usage.claim.mockResolvedValueOnce({ outcome });
      const response = await post('tester');
      statuses[outcome] = response.status;
      expect(await response.json()).toMatchObject({ reason: outcome });
      const wait = Number(response.headers.get('retry-after'));
      if (response.status === 429) {
        expect(wait).toBeGreaterThan(0);
        expect(wait).toBeLessThanOrEqual(86_400);
      }
    }
    expect(statuses).toEqual({
      disabled: 503,
      forbidden: 403,
      'too-expensive': 503,
      'daily-limit': 429,
      'rate-limit': 429,
      busy: 429,
      budget: 503,
    });
    expect(ask).not.toHaveBeenCalled();
    expect(usage.settle).not.toHaveBeenCalled();
  });

  it('refuses when sessions, permissions or limits cannot be read', async () => {
    const { post, ask, store, getAccess, usage, capabilities } = await start();
    for (const broken of [store.getSession, getAccess, usage.claim] as ReturnType<typeof vi.fn>[]) {
      broken.mockRejectedValueOnce(new Error('secret database detail'));
      const response = await post('tester');
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain('secret');
    }
    getAccess.mockRejectedValueOnce(new Error('down'));
    expect(await capabilities('tester')).toEqual({ apiVersion: 1, ai: false });
    expect(ask).not.toHaveBeenCalled();
  });

  it('counts the whole reservation when a provider fails without a cost', async () => {
    const { post, ask, usage } = await start({ config: { mockTimeoutMs: 30 } });
    const failures: Parameters<typeof ask.mockImplementationOnce>[0][] = [
      () => Promise.reject(new Error('secret')),
      () => new Promise(() => {}),
      async () => ({ proposal: {} }),
      async () => ({ proposal: {}, tokens: { input: NaN, output: 1 } }),
    ];
    for (const failure of failures) {
      ask.mockImplementationOnce(failure);
      const response = await post('tester');
      expect(response.status).toBe(502);
      expect(await response.text()).not.toContain('secret');
      expect(usage.settle).toHaveBeenLastCalledWith('c', undefined);
    }
    expect(usage.settle).toHaveBeenCalledTimes(failures.length);
  });

  it('records a known cost of an answer it cannot use, and refuses one over the limit', async () => {
    const { post, ask, usage } = await start();
    ask.mockResolvedValueOnce({ proposal: {}, tokens: { input: 1, output: 1 } });
    expect((await post('tester')).status).toBe(502);
    expect(usage.settle).toHaveBeenLastCalledWith('c', 11);
    ask.mockImplementationOnce(async (request, { signal }) => ({
      proposal: await mockSongProvider(request, signal),
      tokens: { input: 0, output: MAX_OUTPUT_TOKENS.song + 1 },
    }));
    expect((await post('tester')).status).toBe(502);
    expect(usage.settle).toHaveBeenLastCalledWith('c', 12_010);
  });

  it('still answers when the cost cannot be recorded, and logs no details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { post, usage } = await start();
    usage.settle.mockRejectedValueOnce(new Error('secret'));
    expect((await post('tester')).status).toBe(200);
    expect(log.mock.calls).toEqual([['Could not record the cost of an AI request.']]);
  });
});
