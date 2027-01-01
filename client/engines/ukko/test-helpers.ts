/** Offline rendering and measurements for the tests of Ukko */
import { Ukko } from './dsp.js';
import type { UkkoNote } from './dsp.js';
import { INITIAL_VALUES } from './params.js';
import type { Synth as AnySynth } from '../wasm-synth.js';
import { fft } from './tables.js';

export const RATE = 48_000;

/** Both versions also say how many voices sound and are not fading out after a cut. */
type Synth = AnySynth & { readonly sounding: number };

/** Makes the synth under test. `wasm.test.ts` runs the same tests with the one in Rust. */
let create = (rate: number, bpm?: number): Synth => new Ukko(rate, bpm);
export const createUkko = (rate: number, bpm?: number) => create(rate, bpm);
export function useEngine(engine: typeof create) {
  create = engine;
}

export interface RenderOptions {
  rate?: number;
  bpm?: number;
  block?: number;
  /** Called before each block with the synth and the time of the block */
  before?: (synth: Synth, time: number) => void;
}

export const note = (start: number, end: number, pitch = 57, more: Partial<UkkoNote> = {}) => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...more,
});

/** Render notes with the initial controls and the given ones on top. */
export function render(
  values: Readonly<Record<string, number>>,
  notes: readonly UkkoNote[],
  seconds: number,
  { rate = RATE, bpm = 120, block = 128, before }: RenderOptions = {},
) {
  const synth = createUkko(rate, bpm);
  synth.set({ ...INITIAL_VALUES, ...values });
  synth.add(notes);
  const length = Math.ceil((seconds * rate) / block) * block;
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i += block) {
    before?.(synth, i / rate);
    synth.render(left.subarray(i, i + block), right.subarray(i, i + block), i / rate);
  }
  return { left, right, synth };
}

export const decibels = (ratio: number) => 20 * Math.log10(ratio);

export function peak(audio: Float32Array, from = 0, to = Infinity, rate = RATE) {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * rate));
  for (let i = Math.floor(from * rate); i < end; i++) max = Math.max(max, Math.abs(audio[i]));
  return max;
}

export function rms(audio: Float32Array, from = 0, to = Infinity, rate = RATE) {
  let sum = 0;
  const start = Math.floor(from * rate);
  const end = Math.min(audio.length, Math.round(to * rate));
  for (let i = start; i < end; i++) sum += audio[i] ** 2;
  return Math.sqrt(sum / (end - start));
}

/** The largest difference between neighbouring samples: a click shows as a large one. */
export function maxStep(audio: Float32Array, from = 0, to = Infinity, rate = RATE) {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * rate));
  for (let i = Math.floor(from * rate) + 1; i < end; i++)
    max = Math.max(max, Math.abs(audio[i] - audio[i - 1]));
  return max;
}

/** Level of one frequency in a Hann window */
export function tone(audio: Float32Array, hz: number, from: number, to: number, rate = RATE) {
  const start = Math.round(from * rate);
  const size = Math.round((to - from) * rate);
  let re = 0;
  let im = 0;
  for (let i = 0; i < size; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    const w = (2 * Math.PI * hz * i) / rate;
    re += audio[start + i] * window * Math.cos(w);
    im += audio[start + i] * window * Math.sin(w);
  }
  return (4 * Math.hypot(re, im)) / size;
}

/** The strongest frequency between two limits around a time */
export function pitchAt(
  audio: Float32Array,
  at: number,
  low: number,
  high: number,
  { rate = RATE, span = 0.2, step = (high - low) / 400 } = {},
) {
  let best = 0;
  let found = 0;
  for (let hz = low; hz <= high; hz += step) {
    const value = tone(audio, hz, at - span / 2, at + span / 2, rate);
    if (value > best) [best, found] = [value, hz];
  }
  return found;
}

/**
 * Magnitudes of `size` samples from `start` in a four-term Blackman-Harris window, whose side
 * lobes lie 92 dB under a tone. A tone spreads over four bins to each side.
 */
export function spectrum(audio: Float32Array, start: number, size: number) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const x = (2 * Math.PI * i) / size;
    const window =
      0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x);
    re[i] = audio[start + i] * window;
  }
  fft(re, im);
  return Float64Array.from({ length: size / 2 }, (_, k) => Math.hypot(re[k], im[k]));
}

/**
 * The strongest partial that is not a harmonic of `hz`, relative to the strongest harmonic, among
 * the frequencies under `limit`. Aliasing and clicks land between the harmonics.
 */
export function inharmonic(audio: Float32Array, hz: number, limit: number, rate = RATE) {
  const size = 16_384;
  const bins = spectrum(audio, audio.length - size, size);
  const width = rate / size;
  let harmonic = 0;
  let other = 0;
  for (let k = Math.ceil(20 / width); k < bins.length; k++) {
    const place = (k * width) / hz;
    const away = (Math.abs(place - Math.round(place)) * hz) / width;
    if (away <= 1) harmonic = Math.max(harmonic, bins[k]);
    else if (away > 6 && k * width < limit) other = Math.max(other, bins[k]);
  }
  return other / harmonic;
}

export const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

/** Seeded random numbers from 0 to 1 */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A few numbers that every sample of a sound has a part in: sums with seeded signs, against the
 * level. A change of any stretch of the sound changes them.
 */
export function fingerprint(...channels: readonly Float32Array[]) {
  const next = random(0x756b6b6f);
  const sums = [0, 0, 0];
  let power = 0;
  for (const channel of channels) {
    for (const x of channel) {
      const bits = next() * 8;
      for (let i = 0; i < 3; i++) sums[i] += bits & (1 << i) ? x : -x;
      power += x * x;
    }
  }
  const level = Math.sqrt(power);
  return [level, ...sums.map((sum) => sum / level)].map((x) => Number(x.toFixed(5)));
}
