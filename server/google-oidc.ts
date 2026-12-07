import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  discovery,
  enableNonRepudiationChecks,
} from 'openid-client';
import { parseGoogleCallbackUrl } from './auth.js';
import type { IdentityProvider } from './auth.js';

const GOOGLE_ISSUER = 'https://accounts.google.com';

interface GoogleOidcConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
}

export async function createGoogleIdentityProvider({
  clientId,
  clientSecret,
  callbackUrl,
}: GoogleOidcConfig): Promise<IdentityProvider> {
  const redirectUri = parseGoogleCallbackUrl(callbackUrl).href;
  if (!clientId.trim() || !clientSecret.trim()) {
    throw new Error('Invalid Google OIDC credentials configuration');
  }

  const config = await discovery(
    new URL(GOOGLE_ISSUER),
    clientId,
    { client_secret: clientSecret, id_token_signed_response_alg: 'RS256' },
    undefined,
    { execute: [enableNonRepudiationChecks], timeout: 10 },
  ).catch(() => {
    throw new Error('Google OIDC discovery failed');
  });

  return {
    async authorizationUrl({ state, nonce, verifier }) {
      return buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: 'openid email profile',
        response_type: 'code',
        state,
        nonce,
        code_challenge: await calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
      });
    },

    async verifyCallback(url, { state, nonce, verifier }) {
      try {
        const callback = new URL(url);
        const base = new URL(callback);
        base.search = '';
        if (base.href !== redirectUri) throw new Error('Unexpected callback URL');

        const tokens = await authorizationCodeGrant(config, callback, {
          expectedState: state,
          expectedNonce: nonce,
          pkceCodeVerifier: verifier,
          idTokenExpected: true,
        });
        const claims = tokens.claims();
        if (
          !claims ||
          typeof claims.sub !== 'string' ||
          !claims.sub.trim() ||
          typeof claims.email !== 'string' ||
          !claims.email.trim() ||
          claims.email_verified !== true
        ) {
          throw new Error('Unverified Google identity');
        }
        return { subject: claims.sub, email: claims.email, emailVerified: true };
      } catch {
        throw new Error('Google OIDC verification failed');
      }
    },
  };
}
