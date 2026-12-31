import { masterDelay } from '../master-delay.js';

/**
 * The time of the audio clock that the listener hears at a time of `performance.now()`. The clock
 * is ahead of the ear by the latency of the output, which is a tenth of a second or more with
 * wireless headphones, and by the delay of the master bus. `at` is the time of a key press, which
 * its handler sees a little later.
 */
export function heardTime(
  clock: {
    readonly currentTime: number;
    readonly outputLatency?: number;
    readonly baseLatency?: number;
    readonly state?: string;
  },
  now: number,
  at = now,
) {
  const latency = [clock.outputLatency, clock.baseLatency].find(
    (value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0,
  );
  // A clock that is paused stands still, so its time does not depend on when it is asked.
  const age = clock.state === 'running' ? Math.max(0, Math.min(1000, now - at)) / 1000 : 0;
  return clock.currentTime - Math.min(1, latency ?? 0) - masterDelay(clock) - age;
}
