// Voices that the analogue drum machines share: a tuned circuit struck by a
// trigger pulse, a tone that falls in pitch, shaped noise and a bank of square
// oscillators for the metal sounds.
import { Biquad, decay, downsample, Resonator, seconds, squareCluster, whiteNoise } from './dsp.js';

interface Filtered {
  process(x: number): number;
}

function normalise(samples: Float32Array) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak > 0) for (let i = 0; i < samples.length; i++) samples[i] /= peak;
  return samples;
}

/** A resonator that a short trigger pulse sets ringing, at a peak of one */
export function struck(
  sampleRate: number,
  time: number,
  frequency: number,
  t60: number,
  pulse = 0.0008,
) {
  const samples = new Float32Array(seconds(sampleRate, time));
  const resonator = new Resonator(sampleRate, frequency, t60);
  const width = Math.max(1, seconds(sampleRate, pulse));
  for (let i = 0; i < samples.length; i++) samples[i] = resonator.process(i < width ? 1 : 0);
  return normalise(samples);
}

/**
 * A tone that falls from one pitch to another while it dies away.
 * `shape` runs from 0 for a sine to 1 for a triangle.
 */
export function bent(
  sampleRate: number,
  time: number,
  {
    from,
    to,
    bend,
    t60,
    shape = 0,
  }: { from: number; to: number; bend: number; t60: number; shape?: number },
) {
  const samples = new Float32Array(seconds(sampleRate, time));
  const fall = Math.exp(-1 / (bend * sampleRate));
  const fade = decay(sampleRate, t60);
  let phase = 0;
  let offset = from - to;
  let level = 1;
  for (let i = 0; i < samples.length; i++) {
    const sine = Math.sin(2 * Math.PI * phase);
    const triangle = 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5);
    samples[i] = level * (sine + shape * (triangle - sine));
    phase += (to + offset) / sampleRate;
    if (phase >= 1) phase -= 1;
    offset *= fall;
    level *= fade;
  }
  return samples;
}

/** Seeded white noise through filters and an envelope with a linear attack and an exponential decay */
export function burst(
  sampleRate: number,
  time: number,
  seed: number,
  { attack = 0, t60, filters = [] }: { attack?: number; t60: number; filters?: Filtered[] },
) {
  const samples = new Float32Array(seconds(sampleRate, time));
  const noise = whiteNoise(seed);
  const rise = seconds(sampleRate, attack);
  const fade = decay(sampleRate, t60);
  let level = 1;
  for (let i = 0; i < samples.length; i++) {
    let value = noise();
    for (const filter of filters) value = filter.process(value);
    if (i < rise) samples[i] = (value * i) / rise;
    else {
      samples[i] = value * level;
      level *= fade;
    }
  }
  return normalise(samples);
}

/**
 * Square oscillators through filters and a decay, rendered at twice the sample
 * rate because the filters keep the top of their spectrum.
 */
export function metal(
  sampleRate: number,
  time: number,
  frequencies: readonly number[],
  seed: number,
  { t60, filters }: { t60: number; filters: (sampleRate: number) => Filtered[] },
) {
  const rate = sampleRate * 2;
  const samples = new Float32Array(seconds(sampleRate, time) * 2);
  const cluster = squareCluster(rate, frequencies, seed);
  const chain = filters(rate);
  const fade = decay(rate, t60);
  let level = 1;
  for (let i = 0; i < samples.length; i++) {
    let value = cluster();
    for (const filter of chain) value = filter.process(value);
    samples[i] = value * level;
    level *= fade;
  }
  return normalise(downsample(samples, 2));
}

/** The sum of layers of different lengths, each at its own gain */
export function mix(...layers: (readonly [Float32Array, number])[]) {
  const samples = new Float32Array(Math.max(...layers.map(([layer]) => layer.length)));
  for (const [layer, gain] of layers)
    for (let i = 0; i < layer.length; i++) samples[i] += layer[i] * gain;
  return samples;
}

export const highpass = (sampleRate: number, frequency: number, q?: number) =>
  Biquad.highpass(sampleRate, frequency, q);
export const lowpass = (sampleRate: number, frequency: number, q?: number) =>
  Biquad.lowpass(sampleRate, frequency, q);
export const bandpass = (sampleRate: number, frequency: number, q: number) =>
  Biquad.bandpass(sampleRate, frequency, q);

/**
 * A low-pass filter whose cutoff falls while the sound plays, as in the drum
 * synthesisers where one envelope bends the pitch and closes the filter.
 */
export function closing(
  sampleRate: number,
  samples: Float32Array,
  {
    from,
    to,
    time,
    resonance = 0.3,
  }: { from: number; to: number; time: number; resonance?: number },
) {
  const fall = Math.exp(-16 / (time * sampleRate));
  const damping = 2 - 1.8 * resonance;
  let offset = from - to;
  let low = 0;
  let band = 0;
  let g = 0;
  let a = 0;
  for (let i = 0; i < samples.length; i++) {
    if (i % 16 === 0) {
      // Trapezoidal state-variable filter. The coefficients follow the envelope in small steps.
      g = Math.tan((Math.PI * Math.min(to + offset, sampleRate * 0.45)) / sampleRate);
      a = 1 / (1 + g * (g + damping));
      offset *= fall;
    }
    const high = (samples[i] - low - (g + damping) * band) * a;
    const nextBand = band + g * high;
    const output = low + g * nextBand;
    band = nextBand + g * high;
    low = output + g * nextBand;
    samples[i] = output;
  }
  return samples;
}
