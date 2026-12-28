import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_CLEANUP_INTERVAL_MS, startSessionCleanup } from '../server/session-cleanup.js';

describe('expired session cleanup', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('purges once per interval until stopped', async () => {
    const purgeExpired = vi.fn().mockResolvedValue(undefined);
    const stop = startSessionCleanup({ purgeExpired }, 'Test');
    expect(purgeExpired).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * SESSION_CLEANUP_INTERVAL_MS);
    expect(purgeExpired).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(SESSION_CLEANUP_INTERVAL_MS);
    expect(purgeExpired).toHaveBeenCalledTimes(2);
  });

  it('retries after a failure without logging driver details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const purgeExpired = vi
      .fn()
      .mockRejectedValueOnce(new Error('Driver error containing fake credentials'))
      .mockResolvedValue(undefined);
    const stop = startSessionCleanup({ purgeExpired }, 'Test');
    await vi.advanceTimersByTimeAsync(2 * SESSION_CLEANUP_INTERVAL_MS);
    stop();
    expect(purgeExpired).toHaveBeenCalledTimes(2);
    expect(log.mock.calls).toEqual([['Test authentication could not delete expired records.']]);
  });

  it('does not overlap a purge that is still running', async () => {
    let finish = () => {};
    const purgeExpired = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const stop = startSessionCleanup({ purgeExpired }, 'Test');
    await vi.advanceTimersByTimeAsync(3 * SESSION_CLEANUP_INTERVAL_MS);
    expect(purgeExpired).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(SESSION_CLEANUP_INTERVAL_MS);
    expect(purgeExpired).toHaveBeenCalledTimes(2);
    stop();
  });
});
