// What the fitted models of the two big drum machines share, Tuoni and the
// model of Kaleva: a trigger pulse, a clap, and how a voice is built from the
// numbers that `npm run fit` finds.
import { Biquad, finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN } from './shape.js';

/** The numbers of one sound, by name. `npm run fit` finds them. */
export type Values = Readonly<Record<string, number>>;
export type Voice = (values: Values) => Render;

/** Natural logarithm of 1000: a level falls by 60 dB in `t60` seconds */
const LN60 = 6.908;

/** What the trigger pulse leaves in the output beside the ringing: a short pulse behind a low-pass */
export function click(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  width: number,
  cut: number,
) {
  const filter = Biquad.lowpass(sampleRate, Math.min(cut, sampleRate * 0.45));
  const end = Math.max(1, seconds(sampleRate, width));
  for (let i = 0; i < Math.min(samples.length, end + seconds(sampleRate, 0.01)); i++)
    samples[i] += gain * filter.process(i < end ? 1 : 0);
}

export const buffer = (sampleRate: number, time: number, length: number) =>
  new Float32Array(seconds(sampleRate, time * length));

/** Seconds in which the crack at the start of a clap dies, where a machine has one */
const SNAP = 0.0004;

/**
 * Noise through a band with two levels over time, as in the circuit: a falling ramp that starts
 * again for each of the quick claps, of which the last one falls slower, and a room behind them.
 * The room is darker than the claps.
 */
export const clap =
  (seed: number): Voice =>
  (v) =>
  (sampleRate, { length } = PLAIN) => {
    const samples = buffer(sampleRate, v.time, length);
    const noise = whiteNoise(seed);
    const band = Biquad.bandpass(sampleRate, v.band, v.q);
    const bottom = Biquad.highpass(sampleRate, v.thin);
    const dim = Biquad.lowpass(sampleRate, Math.min(v.dim, sampleRate * 0.45));
    const last = (Math.round(v.bursts) - 1) * v.gap;
    for (let i = 0; i < samples.length; i++) {
      const t = i / sampleRate;
      const since = t < last ? t % v.gap : t - last;
      const ramp =
        Math.exp((-LN60 * since) / (t < last ? v.sharp : v.last * length)) *
        (v.snap ? 1 + v.snap * Math.exp(-since / SNAP) : 1);
      const room = v.tail * Math.exp((-LN60 * t) / (v.room * length));
      const value = bottom.process(band.process(noise()));
      samples[i] = value * ramp + dim.process(value) * room;
    }
    return finish(samples, sampleRate);
  };
