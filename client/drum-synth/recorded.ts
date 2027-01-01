// Tune, length and fall for a kick that is a recording. Playing a recording
// faster or slower would move its pitch, its length and its click together, and
// looping it would repeat its noise. A kick is almost one falling tone, so the
// recording is taken apart: a tone with its overtones, whose pitch and level
// follow smooth curves, and the rest, which is the click and the noise. The tone
// is played again with other curves and the rest is added as it was. Hats are in recorded-hat.ts.
import type { DrumShape } from '../../shared/drum-shapes.js';
import { seconds, seeded } from './dsp.js';
import { hatAgain, takeHatApart } from './recorded-hat.js';
import type { HatParts } from './recorded-hat.js';
import { colored, isPlain, strikeOf } from './shape.js';
import type { Strike } from './shape.js';

/** What is known of the recording of a drum: its tone, as it was measured */
export interface Recording {
  /** Seconds of the recording in which the tone is above its noise */
  span: number;
  /** The phase of the tone over time in radians, as the values of a `Curve` */
  phase: readonly number[];
  /** Whether the rest is a tail of noise that gets longer with the drum, and not only a click */
  noisy?: boolean;
}

/** The tone and its overtones, with a slow offset as number 0 */
const OVERTONES = 4;
const PARTS = 2 * OVERTONES + 1;
const KNOTS = 14;
/** Seconds in which the knots of a curve are close together: the start of a kick moves fastest */
const DENSE = 0.004;
/** Seconds after which the length and the fall take hold, so that the click keeps its shape */
const CLICK_LENGTH = 0.012;
const CLICK_FALL = 0.004;
/** Seconds of the recording after which only every fourth sample is needed to read the curves */
const COARSE = 0.03;

/** Cubic B-splines on a logarithmic scale of time */
class Curve {
  private readonly scale: number;
  /** The first of the four values that count at the last time asked for, and their weights */
  first = 0;
  readonly weight = new Float64Array(4);
  constructor(span: number) {
    this.scale = (KNOTS - 3) / Math.log(1 + span / DENSE);
  }

  at(time: number) {
    const place = Math.min(KNOTS - 3 - 1e-9, Math.log(1 + time / DENSE) * this.scale);
    const first = Math.floor(place);
    const f = place - first;
    this.first = first;
    this.weight[0] = (1 - f) ** 3 / 6;
    this.weight[1] = (3 * f ** 3 - 6 * f * f + 4) / 6;
    this.weight[2] = (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6;
    this.weight[3] = f ** 3 / 6;
  }

  /** The curve through these values at a time */
  read(values: ArrayLike<number>, time: number, stride = 1, offset = 0) {
    this.at(time);
    let sum = 0;
    for (let i = 0; i < 4; i++) sum += this.weight[i] * values[(this.first + i) * stride + offset];
    return sum;
  }
}

/** The last part of the tone fades out, so that it ends without a step wherever it is cut */
const fadeOut = (span: number, time: number) => {
  const left = Math.max(0, Math.min(1, (span - time) / (0.2 * span)));
  return left === 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * left);
};

/** Solves the normal equations of a least-squares fit in place (Cholesky) */
function solve(matrix: Float64Array, right: Float64Array) {
  const n = right.length;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i * n + j];
      for (let k = 0; k < j; k++) sum -= matrix[i * n + k] * matrix[j * n + k];
      matrix[i * n + j] = i === j ? Math.sqrt(Math.max(sum, 1e-12)) : sum / matrix[j * n + j];
    }
  }
  for (let i = 0; i < n; i++) {
    let sum = right[i];
    for (let k = 0; k < i; k++) sum -= matrix[i * n + k] * right[k];
    right[i] = sum / matrix[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = right[i];
    for (let k = i + 1; k < n; k++) sum -= matrix[k * n + i] * right[k];
    right[i] = sum / matrix[i * n + i];
  }
  return right;
}

/** The value of each part of the tone at a phase */
function parts(phase: number, into: Float64Array) {
  into[0] = 1;
  for (let k = 1; k <= OVERTONES; k++) {
    into[2 * k - 1] = Math.cos(k * phase);
    into[2 * k] = Math.sin(k * phase);
  }
}

/** A recording taken apart into its tone and the rest */
export interface Parts {
  track: Recording;
  sampleRate: number;
  /** The levels of the parts of the tone over time */
  levels: Float64Array;
  rest: Float32Array;
}

/**
 * Splits a recording into its tone and the rest. The fit is held back from levels that the sound
 * does not need, and more so for a snare: in its noise the overtones would grow large against each
 * other, which adds up at the recorded pitch and makes the stroke up to 7 dB louder at any other.
 */
