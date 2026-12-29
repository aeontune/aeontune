import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { ErrorRequestHandler, Request, Response } from 'express';
import { ACCOUNT_PAGE_SIZE } from './access.js';
import type { AccessStore } from './access.js';
import type { AiUsageStore } from './ai-usage.js';

export interface Identity {
  subject: string;
  email: string;
  emailVerified: true;
}

export interface LoginTransaction {
  state: string;
  nonce: string;
  verifier: string;
}

export interface IdentityProvider {
  authorizationUrl(transaction: LoginTransaction): Promise<URL>;
  // The concrete OIDC library must validate signature, issuer, audience,
  // expiry, nonce, state and PKCE before returning verified identity.
  verifyCallback(url: URL, transaction: LoginTransaction): Promise<Identity>;
}

export interface SessionStore {
  saveLogin(id: string, value: LoginTransaction, expires: number): Promise<void>;
  // Atomically remove the entry and return it only if it has not expired.
  consumeLogin(id: string): Promise<LoginTransaction | undefined>;
  saveSession(id: string, value: Identity, expires: number): Promise<boolean>;
  // Return only an unexpired session.
  getSession(id: string): Promise<Identity | undefined>;
  revokeSession(id: string): Promise<void>;
}

export interface AuthConfig {
  frontendOrigin: string;
  /** Path of the reviewed preview. Only the test service has one. */
  frontendPath?: string;
  callbackUrl: string;
  provider: IdentityProvider;
  store: SessionStore;
  access?: AccessStore;
  /** Limits for AI requests. No AI route works without them. */
  usage?: AiUsageStore;
  allowedEmails?: ReadonlySet<string>;
  loginRequestsPerMinute?: number;
}

const LOGIN_COOKIE = '__Host-aeontune-login';
const SESSION_COOKIE = '__Host-aeontune-session';
const LOGIN_MS = 10 * 60 * 1000;
const SESSION_MS = 8 * 60 * 60 * 1000;
const COOKIE = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' };
const opaque = () => randomBytes(32).toString('base64url');
const digest = (id: string) => createHash('sha256').update(id).digest('hex');

function cookie(req: Request, name: string) {
  const values = (req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name + '='));
  const value = values.length === 1 ? values[0].slice(name.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value) : undefined;
}

function clearLogin(res: Response) {
  res.clearCookie(LOGIN_COOKIE, COOKIE);
}

export async function sessionIdentity(req: Request, config: AuthConfig) {
  const id = cookie(req, SESSION_COOKIE);
  if (!id) return undefined;
  const identity = await config.store.getSession(id);
  if (identity && config.allowedEmails && !config.allowedEmails.has(identity.email.toLowerCase())) {
    await config.store.revokeSession(id);
    return undefined;
  }
  return identity;
}

export function parseGoogleCallbackUrl(value: string) {
  const callback = new URL(value);
  if (callback.protocol !== 'https:' || value !== callback.origin + '/auth/google/callback') {
    throw new Error('Invalid Google callback URL');
  }
  return callback;
}

