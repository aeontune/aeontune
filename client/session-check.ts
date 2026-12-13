import { accountRequest } from './account.js';

type Session = { previewPath?: string } & (
  | { authenticated: false; loginAvailable: boolean }
  | { authenticated: true; loginAvailable: true; user: { email: string; subject: string } }
);

export type SessionCheck =
  | { state: 'checking' | 'slow' | 'timeout' | 'unavailable' | 'disabled' | 'inactive' }
  | { state: 'ready'; session: Session };

export const SESSION_SLOW_MS = 4_000;
export const SESSION_TIMEOUT_MS = 20_000;

export function startSessionCheck(
  previewPath: string | undefined,
  publish: (result: SessionCheck) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;

  const slow = setTimeout(() => publish({ state: 'slow' }), SESSION_SLOW_MS);
  const timeout = setTimeout(() => finish({ state: 'timeout' }), SESSION_TIMEOUT_MS);

  function cancel() {
    clearTimeout(slow);
    clearTimeout(timeout);
    controller.abort();
  }

  function finish(result: SessionCheck) {
    if (signal.aborted) return;
    cancel();
    publish(result);
  }

  async function check() {
    try {
      // Check the preview pin before sending cookies and again before using the session.
      for (const credentials of ['omit', 'include'] as const) {
        const response = await accountRequest('/api/v1/session', { signal, credentials });
        const session = (await response.json()) as Session;
        if (signal.aborted) return;
        if (!session.loginAvailable) {
          finish({ state: 'disabled' });
          return;
        }
        if (previewPath !== undefined && session.previewPath !== previewPath) {
          finish({ state: 'inactive' });
          return;
        }
        if (credentials === 'include') finish({ state: 'ready', session });
      }
    } catch {
      finish({ state: 'unavailable' });
    }
  }

  void check();
  return cancel;
}
