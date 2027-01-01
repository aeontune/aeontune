// Sampsa (`tr-606`): thin and tight. Short tuned drums, and hats and a cymbal that six
// detuned square oscillators make through band-pass filters. The values are
// estimates by description, not measurements.
import { bandpass, bent, burst, highpass, lowpass, metal, mix, struck } from './analog.js';
import { finish } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN } from './shape.js';

// Six oscillators that are not in tune with each other, so their sum has no pitch
const OSCILLATORS = [245, 306, 365, 415, 437, 619];

const hat = (time: number, t60: number): Render => {
  return (sampleRate, { pitch, length } = PLAIN) => {
    const oscillators = OSCILLATORS.map((frequency) => frequency * pitch);
    const edge = 6500 * pitch;
    return finish(
      metal(sampleRate, time * length, oscillators, 6061, {
        t60: t60 * length,
        filters: (rate) => [
          bandpass(rate, 7100 * pitch, 2.2),
          highpass(rate, edge),
          highpass(rate, edge),
        ],
      }),
      sampleRate,
    );
  };
};

const tom = (seed: number, time: number, frequency: number, t60: number): Render => {
  return (sampleRate) =>
    finish(
      mix(
        [bent(sampleRate, time, { from: frequency * 1.15, to: frequency, bend: 0.02, t60 }), 1],
        [
          burst(sampleRate, 0.09, seed, {
            t60: 0.08,
            filters: [lowpass(sampleRate, 2500), highpass(sampleRate, 400)],
          }),
          0.1,
        ],
      ),
      sampleRate,
    );
};

export const sampsa: Readonly<Record<string, Render>> = {
  BD: (sampleRate, { pitch, length, fall } = PLAIN) =>
    finish(
      mix(
        [
          bent(sampleRate, 0.36 * length, {
            from: 130 * pitch,
            to: 58 * pitch,
            bend: 0.012 * fall,
            t60: 0.3 * length,
          }),
          1,
        ],
        [struck(sampleRate, 0.02, 1200, 0.005, 0.0003), 0.18],
      ),
      sampleRate,
    ),
  SD: (sampleRate, { pitch, length } = PLAIN) =>
    finish(
      mix(
        [struck(sampleRate, 0.12 * length, 185 * pitch, 0.09 * length), 0.65],
        [struck(sampleRate, 0.08 * length, 330 * pitch, 0.05 * length), 0.3],
        [
          burst(sampleRate, 0.2 * length, 6062, {
            t60: 0.17 * length,
            filters: [highpass(sampleRate, 3200), lowpass(sampleRate, 11000)],
          }),
          0.7,
        ],
      ),
      sampleRate,
    ),
  LT: tom(6063, 0.34, 125, 0.3),
  HT: tom(6064, 0.27, 190, 0.23),
  CH: hat(0.08, 0.065),
  OH: hat(0.42, 0.48),
  CY: (sampleRate) =>
    finish(
      mix(
        [
          metal(sampleRate, 1.25, OSCILLATORS, 6065, {
            t60: 1.35,
            filters: (rate) => [bandpass(rate, 7100, 1.8), highpass(rate, 5500)],
          }),
          1,
        ],
        [
          metal(sampleRate, 0.5, OSCILLATORS, 6065, {
            t60: 0.45,
            filters: (rate) => [bandpass(rate, 3400, 2), highpass(rate, 2500)],
          }),
          0.7,
        ],
      ),
      sampleRate,
      0.03,
    ),
};
