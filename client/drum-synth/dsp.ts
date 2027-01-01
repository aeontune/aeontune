// Building blocks of the synthesised drum machines. Everything here is plain
// arithmetic on Float32Array so that the same code renders in the browser and
// in Node, and every random value comes from a seed.

import type { Strike } from './shape.js';

/**
 * A drum sound rendered at a sample rate, mono, peak below full scale. A drum that has controls
 * is struck with them. The others ignore the strike.
 */
export type Render = (sampleRate: number, strike?: Strike) => Float32Array;

/** Peak of every finished sound. The kit level in the voice table balances them. */
export const PEAK = 0.89;

/** Seeded uniform random numbers in [0, 1) (mulberry32) */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** White noise in [-1, 1) that is the same on every render */
export function whiteNoise(seed: number) {
  const random = seeded(seed);
  return () => random() * 2 - 1;
}

export const seconds = (sampleRate: number, time: number) => Math.round(sampleRate * time);

/** Multiplier per sample of an envelope that falls by 60 dB in the given time */
export const decay = (sampleRate: number, t60: number) => Math.exp(-6.908 / (t60 * sampleRate));

/** A second-order filter section (RBJ cookbook), transposed direct form II */
export class Biquad {
  private z1 = 0;
  private z2 = 0;
  private constructor(
    private readonly b0: number,
    private readonly b1: number,
    private readonly b2: number,
    private readonly a1: number,
    private readonly a2: number,
  ) {}

  private static design(
    sampleRate: number,
    frequency: number,
    q: number,
    numerator: (cos: number, alpha: number) => [number, number, number],
  ) {
    const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.49)) / sampleRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const [b0, b1, b2] = numerator(cos, alpha);
    const a0 = 1 + alpha;
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, (1 - alpha) / a0);
  }

  static lowpass(sampleRate: number, frequency: number, q = Math.SQRT1_2) {
    return Biquad.design(sampleRate, frequency, q, (cos) => [
      (1 - cos) / 2,
      1 - cos,
      (1 - cos) / 2,
    ]);
  }

  static highpass(sampleRate: number, frequency: number, q = Math.SQRT1_2) {
    return Biquad.design(sampleRate, frequency, q, (cos) => [
      (1 + cos) / 2,
      -(1 + cos),
      (1 + cos) / 2,
    ]);
  }

  /** Band-pass with a peak gain of one */
  static bandpass(sampleRate: number, frequency: number, q: number) {
    return Biquad.design(sampleRate, frequency, q, (_cos, alpha) => [alpha, 0, -alpha]);
  }

  /** Everything well above the frequency is louder by the gain, and half of it at the frequency */
  static highshelf(sampleRate: number, frequency: number, decibels: number) {
    const a = 10 ** (decibels / 40);
    const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.49)) / sampleRate;
    const cos = Math.cos(w);
    const slope = Math.SQRT2 * Math.sin(w) * Math.sqrt(a);
    const a0 = a + 1 - (a - 1) * cos + slope;
    return new Biquad(
      (a * (a + 1 + (a - 1) * cos + slope)) / a0,
      (-2 * a * (a - 1 + (a + 1) * cos)) / a0,
      (a * (a + 1 + (a - 1) * cos - slope)) / a0,
      (2 * (a - 1 - (a + 1) * cos)) / a0,
      (a + 1 - (a - 1) * cos - slope) / a0,
    );
  }

  process(x: number) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  /**
   * Filters a whole sound in place and gives it back. The samples are those of `process` one by
   * one, several times faster, which counts for a sound of hundreds of thousands of samples.
   */
  run(samples: Float64Array) {
    const { b0, b1, b2, a1, a2 } = this;
    let { z1, z2 } = this;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      samples[i] = y;
    }
    this.z1 = z1;
    this.z2 = z2;
    return samples;
  }
}

/**
 * The tuned circuit of the analogue machines: a resonator that rings at one
 * frequency when a trigger pulse hits it and dies away by 60 dB in `t60`.
 */
export class Resonator {
  private y1 = 0;
  private y2 = 0;
  private readonly a1: number;
  private readonly a2: number;
  constructor(sampleRate: number, frequency: number, t60: number) {
    const r = decay(sampleRate, t60);
    this.a1 = 2 * r * Math.cos((2 * Math.PI * frequency) / sampleRate);
    this.a2 = -r * r;
  }