export function createAuthRouter(config?: AuthConfig) {
  const router = Router();
  const callbackUrl = config && parseGoogleCallbackUrl(config.callbackUrl);
  if (config) {
    const frontend = new URL(config.frontendOrigin);
    if (frontend.protocol !== 'https:' || frontend.origin !== config.frontendOrigin) {
      throw new Error('Invalid authentication configuration');
    }
    if (config.frontendPath !== undefined && !/^\/pr-[1-9][0-9]*\/$/.test(config.frontendPath)) {
      throw new Error('Invalid authentication return path');
    }
  }

  router.use(['/auth', '/api/v1/session', '/api/v1/access', '/api/v1/admin'], (_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    next();
  });

  const limit = config?.loginRequestsPerMinute;
  if (limit) {
    let windowEnds = 0;
    let remaining = 0;
    router.use(['/auth/google/start', '/auth/google/callback'], (_req, res, next) => {
      const now = Date.now();
      if (now >= windowEnds) {
        windowEnds = now + 60_000;
        remaining = limit;
      }
      if (remaining <= 0) {
        res.set('Retry-After', String(Math.ceil((windowEnds - now) / 1000)));
        res.status(429).json({ error: 'Too many sign-in requests. Try again shortly.' });
        return;
      }
      remaining--;
      next();
    });
  }

  router.get('/api/v1/session', async (req, res) => {
    if (!config) {
      res.json({ authenticated: false, loginAvailable: false });
      return;
    }
    const identity = await sessionIdentity(req, config);
    const availability = { loginAvailable: true, previewPath: config.frontendPath };
    res.json(
      identity
        ? { ...availability, authenticated: true, user: identity, ai: false }
        : { ...availability, authenticated: false },
    );
  });

  router.get('/api/v1/access', async (req, res) => {
    if (!config?.access) {
      res.status(503).json({ error: 'Access information is unavailable' });
      return;
    }
    const identity = await sessionIdentity(req, config);
    if (!identity) {
      res.status(401).json({ error: 'Sign-in required' });
      return;
    }
    res.json(await config.access.getAccess(identity.subject));
  });

  async function adminRequest(req: Request, res: Response) {
    if (!config?.access) {
      res.status(503).json({ error: 'Account management is unavailable' });
      return;
    }
    if (req.get('Origin') !== config.frontendOrigin) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
    const identity = await sessionIdentity(req, config);
    if (!identity) {
      res.status(401).json({ error: 'Sign-in required' });
      return;
    }
    return { access: config.access, actor: identity.subject };
  }

  router.post('/api/v1/admin/accounts/search', async (req, res) => {
    const admin = await adminRequest(req, res);
    if (!admin) return;
    const email = req.body?.email;
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'A complete email address is required' });
      return;
    }
    const accounts = await admin.access.findAccounts(admin.actor, email);
    if (!accounts) {
      res.status(403).json({ error: 'Administrator access required' });
      return;
    }
    res.json(accounts);
  });

  router.post('/api/v1/admin/accounts', async (req, res) => {
    const admin = await adminRequest(req, res);
    if (!admin) return;
    const after = req.body?.after;
    if (after !== undefined && (typeof after !== 'string' || !after.trim() || after.length > 255)) {
      res.status(400).json({ error: 'Invalid account cursor' });
      return;
    }
    const rows = await admin.access.listAccounts(admin.actor, after);
    if (!rows) {
      res.status(403).json({ error: 'Administrator access required' });
      return;
    }
    const accounts = rows.slice(0, ACCOUNT_PAGE_SIZE);
    res.json({ accounts, next: rows.length > ACCOUNT_PAGE_SIZE ? accounts.at(-1)?.subject : null });
  });

  async function updateAccount(
    req: Request,
    res: Response,
    action: 'beta' | 'login-block' | 'administrator',
  ) {
    const admin = await adminRequest(req, res);
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    if (
      !body ||
      typeof body.subject !== 'string' ||
      !body.subject.trim() ||
      body.subject.length > 255 ||
      typeof body.enabled !== 'boolean' ||
      Object.keys(body).length !== 2
    ) {
      res.status(400).json({ error: 'A subject and access setting are required' });
      return;
    }
    const outcome =
      action === 'login-block'
        ? await admin.access.setLoginBlocked(admin.actor, body.subject, body.enabled)
        : action === 'administrator'
          ? await admin.access.setAdministrator(admin.actor, body.subject, body.enabled)
          : await admin.access.setBetaAccess(admin.actor, body.subject, body.enabled);
    if (outcome === 'forbidden') {
      res.status(403).json({ error: 'Administrator access required' });
      return;
    }
    if (outcome === 'missing') {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (outcome === 'protected') {
      res.status(409).json({ error: 'This account change is not allowed' });
      return;
    }
    res.status(204).end();
  }

  // The administrator permission is checked in the database, as for accounts.
  router.post('/api/v1/admin/ai', async (req, res) => {
    const admin = await adminRequest(req, res);
    if (!admin) return;
    if (!config?.usage) {
      res.status(503).json({ error: 'AI usage is unavailable' });
      return;
    }
    const report = await config.usage.report(admin.actor);
    if (report) res.json(report);
    else res.status(403).json({ error: 'Administrator access required' });
  });

  router.post('/api/v1/admin/ai/stop', async (req, res) => {
    const admin = await adminRequest(req, res);
    if (!admin) return;
    if (!config?.usage) {
      res.status(503).json({ error: 'AI usage is unavailable' });
      return;
    }
    if ((await config.usage.stop(admin.actor)) === 'stopped') res.status(204).end();
    else res.status(403).json({ error: 'Administrator access required' });
  });

  router.post('/api/v1/admin/beta', (req, res) => updateAccount(req, res, 'beta'));
  router.post('/api/v1/admin/login-block', (req, res) => updateAccount(req, res, 'login-block'));
  router.post('/api/v1/admin/administrator', (req, res) =>
    updateAccount(req, res, 'administrator'),
  );

  router.get('/auth/google/start', async (req, res) => {
    if (!config) {
      res.status(503).json({ error: 'Google sign-in is unavailable' });
      return;
    }
    const previous = cookie(req, LOGIN_COOKIE);
    const id = opaque();
    const transaction = { state: opaque(), nonce: opaque(), verifier: opaque() };
    try {
      if (previous) await config.store.consumeLogin(previous);
      const url = await config.provider.authorizationUrl(transaction);
      if (url.origin !== 'https://accounts.google.com' || url.username || url.password) {
        throw new Error('Unexpected authorization URL');
      }
      await config.store.saveLogin(digest(id), transaction, Date.now() + LOGIN_MS);
      res.cookie(LOGIN_COOKIE, id, { ...COOKIE, maxAge: LOGIN_MS });
      res.redirect(303, url.href);
    } catch {
      clearLogin(res);
      res.status(503).json({ error: 'Google sign-in is unavailable' });
    }
  });

  router.get('/auth/google/callback', async (req, res) => {
    clearLogin(res);
    if (!config || !callbackUrl) {
      res.status(503).json({ error: 'Google sign-in is unavailable' });
      return;
    }
    const id = cookie(req, LOGIN_COOKIE);
    const transaction = id ? await config.store.consumeLogin(id) : undefined;
    if (!transaction) {
      res.status(400).json({ error: 'Invalid or expired login' });
      return;
    }
    const callback = new URL(callbackUrl);
    const queryStart = req.originalUrl.indexOf('?');
    if (queryStart !== -1) callback.search = req.originalUrl.slice(queryStart);
    const state = callback.searchParams.getAll('state');
    const code = callback.searchParams.getAll('code');
    if (
      state.length !== 1 ||
      state[0] !== transaction.state ||
      code.length !== 1 ||
      !code[0] ||
      callback.searchParams.has('error')
    ) {
      res.status(400).json({ error: 'Invalid or expired login' });
      return;
    }
    const identity = await config.provider
      .verifyCallback(callback, transaction)
      .catch(() => undefined);
    if (
      !identity ||
      typeof identity.subject !== 'string' ||
      !identity.subject.trim() ||
      typeof identity.email !== 'string' ||
      !identity.email.trim() ||
      identity.emailVerified !== true
    ) {
      res.status(401).json({ error: 'Google sign-in failed' });
      return;
    }
    if (config.allowedEmails && !config.allowedEmails.has(identity.email.toLowerCase())) {
      res.status(403).json({ error: 'This Google account is not permitted to sign in' });
      return;
    }
    const old = cookie(req, SESSION_COOKIE);
    if (old) await config.store.revokeSession(old);
    const session = opaque();
    const saved = await config.store.saveSession(
      digest(session),
      { subject: identity.subject, email: identity.email, emailVerified: true },
      Date.now() + SESSION_MS,
    );
    if (!saved) {
      res.status(403).json({ error: 'This Google account is not permitted to sign in' });
      return;
    }
    res.cookie(SESSION_COOKIE, session, { ...COOKIE, maxAge: SESSION_MS });
    res.redirect(303, config.frontendOrigin + (config.frontendPath ?? '/') + 'app/');
  });

  router.post('/auth/logout', async (req, res) => {
    if (!config) {
      res.status(503).json({ error: 'Google sign-in is unavailable' });
      return;
    }
    if (req.get('Origin') !== config.frontendOrigin) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
    const id = cookie(req, SESSION_COOKIE);
    if (id) await config.store.revokeSession(id);
    res.clearCookie(SESSION_COOKIE, COOKIE);
    res.status(204).end();
  });

  // Keep store errors out of Express's default error response and logging.
  const unavailable: ErrorRequestHandler = (_error, _req, res, next) => {
    if (res.headersSent) {
      next(new Error('Authentication is unavailable'));
      return;
    }
    res.status(503).json({ error: 'Authentication is unavailable' });
  };
  router.use(unavailable);

  return router;
}
