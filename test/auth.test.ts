import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import type { AccessStore } from '../server/access.js';
import type { AuthConfig, Identity, LoginTransaction, SessionStore } from '../server/auth.js';

const FRONTEND = 'https://previews.aeontune.com';
const CALLBACK = 'https://api-test.example/auth/google/callback';
const identity: Identity = {
  subject: 'verified-subject',
  email: 'test@example.com',
  emailVerified: true,
};
let server: Server | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
  }
  server = undefined;
});

function mockStore(): SessionStore {
  const logins = new Map<string, { value: LoginTransaction; expires: number }>();
  const sessions = new Map<string, { value: Identity; expires: number }>();
  return {
    async saveLogin(id, value, expires) {
      logins.set(id, { value, expires });
    },
    async consumeLogin(id) {
      const entry = logins.get(id);
      logins.delete(id);
      return entry && entry.expires > Date.now() ? entry.value : undefined;
    },
    async saveSession(id, value, expires) {
      sessions.set(id, { value, expires });
      return true;
    },
    async getSession(id) {
      const entry = sessions.get(id);
      return entry && entry.expires > Date.now() ? entry.value : undefined;
    },
    async revokeSession(id) {
      sessions.delete(id);
    },
  };
}

async function start(
  store = mockStore(),
  access?: AccessStore,
  options?: Partial<
    Pick<
      AuthConfig,
      'allowedEmails' | 'loginRequestsPerMinute' | 'frontendPath' | 'frontendOrigin' | 'callbackUrl'
    >
  >,
) {
  const verifyCallback = vi.fn(async () => identity);
  const authorizationUrl = vi.fn(async (tx: LoginTransaction) => {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('state', tx.state);
    return url;
  });
  const app = createApp({
    origins: [FRONTEND, 'https://other.example'],
    auth: {
      frontendOrigin: FRONTEND,
      callbackUrl: CALLBACK,
      store,
      access,
      ...options,
      provider: {
        authorizationUrl,
        verifyCallback,
      },
    },
  });
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  const address = server!.address();
  if (!address || typeof address === 'string') throw new Error('No test address');
  const base = 'http://127.0.0.1:' + address.port;
  async function begin() {
    const response = await fetch(base + '/auth/google/start', { redirect: 'manual' });
    expect(response.status).toBe(303);
    const header = response.headers.get('set-cookie')!;
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=Lax');
    expect(header).not.toContain('Domain=');
    const cookie = header.split(';')[0];
    const state = new URL(response.headers.get('location')!).searchParams.get('state')!;
    return { cookie, state };
  }
  async function callback(cookie: string, state: string, session?: string) {
    return fetch(base + '/auth/google/callback?code=mock&state=' + state, {
      headers: { Cookie: session ? cookie + '; ' + session : cookie },
      redirect: 'manual',
    });
  }
  return { base, begin, callback, authorizationUrl, verifyCallback };
}

describe('reviewed preview sign-in', () => {
  it('sets the session at the API and redirects to the configured PR path', async () => {
    const { begin, callback, base } = await start(mockStore(), undefined, {
      frontendPath: '/pr-35/',
    });
    const availability = await fetch(base + '/api/v1/session', { headers: { Origin: FRONTEND } });
    expect(availability.headers.get('access-control-allow-credentials')).toBe('true');
    const production = await fetch(base + '/api/v1/session', {
      headers: { Origin: 'https://www.aeontune.com' },
    });
    expect(production.headers.has('access-control-allow-origin')).toBe(false);
    expect(await availability.json()).toMatchObject({
      loginAvailable: true,
      previewPath: '/pr-35/',
    });
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(FRONTEND + '/pr-35/app/');
    expect(
      response.headers
        .getSetCookie()
        .some(
          (cookie) => cookie.startsWith('__Host-aeontune-session=') && !cookie.includes('Domain='),
        ),
    ).toBe(true);
  });
});

describe('production sign-in', () => {
  it('accepts a verified account and returns to the fixed production frontend', async () => {
    const store = mockStore();
    const saved = vi.spyOn(store, 'saveSession');
    const { begin, callback, base } = await start(store, undefined, {
      frontendOrigin: 'https://www.aeontune.com',
      callbackUrl: 'https://api.aeontune.com/auth/google/callback',
    });
    const availability = await fetch(base + '/api/v1/session');
    expect(await availability.json()).toEqual({ authenticated: false, loginAvailable: true });
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://www.aeontune.com/app/');
    expect(saved).toHaveBeenCalledWith(expect.any(String), identity, expect.any(Number));
  });
});

