import { measureLoudness, measurePeaks } from '../shared/loudness.js';
import type { Sound } from './audio-file.js';

/*
 * How far two renders of one song are apart, sample by sample. Use it for versions of AeonTune that
 * should give the same samples. `sound-compare.ts` is for a copy that only has to sound alike.
 */

/** Frames that one render may be late by before they count as different */
const MOST_LAG = 64;
const WINDOW = 24_000;

export interface SoundDifference {
  /** Frames that the second sound starts later */
  lag: number;
  /** The loudest sample of the difference in dBFS, and its level over the whole file */
  peak: number;
  level: number;
  /** Loudness and true peak of the second sound against the first */
  loudness: number;
  truePeak: number;
  /** Seconds where the loudest sample of the difference is */
  at: number;
}

const decibels = (value: number) => 20 * Math.log10(value);

/** The frame where the loudest stretch of a sound begins */
function loudest(channel: Float32Array) {
  let [best, place] = [-1, 0];
  for (let from = 0; from < channel.length; from += WINDOW) {
    let sum = 0;
    for (let at = from; at < Math.min(channel.length, from + WINDOW); at++) sum += channel[at] ** 2;
    if (sum > best) [best, place] = [sum, from];
  }
  return place;
}

function findLag(a: Float32Array, b: Float32Array) {
  const from = loudest(a);
  let [best, lag] = [Infinity, 0];
  // From no lag outwards, so that silence and equal sounds have none.
  for (let step = 0; step <= 2 * MOST_LAG; step++) {
    const tried = step % 2 ? (step + 1) / 2 : -step / 2;
    let sum = 0;
    for (let at = from; at < Math.min(a.length, from + WINDOW); at++)
      sum += (a[at] - (b[at + tried] ?? 0)) ** 2;
    if (sum < best) [best, lag] = [sum, tried || 0];
  }
  return lag;
}

/** Where a sound ends before the other one, the rest counts against silence. */
export function soundDifference(first: Sound, second: Sound): SoundDifference {
  if (first.rate !== second.rate) throw new Error('The two sounds have different sample rates');
  if (first.channels.length !== second.channels.length)
    throw new Error('The two sounds have different numbers of channels');
  const lag = findLag(first.channels[0], second.channels[0]);
  let [peak, place, sum, count] = [0, 0, 0, 0];
  first.channels.forEach((a, side) => {
    const b = second.channels[side];
    const end = Math.max(a.length, b.length - lag);
    for (let at = Math.min(0, -lag); at < end; at++) {
      const difference = Math.abs((a[at] ?? 0) - (b[at + lag] ?? 0));
      if (difference > peak) [peak, place] = [difference, at];
      sum += difference ** 2;
    }
    count += end - Math.min(0, -lag);
  });
  const change = (a: number, b: number) => (a === b ? 0 : b - a);
  return {
    lag,
    peak: decibels(peak),
    level: decibels(Math.sqrt(sum / Math.max(1, count))),
    loudness: change(
      measureLoudness(first.channels, first.rate).integrated,
      measureLoudness(second.channels, second.rate).integrated,
    ),
    truePeak: change(measurePeaks(first.channels).truePeak, measurePeaks(second.channels).truePeak),
    at: Math.max(0, place) / first.rate,
  };
}

/** What a difference may be at most. Raw is an instrument without the mixer. */
export const SOUND_LIMITS = {
  raw: { level: -100, loudness: 0.1 },
  mixer: { level: -60, loudness: 0.1 },
} as const;

/** A comparison, including a lag, which is always a fault */
export const withinLimits = (
  { lag, level, loudness }: SoundDifference,
  limits: { level: number; loudness: number },
) => lag === 0 && level <= limits.level && Math.abs(loudness) <= limits.loudness;
