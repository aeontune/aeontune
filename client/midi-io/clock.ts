import { masterDelay } from '../master-delay.js';

/**
 * Web MIDI stamps a message with a time of `performance.now()`, and playback counts in seconds of
 * the audio clock. This maps one to the other, so that external gear plays in time with the sound
 * of the browser and no UI timer decides when a note starts.
 */

/** The part of an AudioContext that the mapping reads */
export interface AudioClock {
  readonly currentTime: number;
  getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
  readonly outputLatency?: number;
  readonly baseLatency?: number;
}

/** An audio clock that tells when it pauses and resumes, as an AudioContext does */
export type PausableClock = AudioClock & {
  readonly state?: string;
  addEventListener?: (type: 'statechange', listener: () => void) => void;
  removeEventListener?: (type: 'statechange', listener: () => void) => void;
};

/** A pair of the browser that is older than this is not trusted, in milliseconds */
const STALE = 500;
/** A change of the offset beyond this is a new start of the clock and not noise, in milliseconds */
const JUMP = 5;
/** The part of a new measurement that moves the offset. The rest of it is taken as noise. */
const FOLLOW = 0.1;

/** The performance time of context time 0 as it was last used, for each clock */
const offsets = new WeakMap<object, number>();

/**
 * The performance time in milliseconds at which the listener hears context time 0.
 *
 * The browser reports which context time the output device plays at which performance time, with
 * the latency of the device already in it. Where it reports nothing, or something from before the
 * clock last ran, the current time of the context and its latency give the same answer with the
 * jitter of one audio block.
 */
function measure(clock: AudioClock, now: number) {
  let stamp: ReturnType<NonNullable<AudioClock['getOutputTimestamp']>> | undefined;
  try {
    stamp = clock.getOutputTimestamp?.();
  } catch {
    stamp = undefined;
  }
  const { contextTime, performanceTime } = stamp ?? {};
  if (
    typeof contextTime === 'number' &&
    typeof performanceTime === 'number' &&
    Number.isFinite(contextTime) &&
    Number.isFinite(performanceTime) &&
    performanceTime > 0 &&
    contextTime >= 0 &&
    Math.abs(now - performanceTime) <= STALE
  ) {
    return performanceTime - contextTime * 1000;
  }
  const latency = [clock.outputLatency, clock.baseLatency].find(
    (value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0,
  );
  return now + ((latency ?? 0) - clock.currentTime) * 1000;
}

/**
 * The time of `performance.now()` in milliseconds at which the listener hears the audio of a
 * context time in seconds. `now` is the current `performance.now()`.
 *
 * Each measurement of the two clocks is off by up to a millisecond, which would move the notes of
 * a steady rhythm against each other. So a clock keeps its offset and follows new measurements
 * slowly. A larger change is a pause or another output device, and is taken at once.
 */
export function performanceTimeOf(clock: AudioClock, now: number): (seconds: number) => number {
  const measured = measure(clock, now);
  const known = offsets.get(clock);
  const offset =
    known === undefined || Math.abs(measured - known) > JUMP
      ? measured
      : known + (measured - known) * FOLLOW;
  offsets.set(clock, offset);
  // The song is heard later than its clock by the delay of the master bus.
  const heard = offset + masterDelay(clock) * 1000;
  return (seconds) => heard + seconds * 1000;
}

/**
 * The other way around: the context time in seconds whose audio the listener hears at a time of
 * `performance.now()`. It tells where the song is when a message of another device arrives.
 */
export function audioTimeOf(clock: AudioClock, now: number): (milliseconds: number) => number {
  const offset = performanceTimeOf(clock, now)(0);
  return (milliseconds) => (milliseconds - offset) / 1000;
}
