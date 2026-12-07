import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGoogleIdentityProvider } from '../server/google-oidc.js';

const ISSUER = 'https://accounts.google.com';
const DISCOVERY = ISSUER + '/.well-known/openid-configuration';
const AUTHORIZE = ISSUER + '/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
const CLIENT_ID = 'mock-client.apps.googleusercontent.com';
const CLIENT_SECRET = 'mock-secret';
const CALLBACK = 'https://api-test.example/auth/google/callback';
const TRANSACTION = {
  state: 'mock-state',
  nonce: 'mock-nonce',
  verifier: 'mock-verifier-held-server-side-for-this-test',
};
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });

function signIdToken(overrides: Record<string, unknown>, signingKey = keys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid: 'mock-key' };
  const claims = {
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: 'stable-google-subject',
    email: 'user@example.com',
    email_verified: true,
    nonce: TRANSACTION.nonce,
    iat: now,
    exp: now + 300,
    ...overrides,
  };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const payload = encode(header) + '.' + encode(claims);
  return payload + '.' + sign('sha256', Buffer.from(payload), signingKey).toString('base64url');
}

function mockGoogle({
  idToken = signIdToken({}),
  discoveryIssuer = ISSUER,
  tokenStatus = 200,
}: {
  idToken?: string | null;
  discoveryIssuer?: string;
  tokenStatus?: number;
} = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    switch (String(url)) {
      case DISCOVERY:
        return Response.json({
          issuer: discoveryIssuer,
          authorization_endpoint: AUTHORIZE,
          token_endpoint: TOKEN,
          jwks_uri: JWKS,
          code_challenge_methods_supported: ['S256'],
          id_token_signing_alg_values_supported: ['RS256'],
        });
      case TOKEN:
        expect(init?.method).toBe('POST');
        expect(init?.body).toBeInstanceOf(URLSearchParams);
        expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
          grant_type: 'authorization_code',
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          redirect_uri: CALLBACK,
          code: 'mock-code',
          code_verifier: TRANSACTION.verifier,
        });
        return tokenStatus === 200
          ? Response.json({
              access_token: 'mock-access-token',
              refresh_token: 'mock-refresh-token',
              token_type: 'Bearer',
              id_token: idToken ?? undefined,
            })
          : Response.json(
              { error: 'invalid_grant', error_description: 'mock-sensitive-provider-details' },
              { status: tokenStatus },
            );
      case JWKS:
        return Response.json({
          keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'mock-key', use: 'sig' }],
        });
      default:
        throw new Error('Unexpected mocked OIDC request');
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const connect = (callbackUrl = CALLBACK) =>
  createGoogleIdentityProvider({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, callbackUrl });
const response = () => new URL(CALLBACK + '?code=mock-code&state=' + TRANSACTION.state);

afterEach(() => vi.unstubAllGlobals());

describe('Google OIDC adapter', () => {
  it('discovers Google and builds a code-only request with the configured callback and S256 PKCE', async () => {
    const fetchMock = mockGoogle();
    const provider = await connect();
    const url = await provider.authorizationUrl(TRANSACTION);
    expect(url.origin + url.pathname).toBe(AUTHORIZE);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT_ID,
      redirect_uri: CALLBACK,
      response_type: 'code',
      scope: 'openid email profile',
      state: TRANSACTION.state,
      nonce: TRANSACTION.nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(TRANSACTION.verifier).digest('base64url'),
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([DISCOVERY]);
  });

  it('exchanges the code and verifies a signed ID token against the discovered JWKS', async () => {
    const fetchMock = mockGoogle();
    const provider = await connect();
    expect(await provider.verifyCallback(response(), TRANSACTION)).toEqual({
      subject: 'stable-google-subject',
      email: 'user@example.com',
      emailVerified: true,
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([DISCOVERY, TOKEN, JWKS]);
  });

  it('rejects discovery metadata with a different issuer', async () => {
    mockGoogle({ discoveryIssuer: 'https://other.example' });
    await expect(connect()).rejects.toThrow('Google OIDC discovery failed');
  });

  it.each([
    'http://localhost:4201/auth/google/callback',
    CALLBACK + '?extra=value',
    CALLBACK + '#fragment',
    'https://api-test.example/oidc/callback',
  ])('rejects invalid configured callback %s before discovery', async (callbackUrl) => {
    const fetchMock = mockGoogle();
    await expect(connect(callbackUrl)).rejects.toThrow('Invalid Google callback URL');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong state', CALLBACK + '?code=mock-code&state=wrong'],
    ['duplicate state', CALLBACK + '?code=mock-code&state=mock-state&state=mock-state'],
    ['missing state', CALLBACK + '?code=mock-code'],
    ['provider denial', CALLBACK + '?error=access_denied&state=mock-state'],
    [
      'different origin',
      'https://other.example/auth/google/callback?code=mock-code&state=mock-state',
    ],
    ['different path', 'https://api-test.example/other?code=mock-code&state=mock-state'],
  ])('rejects %s without exchanging the code', async (_description, url) => {
    const fetchMock = mockGoogle();
    const provider = await connect();
    await expect(provider.verifyCallback(new URL(url), TRANSACTION)).rejects.toThrow(
      'Google OIDC verification failed',
    );
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([DISCOVERY]);
  });

  it.each([
    ['wrong issuer', { iss: 'https://other.example' }],
    ['wrong audience', { aud: 'different-client' }],
    ['expired token', { exp: 1 }],
    ['wrong nonce', { nonce: 'unexpected-nonce' }],
    ['missing nonce', { nonce: undefined }],
    ['missing subject', { sub: undefined }],
    ['blank subject', { sub: ' ' }],
    ['missing email', { email: undefined }],
    ['unverified email', { email_verified: false }],
    ['non-boolean email verification', { email_verified: 'true' }],
  ])('rejects a correctly signed token with %s', async (_description, claims) => {
    mockGoogle({ idToken: signIdToken(claims) });
    const provider = await connect();
    await expect(provider.verifyCallback(response(), TRANSACTION)).rejects.toThrow(
      'Google OIDC verification failed',
    );
  });

  it('rejects a token signed by a different key with the same key ID', async () => {
    mockGoogle({ idToken: signIdToken({}, otherKeys.privateKey) });
    const provider = await connect();
    await expect(provider.verifyCallback(response(), TRANSACTION)).rejects.toThrow(
      'Google OIDC verification failed',
    );
  });

  it('rejects a token response that omits the ID token', async () => {
    mockGoogle({ idToken: null });
    const provider = await connect();
    await expect(provider.verifyCallback(response(), TRANSACTION)).rejects.toThrow(
      'Google OIDC verification failed',
    );
  });

  it('reports a generic error when the token endpoint rejects the exchange', async () => {
    mockGoogle({ tokenStatus: 400 });
    const provider = await connect();
    await expect(provider.verifyCallback(response(), TRANSACTION)).rejects.toEqual(
      new Error('Google OIDC verification failed'),
    );
  });
});
