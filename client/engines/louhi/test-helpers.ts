/** Offline rendering and measurements for the tests of Louhi */
import type { LouhiNote } from './dsp.js';
import { DRAWBARS, LOUHI_INITIAL } from './params.js';
import { LOUHI_PROGRAMS } from './programs.js';

export const RATE = 48_000;
export const PLAIN = 96 / 127;

export const note = (
  start: number,
  end: number,
  pitch = 48,
  velocity = PLAIN,
  slideFrom?: number,
): LouhiNote => ({
  start,
  end,
  pitch,
  velocity,
  ...(slideFrom !== undefined && { slideFrom }),
});

/** Every control of a program, with some of them turned */
export const sound = (program: string, turned: Record<string, number> = {}) => ({
  ...LOUHI_INITIAL,
  ...LOUHI_PROGRAMS.find(({ id }) => id === program)!.values,
  ...turned,
});

/** The drawbars as digits from 0 to 8 and nothing else, with some controls turned */
export const plain = (bars: string, turned: Record<string, number> = {}) => ({
  ...LOUHI_INITIAL,
  ...Object.fromEntries(DRAWBARS.map(({ id }, index) => [id, Number(bars[index] ?? 0) / 8])),
  percussion: 0,
  click: 0,
  ...turned,
});

export const peak = (audio: Float32Array) =>
  audio.reduce((max, value) => Math.max(max, Math.abs(value)), 0);

/** Level in decibels between two seconds */
export function level(audio: Float32Array, from: number, to: number) {
  const part = audio.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return 10 * Math.log10(part.reduce((sum, value) => sum + value * value, 0) / part.length + 1e-20);
}

/** Level of a sine at one frequency in decibels, where a full sine is 0 */
export function probe(audio: Float32Array, hz: number, from: number, to: number) {
  const start = Math.round(from * RATE);
  const length = Math.round((to - from) * RATE);
  const w = (2 * Math.PI * hz) / RATE;
  let re = 0;
  let im = 0;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1));
    re += audio[start + i] * window * Math.cos(w * i);
    im += audio[start + i] * window * Math.sin(w * i);
    sum += window;
  }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / sum + 1e-10);
}

export const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