export function takeApart(samples: Float32Array, sampleRate: number, track: Recording): Parts {
  const curve = new Curve(track.span);
  const tone = new Float64Array(PARTS);
  const size = KNOTS * PARTS;
  const matrix = new Float64Array(size * size);
  const levels = new Float64Array(size);
  const row = new Float64Array(4 * PARTS);
  const end = Math.min(samples.length, Math.round(track.span * sampleRate));
  for (let i = 0; i < end; i += i < COARSE * sampleRate ? 1 : 4) {
    const weight = i < COARSE * sampleRate ? 1 : 4;
    const time = i / sampleRate;
    parts(curve.read(track.phase, time), tone);
    const first = curve.first * PARTS;
    for (let a = 0; a < row.length; a++)
      row[a] = curve.weight[Math.floor(a / PARTS)] * tone[a % PARTS];
    for (let a = 0; a < row.length; a++) {
      levels[first + a] += weight * row[a] * samples[i];
      const line = (first + a) * size + first;
      for (let b = 0; b <= a; b++) matrix[line + b] += weight * row[a] * row[b];
    }
  }
  const hold = track.noisy ? 3 : 1e-2;
  for (let i = 0; i < size; i++) matrix[i * size + i] += hold;
  solve(matrix, levels);
  const apart = { track, sampleRate, levels, rest: Float32Array.from(samples) };
  for (let i = 0; i < end; i++) {
    const time = i / sampleRate;
    apart.rest[i] -=
      toneAt(apart, curve, tone, curve.read(track.phase, time), time) * fadeOut(track.span, time);
  }
  return apart;
}

function toneAt({ levels }: Parts, curve: Curve, tone: Float64Array, phase: number, time: number) {
  parts(phase, tone);
  curve.at(time);
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const knot = (curve.first + i) * PARTS;
    let value = 0;
    for (let part = 0; part < PARTS; part++) value += levels[knot + part] * tone[part];
    sum += curve.weight[i] * value;
  }
  return sum;
}

/** The level of the fundamental of the tone */
function loudness({ levels }: Parts, curve: Curve, time: number) {
  return Math.hypot(curve.read(levels, time, PARTS, 1), curve.read(levels, time, PARTS, 2));
}

/** A place in the recording that runs as the recording at first and then slower or faster */
const stretched = (time: number, factor: number, click: number) =>
  time / factor + (1 - 1 / factor) * click * (1 - Math.exp(-time / click));

/** Seconds of a grain of noise, and of the start of a snare that stays as it was recorded */
const GRAIN = 0.024;
const STICK = 0.012;

/**
 * Noise that lasts longer or shorter: short grains of it, each from near the place that the
 * stretched time points to. The places are scattered and every other grain is upside down at
 * random, because grains from one place would ring at the rate at which they follow each other.
 */
function stretchNoise(noise: Float32Array, sampleRate: number, length: number) {
  const random = seeded(9090);
  const half = seconds(sampleRate, GRAIN / 2);
  const samples = new Float32Array(Math.ceil(noise.length * length) + 2 * half);
  for (let centre = 0; centre < samples.length + half; centre += half) {
    const time = centre / sampleRate;
    const scatter = (random() - 0.5) * GRAIN;
    const sign = random() < 0.5 ? -1 : 1;
    // At the stick the grains are the recording itself, so that the attack stays whole.
    const whole = time < STICK + GRAIN / 2;
    const from = whole
      ? centre
      : seconds(
          sampleRate,
          Math.max(STICK + GRAIN / 2, stretched(time, length, CLICK_LENGTH) + scatter),
        );
    for (let i = -half; i < half; i++) {
      const to = centre + i;
      if (to < 0 || to >= samples.length) continue;
      // Grains of one sound add up in level, scattered ones in power.
      const alike = whole && (i < 0 || time + GRAIN / 2 < STICK + GRAIN / 2);
      const window = Math.cos((Math.PI * i) / (2 * half));
      samples[to] +=
        (noise[from + i] ?? 0) * (alike ? window * window : window) * (whole ? 1 : sign);
    }
  }
  return samples;
}