describe('restricted hosted sign-in', () => {
  it('rejects a verified account outside the allowlist before persisting a session', async () => {
    const store = mockStore();
    const saveSession = vi.spyOn(store, 'saveSession');
    const { begin, callback } = await start(store, undefined, {
      allowedEmails: new Set(['someone@example.com']),
    });
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(403);
    expect(saveSession).not.toHaveBeenCalled();
    expect(response.headers.getSetCookie().some((cookie) => cookie.includes('session='))).toBe(
      false,
    );
  });

  it('signs in the allowed account and rejects its session after removal from the allowlist', async () => {
    const allowedEmails = new Set([identity.email]);
    const { begin, callback, base } = await start(mockStore(), undefined, { allowedEmails });
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(303);
    const session = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('__Host-aeontune-session='))!
      .split(';')[0];
    const readSession = async () => {
      const result = await fetch(base + '/api/v1/session', { headers: { Cookie: session } });
      return result.json();
    };
    expect(await readSession()).toMatchObject({ authenticated: true });
    allowedEmails.clear();
    expect(await readSession()).toEqual({ authenticated: false, loginAvailable: true });
    allowedEmails.add(identity.email);
    expect(await readSession()).toEqual({ authenticated: false, loginAvailable: true });
  });

  it('limits requests to the Google sign-in routes without blocking session reads', async () => {
    const { begin, base } = await start(mockStore(), undefined, { loginRequestsPerMinute: 1 });
    await begin();
    const limited = await fetch(base + '/auth/google/callback');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect((await fetch(base + '/api/v1/session')).status).toBe(200);
  });
});

