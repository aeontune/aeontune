/** Offline rendering and measurements for the tests of Kullervo */
import type { CountedSynth } from '../wasm-synth.js';
import type { KullervoNote, KullervoValues } from './dsp.js';
import { renderOffline } from './offline.js';
import type { OfflineOptions } from './offline.js';
import { attackPosition, decayPosition } from './params.js';

export const RATE = 48_000;

export const note = (
  start: number,
  end: number,
  pitch = 69,
  extra: Partial<KullervoNote> = {},
) => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...extra,
});
export const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
export const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
/** A ratio of powers in decibels */
export const decibels = (ratio: number) => 10 * Math.log10(ratio);
/** A level in decibels */
export const level = (amplitude: number) => 20 * Math.log10(amplitude);

/**
 * One saw through an open filter at a steady level: no second oscillator, no drift, no
 * modulation, no effects and no velocity
 */
export const PLAIN: KullervoValues = {
  osc1Wave: 0,
  balance: 0,
  osc2Fine: 0,
  spread: 0,
  cutoff: 1,
  resonance: 0,
  envDepth: 0,
  keyFollow: 0,
  velCutoff: 0,
  velLevel: 0,
  aAttack: attackPosition(0.005),
  aSustain: 1,
  aRelease: decayPosition(0.05),
  drift: 0,
  unison: 1,
};
/** A triangle through a low-pass, which has no steep edges of its own to hide a click */
export const SMOOTH: KullervoValues = { ...PLAIN, osc1Wave: 2, cutoff: 0.667 };

export const render = (
  values: KullervoValues,
  notes: readonly KullervoNote[],
  seconds: number,
  options?: OfflineOptions,
) => renderOffline(values, notes, seconds, options);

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

/** Power by bin under a Blackman-Harris window, whose side lobes are 92 dB down */
export function spectrum(audio: ArrayLike<number>, from: number, size: number) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const t = (2 * Math.PI * i) / (size - 1);
    const window =
      0.35875 - 0.48829 * Math.cos(t) + 0.14128 * Math.cos(2 * t) - 0.01168 * Math.cos(3 * t);
    re[i] = audio[from + i] * window;
  }
  fft(re, im);
  return Float64Array.from({ length: size / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i]);
}

/** The frequency of the strongest partial between two frequencies */
export function strongest(power: Float64Array, low: number, high: number, rate = RATE) {
  const width = rate / (2 * power.length);
  let best = Math.max(1, Math.ceil(low / width));
  for (let i = best; i <= Math.min(power.length - 2, high / width); i++) {
    if (power[i] > power[best]) best = i;
  }
  const [a, b, c] = [power[best - 1], power[best], power[best + 1]].map(Math.log);
  return (best + (0.5 * (a - c)) / (a - 2 * b + c)) * width;
}

/** Power between two frequencies */
export function band(power: Float64Array, low: number, high: number, rate = RATE) {
  const width = rate / (2 * power.length);
  let sum = 0;
  for (let i = Math.ceil(low / width); i <= Math.min(power.length - 1, high / width); i++) {
    sum += power[i];
  }
  return sum;
}

/** The part of the power under `limit` that is not at a multiple of `fundamental`, in dB */
export function inharmonic(
  audio: ArrayLike<number>,
  fundamental: number,
  limit: number,
  from = 12_000,
) {
  const size = 32_768;
  const power = spectrum(audio, from, size);
  const width = RATE / size;
  let total = 0;
  let off = 0;
  for (let i = 8; i * width < limit; i++) {
    const frequency = i * width;
    const harmonic = Math.round(frequency / fundamental);
    total += power[i];
    if (harmonic < 1 || Math.abs(frequency - harmonic * fundamental) > 10 * width) off += power[i];
  }
  return decibels(off / total);
}

export const peak = (audio: Float32Array, from = 0, to = audio.length / RATE) => {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = Math.round(from * RATE); i < end; i++) max = Math.max(max, Math.abs(audio[i]));
  return max;
};
export const rms = (audio: Float32Array, from = 0, to = audio.length / RATE) => {
  let sum = 0;
  const start = Math.round(from * RATE);
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = start; i < end; i++) sum += audio[i] * audio[i];
  return Math.sqrt(sum / (end - start));
};
/** The largest move from one sample to the next, which a click would raise */
export const jump = (audio: Float32Array, from = 0, to = audio.length / RATE) => {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = Math.max(1, Math.round(from * RATE)); i < end; i++) {
    max = Math.max(max, Math.abs(audio[i] - audio[i - 1]));
  }
  return max;
};
/** How much of the signal is in its sample-to-sample movement, a measure of brightness */
export const brightness = (audio: Float32Array, from: number, to: number) => {
  let moved = 0;
  for (let i = Math.round(from * RATE) + 1; i < Math.round(to * RATE); i++) {
    moved += (audio[i] - audio[i - 1]) ** 2;
  }
  return Math.sqrt(moved / ((to - from) * RATE)) / rms(audio, from, to);
};
/** How alike the two sides are: 1 for the same signal, 0 for unrelated ones */
export const correlation = (left: Float32Array, right: Float32Array, from = 0, to = Infinity) => {
  let same = 0;
  let a = 0;
  let b = 0;
  const end = Math.min(left.length, Math.round(to * RATE));
  for (let i = Math.round(from * RATE); i < end; i++) {
    same += left[i] * right[i];
    a += left[i] * left[i];
    b += right[i] * right[i];
  }
  return same / Math.sqrt(a * b);
};
export const finite = (audio: Float32Array) => audio.every(Number.isFinite);

/** Act on the synth once, before the first block at or after the given second. */
export const at = (seconds: number, act: (synth: CountedSynth) => void) => {
  let done = false;
  return (synth: CountedSynth, time: number) => {
    if (done || time < seconds - 1e-9) return;
    done = true;
    act(synth);
  };
};
