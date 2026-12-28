import type { PostgresSessionStore } from './postgres-session-store.js';

export const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** Periodically delete expired records. Expiry itself is enforced on every read. */
export function startSessionCleanup(
  store: Pick<PostgresSessionStore, 'purgeExpired'>,
  label: string,
  intervalMs = SESSION_CLEANUP_INTERVAL_MS,
): () => void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await store.purgeExpired();
    } catch {
      // Driver errors can contain connection details. The next interval retries.
      console.error(`${label} authentication could not delete expired records.`);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