describe('beta access authorization', () => {
  it('uses the verified session subject, requires the frontend origin, and keeps AI disabled', async () => {
    const getAccess = vi.fn<AccessStore['getAccess']>();
    const setBetaAccess = vi.fn<AccessStore['setBetaAccess']>();
    const findAccounts = vi.fn<AccessStore['findAccounts']>();
    const listAccounts = vi.fn<AccessStore['listAccounts']>();
    const setLoginBlocked = vi.fn<AccessStore['setLoginBlocked']>();
    const setAdministrator = vi.fn<AccessStore['setAdministrator']>();
    const { base, begin, callback } = await start(mockStore(), {
      getAccess,
      setBetaAccess,
      findAccounts,
      listAccounts,
      setLoginBlocked,
      setAdministrator,
    });
    const post = (
      cookie = '',
      origin = FRONTEND,
      body = { subject: 'tester-subject', enabled: true },
    ) =>
      fetch(base + '/api/v1/admin/beta', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const search = (cookie = '', origin = FRONTEND, email = 'tester@example.com') =>
      fetch(base + '/api/v1/admin/accounts/search', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

    expect((await fetch(base + '/api/v1/access')).status).toBe(401);
    expect((await post()).status).toBe(401);
    expect((await search()).status).toBe(401);
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(303);
    const session = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('__Host-aeontune-session='))!
      .split(';')[0];

    expect((await post(session, 'https://other.example')).status).toBe(403);
    const forged = { subject: 'tester-subject', enabled: true, administrator: true };
    expect((await post(session, FRONTEND, forged)).status).toBe(400);
    expect(setBetaAccess).not.toHaveBeenCalled();
    expect((await search(session, 'https://other.example')).status).toBe(403);
    expect((await search(session, FRONTEND, 'tester')).status).toBe(400);
    expect(findAccounts).not.toHaveBeenCalled();
    findAccounts.mockResolvedValueOnce(undefined);
    expect((await search(session)).status).toBe(403);
    const tester = {
      subject: 'tester-subject',
      email: 'tester@example.com',
      aiBeta: false,
      administrator: false,
      loginBlocked: false,
    };
    findAccounts.mockResolvedValueOnce([tester]);
    const searchResponse = await search(session);
    expect(searchResponse.headers.get('cache-control')).toBe('no-store');
    expect(await searchResponse.json()).toEqual([tester]);
    expect(findAccounts).toHaveBeenLastCalledWith(identity.subject, tester.email);
    const adminRequest = (path: string, body: object, origin = FRONTEND) =>
      fetch(base + '/api/v1/admin/' + path, {
        method: 'POST',
        headers: { Cookie: session, Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    listAccounts.mockResolvedValueOnce(undefined);
    expect((await adminRequest('accounts', {})).status).toBe(403);
    listAccounts.mockResolvedValueOnce(
      Array.from({ length: 26 }, (_, index) => ({ ...tester, subject: 'user-' + index })),
    );
    const listing = await (await adminRequest('accounts', {})).json();
    expect(listing.accounts).toHaveLength(25);
    expect(listing.next).toBe('user-24');
    expect(
      (
        await adminRequest(
          'login-block',
          { subject: tester.subject, enabled: true },
          'https://other.example',
        )
      ).status,
    ).toBe(403);
    expect(setLoginBlocked).not.toHaveBeenCalled();
    setLoginBlocked.mockResolvedValueOnce('updated');
    expect(
      (await adminRequest('login-block', { subject: tester.subject, enabled: true })).status,
    ).toBe(204);
    setAdministrator.mockResolvedValueOnce('protected');
    expect(
      (await adminRequest('administrator', { subject: identity.subject, enabled: false })).status,
    ).toBe(409);

    getAccess.mockResolvedValueOnce({ administrator: false, aiBeta: true });
    const accessResponse = await fetch(base + '/api/v1/access', { headers: { Cookie: session } });
    expect(accessResponse.headers.get('cache-control')).toBe('no-store');
    expect(await accessResponse.json()).toEqual({ administrator: false, aiBeta: true });
    expect(getAccess).toHaveBeenCalledWith(identity.subject);

    setBetaAccess.mockResolvedValueOnce('forbidden');
    expect((await post(session)).status).toBe(403);
    setBetaAccess.mockResolvedValueOnce('missing');
    expect((await post(session)).status).toBe(404);
    setBetaAccess.mockResolvedValueOnce('updated');
    expect((await post(session)).status).toBe(204);
    expect(setBetaAccess).toHaveBeenLastCalledWith(identity.subject, 'tester-subject', true);
    expect(
      (
        await fetch(base + '/api/v1/compose', {
          method: 'POST',
          headers: { Cookie: session },
        })
      ).status,
    ).toBe(503);
  });
});

describe('authentication foundation (mock identity provider only)', () => {
  it('creates a verified session and prevents callback replay', async () => {
    const { base, begin, callback, verifyCallback } = await start();
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(FRONTEND + '/app/');
    const header = response.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-aeontune-session='))!;
    const session = header.split(';')[0];
    const result = await fetch(base + '/api/v1/session', { headers: { Cookie: session } });
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(await result.json()).toEqual({
      authenticated: true,
      loginAvailable: true,
      user: identity,
      ai: false,
    });
    expect((await callback(login.cookie, login.state)).status).toBe(400);
    expect(verifyCallback).toHaveBeenCalledTimes(1);
    expect(
      (
        await fetch(base + '/api/v1/compose', {
          method: 'POST',
          headers: { Cookie: session },
        })
      ).status,
    ).toBe(503);
  });

  it('rejects invalid state before calling the identity provider', async () => {
    const { begin, callback, verifyCallback } = await start();
    const login = await begin();
    expect((await callback(login.cookie, 'wrong')).status).toBe(400);
    expect(verifyCallback).not.toHaveBeenCalled();
  });

  it('rejects duplicate authorization codes before calling the identity provider', async () => {
    const { base, begin, verifyCallback } = await start();
    const login = await begin();
    const response = await fetch(
      base + '/auth/google/callback?code=first&code=second&state=' + login.state,
      { headers: { Cookie: login.cookie }, redirect: 'manual' },
    );
    expect(response.status).toBe(400);
    expect(verifyCallback).not.toHaveBeenCalled();
  });

  it.each(['https://outside.example/auth', 'https://user@accounts.google.com/auth'])(
    'refuses an unsafe sign-in redirect to %s',
    async (url) => {
      const { base, authorizationUrl } = await start();
      authorizationUrl.mockResolvedValueOnce(new URL(url));
      const response = await fetch(base + '/auth/google/start', { redirect: 'manual' });
      expect(response.status).toBe(503);
      expect(response.headers.has('location')).toBe(false);
    },
  );

  it('rejects missing login cookies', async () => {
    const { callback, verifyCallback } = await start();
    expect((await callback('', 'arbitrary')).status).toBe(400);
    expect(verifyCallback).not.toHaveBeenCalled();
  });

  it('requires the trusted origin for logout and revokes the session', async () => {
    const { base, begin, callback } = await start();
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    const session = response.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-aeontune-session='))!
      .split(';')[0];
    const logout = (origin: string) =>
      fetch(base + '/auth/logout', {
        method: 'POST',
        headers: { Cookie: session, Origin: origin },
      });
    expect((await logout('https://other.example')).status).toBe(403);
    expect((await logout(FRONTEND)).status).toBe(204);
    const result = await fetch(base + '/api/v1/session', { headers: { Cookie: session } });
    expect(await result.json()).toEqual({ authenticated: false, loginAvailable: true });
  });

  it('rejects a failed provider verification', async () => {
    const { begin, callback, verifyCallback } = await start();
    verifyCallback.mockRejectedValueOnce(new Error('mock-sensitive-provider-details'));
    const login = await begin();
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Google sign-in failed' });
    expect(
      response.headers.getSetCookie().some((c) => c.startsWith('__Host-aeontune-session=')),
    ).toBe(false);
  });

  it('only allows the configured frontend to make credentialed CORS requests', async () => {
    const { base } = await start();
    const lookup = (origin: string) =>
      fetch(base + '/api/v1/session', { headers: { Origin: origin } });
    const trusted = await lookup(FRONTEND);
    expect(trusted.headers.get('access-control-allow-origin')).toBe(FRONTEND);
    expect(trusted.headers.get('access-control-allow-credentials')).toBe('true');
    const otherAllowedOrigin = await lookup('https://other.example');
    expect(otherAllowedOrigin.headers.get('access-control-allow-origin')).toBe(
      'https://other.example',
    );
    expect(otherAllowedOrigin.headers.has('access-control-allow-credentials')).toBe(false);
    const rejected = await lookup('https://outside.example');
    expect(rejected.headers.has('access-control-allow-origin')).toBe(false);
  });

  it('consumes a login only once when two callbacks arrive concurrently', async () => {
    const { begin, callback, verifyCallback } = await start();
    const login = await begin();
    const responses = await Promise.all([
      callback(login.cookie, login.state),
      callback(login.cookie, login.state),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([303, 400]);
    expect(verifyCallback).toHaveBeenCalledTimes(1);
  });

  it('expires a login transaction after ten minutes', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const { begin, callback, verifyCallback } = await start();
    const login = await begin();
    clock.mockReturnValue(now + 10 * 60 * 1000);
    expect((await callback(login.cookie, login.state)).status).toBe(400);
    expect(verifyCallback).not.toHaveBeenCalled();
  });

  it('rotates the session on sign-in and expires it after eight hours', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const { base, begin, callback } = await start();
    const signIn = async (previousSession?: string) => {
      const login = await begin();
      const response = await callback(login.cookie, login.state, previousSession);
      expect(response.status).toBe(303);
      return response.headers
        .getSetCookie()
        .find((value) => value.startsWith('__Host-aeontune-session='))!
        .split(';')[0];
    };
    const lookup = async (session: string) => {
      const response = await fetch(base + '/api/v1/session', { headers: { Cookie: session } });
      return response.json();
    };
    const original = await signIn();
    const rotated = await signIn(original);
    expect(rotated).not.toBe(original);
    expect(await lookup(original)).toMatchObject({ authenticated: false });
    expect(await lookup(rotated)).toMatchObject({ authenticated: true, user: identity });
    clock.mockReturnValue(now + 8 * 60 * 60 * 1000);
    expect(await lookup(rotated)).toMatchObject({ authenticated: false });
  });

  it('handles a login store failure without disclosing details or exchanging the code', async () => {
    const store = mockStore();
    const { begin, callback, verifyCallback } = await start(store);
    const login = await begin();
    vi.spyOn(store, 'consumeLogin').mockRejectedValueOnce(
      new Error('mock-sensitive-store-details'),
    );
    const response = await callback(login.cookie, login.state);
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'Authentication is unavailable' });
    expect(verifyCallback).not.toHaveBeenCalled();
  });
});
