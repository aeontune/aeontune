/** Offline rendering and measurements for the tests of Turso */
import type { TursoNote } from './dsp.js';
import { TURSO_PARAMS } from './params.js';
import { TURSO_PROGRAMS } from './programs.js';

export const RATE = 48_000;

export const note = (
  start: number,
  end: number,
  pitch = 33,
  velocity = 96 / 127,
  slideFrom?: number,
): TursoNote => ({
  start,
  end,
  pitch,
  velocity,
  ...(slideFrom !== undefined && { slideFrom }),
});

/** Every control of a program, with some of them turned */
export const sound = (program: string, turned: Record<string, number> = {}) => ({
  ...Object.fromEntries(TURSO_PARAMS.map(({ id, initial }) => [id, initial])),
  ...TURSO_PROGRAMS.find(({ id }) => id === program)!.values,
  ...turned,
});

export const peak = (audio: Float32Array) =>
  audio.reduce((max, value) => Math.max(max, Math.abs(value)), 0);

/** Level in decibels between two seconds */
export function level(audio: Float32Array, from: number, to: number) {
  const part = audio.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return 10 * Math.log10(part.reduce((sum, value) => sum + value * value, 0) / part.length + 1e-20);
}

/** Level in decibels between two seconds of what is above a frequency, through two high-passes */
export function above(audio: Float32Array, hz: number, from: number, to: number) {
  const share = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  let low1 = 0;
  let low2 = 0;
  const high = audio.map((value) => {
    low1 += share * (value - low1);
    const once = value - low1;
    low2 += share * (once - low2);
    return once - low2;
  });
  return level(high, from, to);
}

/** How bright a sound is: what is above 300 Hz against the whole, in decibels */
export const brightness = (audio: Float32Array, from: number, to: number) =>
  above(audio, 300, from, to) - level(audio, from, to);

/** Power of the audio at one frequency, in decibels */
export function probe(audio: Float32Array, hz: number, from: number, to: number) {
  const start = Math.round(from * RATE);
  const length = Math.round((to - from) * RATE);
  const w = (2 * Math.PI * hz) / RATE;
  let re = 0;
  let im = 0;
  for (let i = 0; i < length; i++) {
    const value = audio[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1)));
    re += value * Math.cos(w * i);
    im += value * Math.sin(w * i);
  }
  return 10 * Math.log10(re * re + im * im + 1e-20);
}

export const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
