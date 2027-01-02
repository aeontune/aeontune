// Tune and length for a hi-hat that is a recording. A hat has no single tone that could be played
// again, as the kick has. It is a texture under a level that falls, so the recording is taken apart
// into those two: the texture at an even level, and the level over time. The texture is played at
// another pitch and the level follows its own time, which needs nothing new while the texture lasts.
// Where the hat is to last longer, the texture goes on as short pieces of itself.
import { seconds, seeded } from '../drum-synth/dsp.js';
import type { Strike } from '../drum-synth/shape.js';

/** Seconds on each side of a moment over which its level is read, at the start and later */
const ATTACK_SPAN = 0.001;
const SPAN = 0.012;
/** The hat is over where its level has fallen to this share, 60 dB. What follows is a noise floor. */
const SILENCE = 0.001;
/** Seconds after which the length takes hold, and which stay one piece, so that the stroke is whole */
const STROKE = 0.012;
/**
 * Seconds of a piece of texture, and how far it may lie from its place on either side. Longer
 * pieces, or pieces that fit the one before them, repeat what was just heard and ring like a loop.
 */
const GRAIN = 0.024;
const SCATTER = 0.04;
/** Seconds in which the end fades */
const END = 0.005;
/** Seconds in which a retuned texture rises, because the reading smears its first edge */
const RISE = 0.00025;
/** Samples on each side that count when the texture is read between two of its samples */
const REACH = 16;

export interface HatParts {
  sampleRate: number;
  /** The recording at a level of one throughout, up to where the hat is over */
  texture: Float32Array;
  /** The level that it had */
  level: Float32Array;
}

export function takeHatApart(samples: Float32Array, sampleRate: number): HatParts {
  const sums = new Float64Array(samples.length + 1);
  for (let i = 0; i < samples.length; i++) sums[i + 1] = sums[i] + samples[i] ** 2;
  const level = samples.map((_, i) => {
    const time = i / sampleRate;
    const reach = seconds(sampleRate, Math.min(SPAN, Math.max(ATTACK_SPAN, time / 3)));
    const from = Math.max(0, i - reach);
    const to = Math.min(samples.length, i + reach + 1);
    return Math.sqrt((sums[to] - sums[from]) / (to - from)) + 1e-6;
  });
  const loudest = level.reduce((most, value) => Math.max(most, value), 0);
  let end = samples.length;
  while (end > 1 && level[end - 1] < loudest * SILENCE) end--;
  return {
    sampleRate,
    texture: samples.slice(0, end).map((value, i) => value / level[i]),
    level: level.slice(0, end),
  };
}

/** A texture at another pitch and its level of one, without what would fold back from the top */
function retune(texture: Float32Array, sampleRate: number, pitch: number) {
  if (pitch === 1) return texture;
  const cutoff = Math.min(1, 1 / pitch);
  const reach = Math.ceil(REACH / cutoff);
  const tuned = new Float32Array(Math.floor(texture.length / pitch));
  let sum = 0;
  for (let i = 0; i < tuned.length; i++) {
    const place = i * pitch;
    const first = Math.max(0, Math.ceil(place - reach));
    const last = Math.min(texture.length - 1, Math.floor(place + reach));
    let value = 0;
    for (let j = first; j <= last; j++) {
      const x = j - place;
      const angle = Math.PI * x * cutoff;
      const sinc = Math.abs(angle) < 1e-9 ? 1 : Math.sin(angle) / angle;
      value += texture[j] * cutoff * sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / reach));
    }
    tuned[i] = value;
    sum += value * value;
  }
  const gain = Math.sqrt(tuned.length / Math.max(1e-9, sum));
  const rise = seconds(sampleRate, RISE);
  return tuned.map((value, i) => value * gain * Math.min(1, i / rise));
}

/** The place in the recording that a time of the new hat stands for */
const placeOf = (time: number, length: number) =>
  time / length + (1 - 1 / length) * STROKE * (1 - Math.exp(-time / STROKE));

/**
 * As much texture as is asked for. The stroke stays one piece. Behind it short pieces overlap, each
 * from a scattered place around the one that it stands for and every other one upside down at
 * random, so that no piece follows itself and the color still moves as it does in the recording.
 */
function prolong(texture: Float32Array, sampleRate: number, size: number) {
  const random = seeded(4246);
  const half = seconds(sampleRate, GRAIN / 2);
  const stroke = seconds(sampleRate, STROKE);
  const first = stroke + half;
  const last = Math.max(first, texture.length - half);
  const samples = new Float32Array(size);
  for (let centre = 0; centre < size + half; centre += half) {
    const whole = centre < first;
    let from = centre;
    let sign = 1;
    if (!whole) {
      const place = (centre / size) * texture.length;
      const scatter = seconds(sampleRate, SCATTER);
      const low = Math.min(last, Math.max(first, place - scatter));
      const high = Math.max(low, Math.min(last, place + scatter));
      from = Math.round(low + random() * (high - low));
      sign = random() < 0.5 ? -1 : 1;
    }
    for (let i = -half; i < half; i++) {
      const to = centre + i;
      if (to < 0 || to >= size) continue;
      const window = Math.cos((Math.PI * i) / (2 * half));
      // Pieces of one place add up in level, scattered ones in power.
      const alike = whole && (i < 0 || centre + half < first);
      samples[to] += sign * (texture[from + i] ?? 0) * (alike ? window * window : window);
    }
  }
  return samples;
}

/** The hat with another pitch and length */
export function hatAgain({ sampleRate, texture, level }: HatParts, { pitch, length }: Strike) {
  // The stroke is not shortened with the rest, so a shorter hat ends that much later.
  const late = Math.max(0, 1 - length) * STROKE * sampleRate;
  const size = Math.ceil(level.length * length + late);
  const tuned = retune(texture, sampleRate, pitch);
  const samples = tuned.length < size ? prolong(tuned, sampleRate, size) : tuned.slice(0, size);
  const fade = Math.min(size, seconds(sampleRate, END));
  for (let i = 0; i < size; i++) {
    const place = Math.min(level.length - 1, placeOf(i / sampleRate, length) * sampleRate);
    const below = Math.floor(place);
    const above = Math.min(level.length - 1, below + 1);
    samples[i] *= level[below] + (place - below) * (level[above] - level[below]);
    const left = (size - 1 - i) / fade;
    if (left < 1) samples[i] *= 0.5 - 0.5 * Math.cos(Math.PI * left);
  }
  return samples;
}
