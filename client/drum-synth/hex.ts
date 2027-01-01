// Hex: analogue drum synthesiser voices in the manner of the hexagonal-pad kits
// of the early 1980s. One envelope bends a triangle oscillator down in pitch
// and closes a filter over noise. The values are estimates by description.
import { bandpass, bent, burst, closing, highpass, metal, mix, struck } from './analog.js';
import { decay, finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN } from './shape.js';

const noise = (sampleRate: number, time: number, seed: number, t60: number, from: number) =>
  closing(sampleRate, burst(sampleRate, time, seed, { t60 }), {
    from,
    to: from / 4,
    time: time / 3,
    resonance: 0.45,
  });

const tom = (seed: number, time: number, frequency: number): Render => {
  return (sampleRate) =>
    finish(
      mix(
        [
          bent(sampleRate, time, {
            from: frequency * 1.8,
            to: frequency,
            bend: 0.03,
            t60: time * 0.95,
            shape: 0.6,
          }),
          1,
        ],
        [noise(sampleRate, time * 0.6, seed, time * 0.4, 6000), 0.22],
      ),
      sampleRate,
      0.02,
    );
};

const hat = (time: number, t60: number): Render => {
  return (sampleRate, { pitch, length } = PLAIN) =>
    finish(
      mix(
        [
          burst(sampleRate, time * length, 5005, {
            t60: t60 * length,
            filters: [bandpass(sampleRate, 8500 * pitch, 1.1), highpass(sampleRate, 6000 * pitch)],
          }),
          1,
        ],
        [
          metal(sampleRate, time * length, [1130 * pitch, 1741 * pitch, 2659 * pitch], 5006, {
            t60: t60 * 0.8 * length,
            filters: (rate) => [bandpass(rate, 9000 * pitch, 2), highpass(rate, 6500 * pitch)],
          }),
          0.5,
        ],
      ),
      sampleRate,
    );
};

/** Three quick bursts of noise and a longer one, as hands that do not land together */
function clap(sampleRate: number) {
  const samples = new Float32Array(seconds(sampleRate, 0.32));
  const source = whiteNoise(5007);
  const body = bandpass(sampleRate, 1250, 1.3);
  const air = highpass(sampleRate, 700);
  const gap = seconds(sampleRate, 0.011);
  const quick = decay(sampleRate, 0.02);
  const tail = decay(sampleRate, 0.3);
  let level = 0;
  for (let i = 0; i < samples.length; i++) {
    if (i % gap === 0 && i <= 3 * gap) level = 1;
    samples[i] = air.process(body.process(source())) * level;
    level *= i < 3 * gap ? quick : tail;
  }
  return finish(samples, sampleRate);
}

export const hex: Readonly<Record<string, Render>> = {
  BD: (sampleRate, { pitch, length, fall } = PLAIN) =>
    finish(
      mix(
        [
          bent(sampleRate, 0.45 * length, {
            from: 230 * pitch,
            to: 52 * pitch,
            bend: 0.022 * fall,
            t60: 0.42 * length,
            shape: 0.35,
          }),
          1,
        ],
        [noise(sampleRate, 0.05, 5001, 0.03, 5000), 0.25],
      ),
      sampleRate,
      0.02,
    ),
  SD: (sampleRate, { pitch, length } = PLAIN) =>
    finish(
      mix(
        [
          bent(sampleRate, 0.26 * length, {
            from: 340 * pitch,
            to: 172 * pitch,
            bend: 0.03,
            t60: 0.22 * length,
            shape: 0.6,
          }),
          0.7,
        ],
        [noise(sampleRate, 0.34 * length, 5002, 0.3 * length, 11000), 0.8],
      ),
      sampleRate,
      0.02,
    ),
  CP: clap,
  RS: (sampleRate) =>
    finish(
      mix(
        [struck(sampleRate, 0.08, 1900, 0.035, 0.0003), 1],
        [struck(sampleRate, 0.08, 820, 0.03, 0.0003), 0.5],
        [noise(sampleRate, 0.03, 5011, 0.02, 9000), 0.3],
      ),
      sampleRate,
      0.004,
    ),
  CH: hat(0.08, 0.065),
  OH: hat(0.4, 0.42),
  LT: tom(5003, 0.5, 84),
  MT: tom(5004, 0.45, 120),
  HT: tom(5008, 0.4, 166),
  CY: (sampleRate) =>
    finish(
      mix(
        [
          burst(sampleRate, 1.3, 5009, {
            t60: 1.4,
            filters: [bandpass(sampleRate, 5200, 0.8), highpass(sampleRate, 3000)],
          }),
          1,
        ],
        [
          metal(sampleRate, 0.9, [1130, 1741, 2659, 3310], 5010, {
            t60: 0.9,
            filters: (rate) => [bandpass(rate, 6500, 1.5), highpass(rate, 4000)],
          }),
          0.45,
        ],
      ),
      sampleRate,
      0.03,
    ),
};
