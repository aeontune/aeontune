// GM: a kit with a sound for every key of the General MIDI percussion map, so
// that a drum part written for any General MIDI player has all of its sounds.
// It is a compatibility layer and no instrument of its own. The drums and the
// Latin percussion are the voices of the other synthesised machines, and the
// sounds that no machine has are simple new ones. The values of the new sounds
// are estimates by description, not measurements.
import { bandpass, bent, burst, highpass, metal, mix, struck } from './analog.js';
import { mielikki } from './mielikki.js';
import { Biquad, decay, finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { hex } from './hex.js';
import { sampsa } from './sampsa.js';

// Square oscillators that are not in tune with each other, for the cymbals
const CYMBAL = [1130, 1741, 2659, 3310, 4210];
const CHINA = [820, 1190, 1735, 2390, 3180];

/** A struck piece of wood or metal: resonators that ring at fixed pitches */
const bars = (time: number, ...partials: (readonly [hz: number, t60: number, gain: number])[]) => {
  return (sampleRate: number) =>
    mix(
      ...partials.map(
        ([hz, t60, gain]) => [struck(sampleRate, time, hz, t60, 0.0004), gain] as const,
      ),
    );
};

const struckBars = (
  time: number,
  ...partials: (readonly [hz: number, t60: number, gain: number])[]
): Render => {
  const render = bars(time, ...partials);
  return (sampleRate) => finish(render(sampleRate), sampleRate);
};

/** A drum with a skin: a tuned body and the slap of the hand or the stick */
const skin = (seed: number, time: number, hz: number, t60: number, ring = 0): Render => {
  return (sampleRate) =>
    finish(
      mix(
        [struck(sampleRate, time, hz, t60, 0.0012), 1],
        [struck(sampleRate, time, hz * 2.52, t60 * 0.5, 0.0004), ring],
        [
          burst(sampleRate, 0.03, seed, {
            t60: 0.025,
            filters: [bandpass(sampleRate, 3200, 0.9), highpass(sampleRate, 900)],
          }),
          0.18,
        ],
      ),
      sampleRate,
    );
};

const triangle = (time: number, scale: number): Render =>
  struckBars(time, [4480, 1.2 * scale, 1], [6120, 0.9 * scale, 0.5], [9300, 0.5 * scale, 0.15]);

/** A whistle with a pea: a tone that flutters in pitch and level, with a little breath */
const whistle = (seed: number, time: number): Render => {
  return (sampleRate) => {
    const samples = new Float32Array(seconds(sampleRate, time));
    const noise = whiteNoise(seed);
    const breath = Biquad.bandpass(sampleRate, 2400, 2);
    const rise = seconds(sampleRate, 0.008);
    const fall = seconds(sampleRate, 0.03);
    let phase = 0;
    for (let i = 0; i < samples.length; i++) {
      const flutter = Math.sin((2 * Math.PI * 28 * i) / sampleRate);
      phase += (2350 * (1 + 0.02 * flutter)) / sampleRate;
      const level = Math.min(1, i / rise, (samples.length - i) / fall);
      samples[i] =
        level *
        ((0.75 + 0.25 * flutter) * Math.sin(2 * Math.PI * phase) + 0.5 * breath.process(noise()));
    }
    return finish(samples, sampleRate);
  };
};

/**
 * A stream of ticks that each ring a small band: a scraper where the ticks
 * speed up, and a rattle where they slow down and die away.
 */
const ticks = (
  seed: number,
  time: number,
  { from, to, hz, ring, t60 }: { from: number; to: number; hz: number; ring: number; t60?: number },
): Render => {
  return (sampleRate) => {
    const samples = new Float32Array(seconds(sampleRate, time));
    const noise = whiteNoise(seed);
    const body = Biquad.bandpass(sampleRate, hz, 5);
    const air = Biquad.highpass(sampleRate, hz * 0.55);
    const active = seconds(sampleRate, time * 0.85);
    const tick = decay(sampleRate, ring);
    const fade = t60 ? decay(sampleRate, t60) : 1;
    let phase = 1;
    let level = 0;
    let whole = 1;
    for (let i = 0; i < samples.length; i++) {
      const progress = Math.min(1, i / active);
      phase += (from + (to - from) * progress) / sampleRate;
      if (phase >= 1 && i < active) {
        phase -= 1;
        level = 1;
      }
      // A scraper swells and ends with its stroke. A rattle only dies away.
      const shape = t60 ? whole : Math.sin(Math.PI * Math.min(1, progress * 0.92 + 0.08)) ** 0.7;
      samples[i] = air.process(body.process(noise() * level)) * shape;
      level *= tick;
      whole *= fade;
    }
    return finish(samples, sampleRate);
  };
};

/** A friction drum: a reedy tone that slides between two pitches */
const cuica = (time: number, from: number, to: number): Render => {
  return (sampleRate) =>
    finish(
      bent(sampleRate, time, { from, to, bend: time / 3, t60: time * 1.4, shape: 0.8 }),
      sampleRate,
      0.015,
    );
};

export const gm: Readonly<Record<string, Render>> = {
  // The drum set, from the machines that have the plainest one
  BD: hex.BD,
  SD: hex.SD,
  CP: hex.CP,
  LT: hex.LT,
  MT: hex.MT,
  HT: hex.HT,
  CY: hex.CY,
  CH: sampsa.CH,
  OH: sampsa.OH,
  // The Latin percussion of the rhythm box
  RS: mielikki.RS,
  CB: mielikki.CB,
  HB: mielikki.HB,
  LB: mielikki.LB,
  LC: mielikki.LC,
  MA: mielikki.MA,
  CL: mielikki.CL,
  TB: mielikki.TB,
  GU: mielikki.GU,

  // Ride cymbal: a long thin shimmer with the ping of the stick
  RD: (sampleRate) =>
    finish(
      mix(
        [
          metal(sampleRate, 1.4, CYMBAL, 9101, {
            t60: 1.5,
            filters: (rate) => [bandpass(rate, 7200, 1.4), highpass(rate, 5000)],
          }),
          1,
        ],
        [struck(sampleRate, 0.3, 5200, 0.12, 0.0003), 0.25],
        [
          burst(sampleRate, 0.9, 9102, {
            t60: 0.9,
            filters: [bandpass(sampleRate, 9000, 1), highpass(sampleRate, 7000)],
          }),
          0.3,
        ],
      ),
      sampleRate,
      0.05,
    ),
  // Chinese cymbal: lower and rougher than a crash
  CC: (sampleRate) =>
    finish(
      mix(
        [
          burst(sampleRate, 1.1, 9103, {
            t60: 1.1,
            filters: [bandpass(sampleRate, 3600, 0.8), highpass(sampleRate, 1800)],
          }),
          1,
        ],
        [
          metal(sampleRate, 0.9, CHINA, 9104, {
            t60: 0.9,
            filters: (rate) => [bandpass(rate, 4200, 1.2), highpass(rate, 2500)],
          }),
          0.6,
        ],
      ),
      sampleRate,
      0.05,
    ),
  // Splash cymbal: a small, short crash
  SC: (sampleRate) =>
    finish(
      mix(
        [
          burst(sampleRate, 0.55, 9105, {
            t60: 0.5,
            filters: [bandpass(sampleRate, 7500, 0.9), highpass(sampleRate, 5000)],
          }),
          1,
        ],
        [
          metal(sampleRate, 0.4, CYMBAL, 9106, {
            t60: 0.4,
            filters: (rate) => [bandpass(rate, 8200, 1.5), highpass(rate, 6000)],
          }),
          0.4,
        ],
      ),
      sampleRate,
      0.03,
    ),
  // Open and mute triangle
  MB: triangle(1.1, 1),
  TM: triangle(0.12, 0.08),
  // The high conga, muted by the hand and open
  HC: skin(9107, 0.16, 320, 0.09),
  MC: skin(9108, 0.38, 300, 0.32),
  // Timbales: metal shells that ring above the skin
  TH: skin(9109, 0.34, 520, 0.3, 0.3),
  TL: skin(9110, 0.42, 350, 0.38, 0.3),
  // Agogo bells
  AH: struckBars(0.36, [1180, 0.35, 1], [1790, 0.25, 0.5]),
  AL: struckBars(0.4, [790, 0.4, 1], [1195, 0.28, 0.5]),
  // Wood blocks
  WH: struckBars(0.09, [1100, 0.05, 1], [2650, 0.03, 0.3]),
  WO: struckBars(0.11, [760, 0.07, 1], [1900, 0.04, 0.3]),
  // Cabasa: beads that swish once
  CA: (sampleRate) =>
    finish(
      burst(sampleRate, 0.13, 9111, {
        attack: 0.012,
        t60: 0.09,
        filters: [bandpass(sampleRate, 9000, 1), highpass(sampleRate, 6000)],
      }),
      sampleRate,
    ),
  WS: whistle(9112, 0.14),
  WL: whistle(9113, 0.5),
  // Long güiro: the same scraper as the short one of the rhythm box, with a longer stroke
  GL: ticks(9114, 0.6, { from: 40, to: 120, hz: 2700, ring: 0.006 }),
  // Vibraslap: a rattle that slows down as it dies away
  VS: ticks(9115, 0.85, { from: 42, to: 22, hz: 2900, ring: 0.035, t60: 0.8 }),
  QM: cuica(0.12, 470, 560),
  QO: cuica(0.28, 380, 620),
};