/** The kick with another pitch, length and fall */
export function strikeAgain(apart: Parts, { pitch, length, fall }: Strike) {
  const { track, sampleRate } = apart;
  const rest =
    track.noisy && length !== 1 ? stretchNoise(apart.rest, sampleRate, length) : apart.rest;
  const curve = new Curve(track.span);
  const tone = new Float64Array(PARTS);
  // The click is not shortened with the rest, so a shorter tone ends that much later.
  const late = Math.max(0, 1 - length) * CLICK_LENGTH;
  const sounding = Math.ceil((track.span * length + late) * sampleRate);
  const samples = new Float32Array(
    length < 1 && !track.noisy ? sounding : Math.max(sounding, rest.length),
  );
  // Beyond its measured end the pitch goes on as it was there.
  const last = track.span - 1e-6;
  const step = 0.001;
  const slope = (curve.read(track.phase, last) - curve.read(track.phase, last - step)) / step;
  let phase = curve.read(track.phase, 0);
  let before = phase;
  let earlier = 0;
  for (let i = 0; i < samples.length; i++) {
    const time = i / sampleRate;
    const place = stretched(time, fall, CLICK_FALL);
    const here =
      place <= last
        ? curve.read(track.phase, place)
        : curve.read(track.phase, last) + (place - last) * slope;
    // The phase moves by the pitch at this place of the fall, for as long as a sample lasts.
    if (i) phase += (((here - before) / (place - earlier)) * pitch) / sampleRate;
    before = here;
    earlier = place;
    const at = stretched(time, length, CLICK_LENGTH);
    const fade = fadeOut(track.span, at);
    if (i < rest.length) {
      samples[i] = rest[i];
      // A shorter kick takes its noise down with it.
      if (length < 1 && !track.noisy) {
        const fall =
          loudness(apart, curve, Math.min(last, at)) / loudness(apart, curve, Math.min(last, time));
        samples[i] *= fade * Math.min(1, fall);
      }
    }
    if (at < last) samples[i] += toneAt(apart, curve, tone, phase, at) * fade;
  }
  return samples;
}

/**
 * The recorded drums with controls, by kit and sound. The phases were read from the files in
 * `client/samples` once, by a fit that made the tone explain as much of each as it can.
 */
export const RECORDINGS: Readonly<Record<string, Readonly<Record<string, Recording>>>> = {
  'TR-808': {
    BD: {
      span: 1.4,
      phase: [
        -3.608, -3.056, 3.392, 5.107, 8.462, 13.241, 21.241, 33.948, 54.582, 89.325, 148.99,
        249.412, 426.095, 700.544,
      ],
    },
    SD: {
      span: 0.16,
      noisy: true,
      phase: [
        1.87, 1.95, 4.875, 7.726, 10.47, 15.311, 21.798, 31.085, 43.909, 62.175, 87.223, 123.924,
        173.105, 243.8,
      ],
    },
  },
  'TR-909': {
    BD: {
      span: 0.22,
      phase: [
        -2.002, -1.827, 2.348, 5.492, 10.405, 14.955, 20.389, 25.38, 30.994, 38.009, 48.102, 62.474,
        83.642, 112.6,
      ],
    },
    SD: {
      span: 0.16,
      noisy: true,
      phase: [
        4.599, 2.251, 7.204, 10.059, 17.704, 21.851, 29.979, 38.971, 51.46, 69.812, 94.548, 131.242,
        179.995, 250.7,
      ],
    },
  },
};

/** The recorded hi-hats, which need no measured phase */
const HATS: readonly string[] = ['CH', 'OH'];

const taken = new WeakMap<Float32Array, Parts>();
const takenHats = new WeakMap<Float32Array, HatParts>();

function strikeHat(samples: Float32Array, sampleRate: number, strike: Strike) {
  let apart = takenHats.get(samples);
  if (!apart) takenHats.set(samples, (apart = takeHatApart(samples, sampleRate)));
  return hatAgain(apart, strike);
}

/**
 * The recording of a drum with a shape. `samples` is the recording at the sample rate, always the
 * same array for the same recording, because what is read from it is kept with it.
 */
export function reshape(
  kit: string,
  voiceId: string,
  samples: Float32Array,
  sampleRate: number,
  shape: DrumShape,
): Float32Array {
  const track = RECORDINGS[kit]?.[voiceId];
  const hat = HATS.includes(voiceId);
  if (!track && !hat) throw new RangeError(`No controls for ${voiceId} in ${kit}`);
  if (isPlain(shape)) return samples;
  let struck: Float32Array;
  // The body and the tone alone need no new drum, so the recording stays as it is under them.
  if (isPlain({ ...shape, body: 0, tone: 0 })) struck = samples;
  else if (!track) struck = strikeHat(samples, sampleRate, strikeOf(shape));
  else {
    let apart = taken.get(samples);
    if (!apart) taken.set(samples, (apart = takeApart(samples, sampleRate, track)));
    struck = strikeAgain(apart, strikeOf(shape));
  }
  return colored(struck, sampleRate, shape);
}
