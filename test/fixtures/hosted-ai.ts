import { vi } from 'vitest';
import type { AccessStore } from '../../server/access.js';
import type { AiUsageStore } from '../../server/ai-usage.js';
import type { AuthConfig, SessionStore } from '../../server/auth.js';

export const FRONTEND = 'https://previews.aeontune.com';

/** Hosted sign-in. `sessions` maps the digest of a session cookie to an account. */
export function hostedAuth(
  sessions: Map<string, string>,
  aiBeta: (subject: string) => boolean,
  usage?: AiUsageStore,
) {
  const store = {
    getSession: vi.fn(async (digest: string) => {
      const subject = sessions.get(digest);
      return subject
        ? { subject, email: subject + '@example.com', emailVerified: true as const }
        : undefined;
    }),
    revokeSession: vi.fn(async () => undefined),
  };
  const getAccess = vi.fn(async (subject: string) => ({
    administrator: subject === 'admin',
    aiBeta: aiBeta(subject),
  }));
  const auth: AuthConfig = {
    frontendOrigin: FRONTEND,
    frontendPath: '/pr-1/',
    callbackUrl: 'https://api-test.example/auth/google/callback',
    provider: {} as AuthConfig['provider'],
    store: store as unknown as SessionStore,
    access: { getAccess } as unknown as AccessStore,
    usage,
  };
  return { auth, store, getAccess };
}
