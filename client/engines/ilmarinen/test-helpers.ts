/** Offline rendering and measurements for the tests of Ilmarinen */
import type { IlmarinenNote, IlmarinenValues } from './dsp.js';
import { renderOffline } from './offline.js';
import type { OfflineOptions } from './offline.js';

export const RATE = 48_000;

export const note = (
  start: number,
  end: number,
  pitch = 50,
  velocity = 0.75,
  slideFrom?: number,
): IlmarinenNote => ({
  start,
  end,
  pitch,
  velocity,
  ...(slideFrom !== undefined && { slideFrom }),
});
export const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

export const render = (
  values: IlmarinenValues,
  notes: readonly IlmarinenNote[],
  seconds: number,
  options?: OfflineOptions,
) => renderOffline(values, notes, seconds, options);

/** Power of the audio at one frequency, in decibels, over a second from `from` */
export function probe(audio: Float32Array, frequency: number, from = 0.3, seconds = 1) {
  const start = Math.round(from * RATE);
  const length = Math.round(seconds * RATE);
  const w = (2 * Math.PI * frequency) / RATE;
  let re = 0;
  let im = 0;
  for (let i = 0; i < length; i++) {
    const value = audio[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1)));
    re += value * Math.cos(w * i);
    im += value * Math.sin(w * i);
  }
  return 10 * Math.log10(re * re + im * im + 1e-20);
}

/**
 * How many cents a partial is off a frequency: the strongest of probes half a cent apart. The
 * partials of a string are not exact multiples, so the pitch is read from the fundamental alone.
 */
export function offset(audio: Float32Array, frequency: number, from = 0.3, seconds = 1) {
  let best = 0;
  let top = -Infinity;
  for (let off = -20; off <= 20; off += 0.5) {
    const power = probe(audio, frequency * 2 ** (off / 1200), from, seconds);
    if (power > top) [top, best] = [power, off];
  }
  return best;
}

/** Mean power in decibels of windows of `window` seconds, one for every millisecond */
export function envelope(audio: Float32Array, window: number) {
  const size = Math.round(window * RATE);
  const hop = RATE / 1000;
  const levels: number[] = [];
  for (let at = 0; at + size <= audio.length; at += hop) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += audio[i] * audio[i];
    levels.push(10 * Math.log10(sum / size + 1e-20));
  }
  return levels;
}

/**
 * Milliseconds from the loudest moment of a note that starts at `start` until it is `drop` dB
 * lower. The level is the mean power of a window, which must hold a period of the note.
 */
export function fall(audio: Float32Array, start: number, drop = 10, window = 0.008) {
  const levels = envelope(audio, window);
  const first = Math.max(0, Math.round(start * 1000) - 8);
  let top = first;
  for (let i = first; i < first + 40; i++) if (levels[i] > levels[top]) top = i;
  for (let i = top; i < levels.length; i++) if (levels[i] <= levels[top] - drop) return i - top;
  return Infinity;
}

/** Level in decibels between two seconds */
export function level(audio: Float32Array, from: number, to: number) {
  let sum = 0;
  const start = Math.round(from * RATE);
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = start; i < end; i++) sum += audio[i] * audio[i];
  return 10 * Math.log10(sum / (end - start) + 1e-20);
}

function fft(re: Float64Array, im: Float64Array) {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    for (let i = 0; i < size; i += length) {
      for (let k = 0; k < length / 2; k++) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = i + k;
        const b = a + length / 2;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

const FRAME = 8192;

/** Power in decibels of the octave around a frequency, between two seconds */
export function octave(audio: Float32Array, centre: number, from = 0, to = audio.length / RATE) {
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const width = RATE / FRAME;
  let power = 0;
  for (let at = Math.round(from * RATE); at + FRAME <= to * RATE; at += FRAME / 2) {
    for (let i = 0; i < FRAME; i++) {
      const t = (2 * Math.PI * i) / (FRAME - 1);
      // Blackman-Harris, whose side lobes are 92 dB down
      const window =
        0.35875 - 0.48829 * Math.cos(t) + 0.14128 * Math.cos(2 * t) - 0.01168 * Math.cos(3 * t);
      re[i] = audio[at + i] * window;
      im[i] = 0;
    }
    fft(re, im);
    const last = Math.min(FRAME / 2 - 1, Math.floor((centre * Math.SQRT2) / width));
    for (let i = Math.ceil(centre / Math.SQRT2 / width); i <= last; i++) {
      power += re[i] * re[i] + im[i] * im[i];
    }
  }
  return 10 * Math.log10(power + 1e-20);
}

export function correlation(left: Float32Array, right: Float32Array) {
  let same = 0;
  let a = 0;
  let b = 0;
  for (let i = 0; i < left.length; i++) {
    same += left[i] * right[i];
    a += left[i] * left[i];
    b += right[i] * right[i];
  }
  return same / Math.sqrt(a * b);
}

export const peak = (audio: Float32Array) =>
  audio.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
