import type { CapturePlace } from '../midi-io/recording.js';

/** A pattern that loops while it is recorded */
export interface RecordTarget {
  readonly trackId: string;
  readonly patternId: string;
  /** Ticks of the pattern when the recording began */
  readonly length: number;
  /** The tick of the transport at which its first pass begins, after the count-in */
  readonly offset: number;
}

/**
 * A place of the transport, which counts on without an end, as a pass and a tick of the pattern.
 * The count-in is the first tick of the first pass, since a pass cannot hold what came before it.
 */
export function recordPlace(
  place: CapturePlace,
  { offset, length }: Pick<RecordTarget, 'offset' | 'length'>,
): CapturePlace {
  const secondsPerTick = place.period / (place.end - place.start);
  const elapsed = Math.max(0, place.tick - offset);
  const cycle = Math.floor(elapsed / length);
  return {
    cycle,
    tick: elapsed - cycle * length,
    start: 0,
    end: length,
    loop: true,
    boundary: place.boundary + (offset + cycle * length - place.start) * secondsPerTick,
    period: length * secondsPerTick,
  };
}

/** Whether a key belongs to the count-in. One just before the first beat is meant for that beat. */
export const inCountIn = (tick: number, { offset }: Pick<RecordTarget, 'offset'>, ppq: number) =>
  tick < offset - ppq / 4;