  process(x: number) {
    const y = x + this.a1 * this.y1 + this.a2 * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** A square wave in [-1, 1] with its edges band-limited (polyBLEP). `phase` is in [0, 1). */
export function square(phase: number, step: number) {
  let value = phase < 0.5 ? 1 : -1;
  if (phase < step) {
    const t = phase / step;
    value += 2 * t - t * t - 1;
  } else if (phase > 1 - step) {
    const t = (phase - 1) / step;
    value += t * t + 2 * t + 1;
  }
  const half = phase < 0.5 ? phase + 0.5 : phase - 0.5;
  if (half < step) {
    const t = half / step;
    value -= 2 * t - t * t - 1;
  } else if (half > 1 - step) {
    const t = (half - 1) / step;
    value -= t * t + 2 * t + 1;
  }
  return value;
}

/**
 * The sum of free-running square oscillators, the metal source of the analogue
 * machines. The phases start from the seed, as the real oscillators never stop.
 */
export function squareCluster(sampleRate: number, frequencies: readonly number[], seed: number) {
  const random = seeded(seed);
  const steps = frequencies.map((frequency) => frequency / sampleRate);
  const phases = frequencies.map(() => random());
  const scale = 1 / frequencies.length;
  return () => {
    let sum = 0;
    for (let i = 0; i < steps.length; i++) {
      sum += square(phases[i], steps[i]);
      phases[i] += steps[i];
      if (phases[i] >= 1) phases[i] -= 1;
    }
    return sum * scale;
  };
}

interface Halfband {
  centre: number;
  /** The coefficients at the odd offsets. Those at the even offsets are zero. */
  odd: Float64Array;
}

/** A windowed sinc low-pass with its cutoff at a quarter of the sample rate and unity gain at 0 Hz */
function halfband(taps: number): Halfband {
  const half = (taps - 1) / 2;
  const odd: number[] = [];
  for (let k = 1; k <= half; k += 2) {
    const x = (Math.PI * k) / (half + 1);
    const blackman = 0.42 + 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
    odd.push((Math.sin((Math.PI * k) / 2) / (Math.PI * k)) * blackman);
  }
  const sum = 0.5 + 2 * odd.reduce((total, value) => total + value, 0);
  return { centre: 0.5 / sum, odd: Float64Array.from(odd, (value) => value / sum) };
}

const SHARP = halfband(47);
const GENTLE = halfband(15);

/** Halves the sample rate behind a half-band low-pass filter */
function halve(input: Float32Array, { centre, odd }: Halfband) {
  const output = new Float32Array(input.length >> 1);
  const last = input.length - 1;
  for (let i = 0; i < output.length; i++) {
    const n = 2 * i;
    let sum = centre * input[n];
    for (let k = 0; k < odd.length; k++) {
      const before = n - 2 * k - 1;
      const after = n + 2 * k + 1;
      sum += odd[k] * ((before >= 0 ? input[before] : 0) + (after <= last ? input[after] : 0));
    }
    output[i] = sum;
  }
  return output;
}

/** Brings a sound rendered at 2 or 4 times the sample rate down to it without aliasing */
export function downsample(input: Float32Array, factor: 2 | 4) {
  return factor === 4 ? halve(halve(input, GENTLE), SHARP) : halve(input, SHARP);
}

/**
 * Makes a rendered sound safe to play as a one-shot: removes what is below
 * hearing, starts and ends it in silence and brings its peak to `PEAK`.
 */
export function finish(samples: Float32Array, sampleRate: number, fade = 0.008) {
  const highpass = Biquad.highpass(sampleRate, 18);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    samples[i] = highpass.process(samples[i]);
  }
  const attack = Math.min(samples.length, seconds(sampleRate, 0.0005));
  for (let i = 0; i < attack; i++) samples[i] *= i / attack;
  const release = Math.min(samples.length, seconds(sampleRate, fade));
  for (let i = 0; i < release; i++) {
    // A raised cosine reaches silence without a corner
    samples[samples.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / release);
  }
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak > 0) {
    const gain = PEAK / peak;
    for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  }
  return samples;
}
