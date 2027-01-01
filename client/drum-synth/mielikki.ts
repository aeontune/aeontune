// Mielikki (`cr-78`): a preset rhythm box of the late 1970s. Its tuned sounds are resonators that a
// trigger pulse sets ringing, its hats, snare and maracas are transistor noise
// through filters and short envelopes, and its metal comes from a handful of
// square oscillators. The values are estimates by description, not measurements.
import { bandpass, burst, highpass, lowpass, metal, mix, struck } from './analog.js';
import { Biquad, decay, finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN } from './shape.js';

// The square oscillators behind the metallic beat, the cymbal shimmer and the tambourine jingle
const METAL = [485, 720, 941, 1193, 1522, 2113];
const COWBELL = [545, 815];

const hat = (seed: number, time: number, t60: number): Render => {
  return (sampleRate, { pitch, length } = PLAIN) =>
    finish(
      burst(sampleRate, time * length, seed, {
        t60: t60 * length,
        filters: [bandpass(sampleRate, 7600 * pitch, 1.4), highpass(sampleRate, 5200 * pitch)],
      }),
      sampleRate,
    );
};

const drum = (time: number, frequency: number, t60: number, pulse = 0.001): Render => {
  return (sampleRate) => finish(struck(sampleRate, time, frequency, t60, pulse), sampleRate);
};

/** A scraper: a stream of ticks that speeds up, each ringing a small resonant band */
function guiro(sampleRate: number) {
  const samples = new Float32Array(seconds(sampleRate, 0.3));
  const noise = whiteNoise(7808);
  const body = Biquad.bandpass(sampleRate, 2700, 5);
  const air = Biquad.highpass(sampleRate, 1500);
  const scrape = seconds(sampleRate, 0.22);
  const tick = decay(sampleRate, 0.006);
  let phase = 0;
  let level = 0;
  for (let i = 0; i < samples.length; i++) {
    const progress = Math.min(1, i / scrape);
    // The ticks come faster as the stick moves along the ridges
    phase += (48 + 90 * progress) / sampleRate;
    if (phase >= 1 && i < scrape) {
      phase -= 1;
      level = 1;
    }
    const swell = Math.sin(Math.PI * Math.min(1, progress * 0.92 + 0.08)) ** 0.7;
    samples[i] = air.process(body.process(noise() * level)) * swell;
    level *= tick;
  }
  return finish(samples, sampleRate);
}

export const mielikki: Readonly<Record<string, Render>> = {
  BD: (sampleRate, { pitch, length } = PLAIN) =>
    finish(
      mix(
        [struck(sampleRate, 0.42 * length, 66 * pitch, 0.34 * length, 0.003), 1],
        [struck(sampleRate, 0.03, 900, 0.006), 0.08],
      ),
      sampleRate,
    ),
  SD: (sampleRate, { pitch, length } = PLAIN) =>
    finish(
      mix(
        [struck(sampleRate, 0.14 * length, 215 * pitch, 0.11 * length), 0.75],
        [
          burst(sampleRate, 0.28 * length, 7801, {
            t60: 0.24 * length,
            filters: [bandpass(sampleRate, 4600, 0.8), highpass(sampleRate, 1300)],
          }),
          0.6,
        ],
      ),
      sampleRate,
    ),
  RS: (sampleRate) =>
    finish(
      mix(
        [struck(sampleRate, 0.07, 1750, 0.03, 0.0003), 1],
        [struck(sampleRate, 0.07, 470, 0.022, 0.0003), 0.35],
      ),
      sampleRate,
      0.004,
    ),
  CH: hat(7802, 0.09, 0.075),
  OH: hat(7802, 0.44, 0.5),
  CY: (sampleRate) =>
    finish(
      mix(
        [
          burst(sampleRate, 1.3, 7803, {
            t60: 1.4,
            filters: [bandpass(sampleRate, 6200, 0.9), highpass(sampleRate, 3200)],
          }),
          1,
        ],
        [
          metal(sampleRate, 0.6, METAL, 7804, {
            t60: 0.55,
            filters: (rate) => [bandpass(rate, 5200, 1.5), highpass(rate, 3000)],
          }),
          0.35,
        ],
      ),
      sampleRate,
      0.03,
    ),
  LC: drum(0.3, 200, 0.24),
  HB: drum(0.16, 520, 0.11, 0.0006),
  LB: drum(0.2, 350, 0.15, 0.0008),
  TB: (sampleRate) =>
    finish(
      mix(
        [
          burst(sampleRate, 0.3, 7805, {
            attack: 0.006,
            t60: 0.26,
            filters: [bandpass(sampleRate, 9000, 2), highpass(sampleRate, 6000)],
          }),
          1,
        ],
        [
          metal(sampleRate, 0.3, METAL, 7806, {
            t60: 0.2,
            filters: (rate) => [bandpass(rate, 8200, 3), highpass(rate, 6000)],
          }),
          0.4,
        ],
      ),
      sampleRate,
    ),
  GU: guiro,
  MA: (sampleRate) =>
    finish(
      burst(sampleRate, 0.1, 7807, {
        attack: 0.012,
        t60: 0.07,
        filters: [highpass(sampleRate, 6500), lowpass(sampleRate, 14000)],
      }),
      sampleRate,
    ),
  CB: (sampleRate) =>
    finish(
      metal(sampleRate, 0.34, COWBELL, 7809, {
        t60: 0.3,
        filters: (rate) => [bandpass(rate, 830, 2.5), highpass(rate, 400)],
      }),
      sampleRate,
    ),
  CL: drum(0.08, 2450, 0.05, 0.0002),
  MB: (sampleRate) =>
    finish(
      metal(sampleRate, 0.34, METAL, 7810, {
        t60: 0.3,
        filters: (rate) => [bandpass(rate, 5600, 1.2), highpass(rate, 3000)],
      }),
      sampleRate,
    ),
};
