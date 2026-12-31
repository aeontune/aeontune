/** Seconds by which the master bus of each audio clock delays the sound */
const delays = new WeakMap<object, number>();

/**
 * Seconds by which the sound of a clock is late behind its transport, before the way to the
 * speakers: the look-ahead of the limiter of its master bus. Zero for a clock that has played no
 * song yet. What shows or records the place of the song, and what plays other gear in time with
 * it, counts with this delay.
 */
export const masterDelay = (clock: object) => delays.get(clock) ?? 0;

/** Called by the master bus of a clock when it is made */
export function setMasterDelay(clock: object, seconds: number) {
  delays.set(clock, seconds);
}
