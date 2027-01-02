// Kaleva, a model of the TR-909. The kick, the snare, the clap, the rim and the toms follow the structure
// of their circuits, and the numbers were fitted to the recordings in
// client/samples/909 by `npm run fit`. The hats and the cymbals of the machine
// are recordings themselves, so there is no circuit to follow: here they are
// metal of our own, a crowd of partials and noise, fitted in colour and level
// only. Nothing of a recording is played.
import { buffer, clap, click } from './circuits.js';
import type { Voice } from './circuits.js';
import { Biquad, finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN } from './shape.js';
import type { Strike } from './shape.js';
import { KALEVA_VALUES } from './kaleva-values.js';

/**
 * A level that falls to nothing and not only towards it: an exponential that ends below zero, as
 * an amplifier closes before its envelope is empty. In decibels it falls faster and faster, which
 * every drum of the recordings does.
 */
const closing = (sampleRate: number, time: number, sink: number) => {
  const fall = Math.exp(-1 / (time * sampleRate));
  const scale = 1 / (1 - sink);
  let level = 1;
  return () => {
    const now = (level - sink) * scale;
    level *= fall;
    return now > 0 ? now : 0;
  };
};

interface Sweep {
  /** Hz at which the tone ends */
  to: number;
  /** How far above that it starts, as shares of it: one part falls fast and one slowly */
  rise: number;
  bend: number;
  drift: number;
  slow: number;
  time: number;
  sink: number;
  /** From 0 for a sine to 1 for a triangle, which is what the oscillators make */
  edge: number;
  /** How much of its octave the tone has */
  even?: number;
  /** Where in its cycle it starts, from 0 to 1 */
  start: number;
}

/** An oscillator that the trigger starts anew, with a pitch that falls and a level that closes */
function sweep(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  { to, rise, bend, drift, slow, time, sink, edge, even = 0, start }: Sweep,
  { pitch, length, fall }: Strike,
) {
  const fast = Math.exp(-1 / (bend * fall * sampleRate));
  const late = Math.exp(-1 / (slow * fall * sampleRate));
  const level = closing(sampleRate, time * length, sink);
  const full = 1 / Math.asin(edge);
  let phase = start;
  let high = rise;
  let low = drift;
  for (let i = 0; i < samples.length; i++) {
    const now = level();
    if (now === 0) break;
    // The arcsine of a sine is a triangle, and of a smaller sine a triangle with round corners
    const wave = Math.asin(edge * Math.sin(2 * Math.PI * phase)) * full;
    samples[i] += gain * now * (wave + even * (wave * wave - 0.5));
    phase += (to * pitch * (1 + high + low)) / sampleRate;
    phase -= Math.floor(phase);
    high *= fast;
    low *= late;
  }
}

/** Noise that closes, with a top that falls by 6 dB an octave and a bottom that falls by 12 */
function breath(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  seed: number,
  { low, high, time, sink }: { low: number; high: number; time: number; sink: number },
) {
  const noise = whiteNoise(seed);
  const bottom = Biquad.highpass(sampleRate, low);
  const pole = 1 - Math.exp((-2 * Math.PI * Math.min(high, sampleRate * 0.45)) / sampleRate);
  const level = closing(sampleRate, time, sink);
  let soft = 0;
  for (let i = 0; i < samples.length; i++) {
    soft += pole * (bottom.process(noise()) - soft);
    samples[i] += gain * soft * level();
  }
}

/** One oscillator with a deep fall, and the click of its trigger */
const kick: Voice =
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    sweep(samples, sampleRate, 1, { ...v, time: v.decay } as unknown as Sweep, strike);
    click(samples, sampleRate, v.click, v.width, v.cut);
    return finish(samples, sampleRate);
  };

/**
 * Three oscillators that fall together, and noise. The second is a fifth and more below the first
 * and rings as long, and the third is close to an octave above and is over in a tenth of a second.
 */
const tom =
  (seed: number): Voice =>
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    const skin = { ...v, time: v.decay } as unknown as Sweep;
    sweep(samples, sampleRate, 1, skin, strike);
    sweep(samples, sampleRate, v.lower, { ...skin, to: v.low }, strike);
    sweep(samples, sampleRate, v.upper, { ...skin, to: v.high, time: v.brief }, strike);
    breath(samples, sampleRate, v.noise, seed, {
      low: 80,
      high: v.dark,
      time: v.air * strike.length,
      sink: 0.02,
    });
    return finish(samples, sampleRate);
  };

/** Two oscillators that fall together, and noise with a level of its own */
const snare: Voice =
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    const skin = { ...v, drift: 0, slow: 1 } as unknown as Sweep;
    sweep(samples, sampleRate, 1, { ...skin, to: v.low, time: v.t1 }, strike);
    sweep(
      samples,
      sampleRate,
      v.upper,
      { ...skin, start: v.begin, rise: v.lift, to: v.high, time: v.t2 },
      strike,
    );
    const noise = new Float32Array(samples.length);
    breath(noise, sampleRate, v.noise, 9091, {
      low: v.snappy,
      high: v.top,
      time: v.air * strike.length,
      sink: v.shut,
    });
    const roof = Biquad.lowpass(sampleRate, Math.min(v.roof, sampleRate * 0.45));
    for (let i = 0; i < samples.length; i++) samples[i] += roof.process(noise[i]);
    click(samples, sampleRate, v.click, 0.0005, 6000);
    return finish(samples, sampleRate);
  };

/**
 * Three ringing circuits pushed hard into a ceiling that is not the same on both sides, which
 * makes the stroke close to a square, behind a high-pass and a gate.
 */
const rim: Voice =
  (v) =>
  (sampleRate, { pitch, length } = PLAIN) => {
    const samples = buffer(sampleRate, v.time, length);
    const bottom = Biquad.highpass(sampleRate, v.thin);
    const top = Biquad.lowpass(sampleRate, Math.min(v.top, sampleRate * 0.45));
    const gate = closing(sampleRate, v.gate * length, 0.001);
    const still = Math.tanh(v.lean);
    const rings = [
      [v.low, 1, v.t1],
      [v.mid, v.middle, v.t2],
      [v.high, v.upper, v.t3],
    ].map(([hz, gain, time]) => ({
      step: (2 * Math.PI * hz * pitch) / sampleRate,
      gain,
      fade: Math.exp(-1 / (time * length * sampleRate)),
    }));
    for (const ring of rings) {
      let level = ring.gain;
      for (let i = 0; i < samples.length; i++) {
        samples[i] += level * Math.sin(2 * Math.PI * v.start + ring.step * i);
        level *= ring.fade;
      }
    }
    for (let i = 0; i < samples.length; i++)
      samples[i] =
        top.process(bottom.process(Math.tanh(v.drive * samples[i] + v.lean) - still)) * gate();
    return finish(samples, sampleRate, 0.002);
  };

/** Partials of a cymbal, and of a hat, whose crowd is mostly noise */
const CROWD = 90;
/** Hz between which they are */
const LOWEST = 350;
const HIGHEST = 13_000;

/**
 * Hats and cymbals: partials at places that the seed picks, each with its own level and its own
 * time to die, and noise. A low group is struck with them and is over sooner. `lines` are the
 * pitches of a ride that an ear can name, and they stand out of the crowd by `ping`.
 */
const plate =
  (seed: number, lines: readonly (readonly [hz: number, gain: number])[] = []): Voice =>
  (v) =>
  (sampleRate, { pitch, length } = PLAIN) => {
    const samples = new Float64Array(seconds(sampleRate, v.time * length));
    const random = whiteNoise(seed);
    const noise = whiteNoise(seed + 1);
    // The noise dies before the partials, so what rings on is metal
    const hush = Math.exp(-1 / (v.hush * length * sampleRate));
    let air = v.noise;
    for (let i = 0; i < samples.length; i++) {
      samples[i] = air * noise();
      air *= hush;
    }
    const limit = sampleRate * 0.45;
    const strike = (hz: number, gain: number, time: number) => {
      const turn = (2 * Math.PI * hz * pitch) / sampleRate;
      if (hz * pitch >= limit) return;
      // A sine that dies away, each sample from the two before it
      const fall = Math.exp(-1 / (time * length * sampleRate));
      const a = 2 * fall * Math.cos(turn);
      const b = fall * fall;
      const phase = Math.PI * random();
      let before = gain * Math.sin(phase - turn);
      let now = gain * Math.sin(phase);
      for (let i = 0; i < samples.length; i++) {
        samples[i] += now;
        const next = a * now - b * before;
        before = now;
        now = next;
      }
    };
    for (let k = 0; k < CROWD; k++) {
      // One partial for each step of the scale, somewhere in it, so that no gap is left
      const place = (k + 0.5 + 0.5 * random()) / CROWD;
      const hz = LOWEST * (HIGHEST / LOWEST) ** place;
      const loud = 0.25 * (1 + 0.7 * random());
      strike(hz, loud * (hz / 3000) ** v.tilt, v.ring * 2 ** random());
    }
    for (const [hz, gain] of lines) strike(hz, v.ping * gain, v.ring * 2);
    const body = Biquad.bandpass(sampleRate, v.under * pitch, 1.5).run(samples.slice());
    const band = (hz: number) => Math.min(limit, hz * pitch);
    Biquad.highpass(sampleRate, band(v.thin)).run(samples);
    Biquad.lowpass(sampleRate, band(v.roof), v.q).run(samples);
    const level = closing(sampleRate, v.decay * length, v.sink);
    const stroke = closing(sampleRate, v.brief * length, 0.001);
    const rise = Math.max(1, v.attack * sampleRate);
    const result = new Float32Array(samples.length);
    for (let i = 0; i < result.length; i++) {
      const hit = stroke();
      // Only the top takes a moment to open: the low group is the stick on the metal
      const top = samples[i] * (1 + v.hit * hit) * (i < rise ? i / rise : 1);
      result[i] = (top + v.below * body[i] * hit) * level();
    }
    return finish(result, sampleRate);
  };

/** The pitches in Hz that stand out of the ride, read from its recording, and how loud each is */
export const RIDE_LINES = [
  [1452, 0.3],
  [2541, 0.3],
  [4067, 0.9],
  [8154, 1],
] as const;

/** How each sound is built. `npm run fit` renders them with the numbers that it tries. */
export const KALEVA_VOICES: Readonly<Record<string, Voice>> = {
  BD: kick,
  SD: snare,
  CP: clap(9092),
  CH: plate(9093),
  OH: plate(9093),
  CY: plate(9095),
  RD: plate(9097, RIDE_LINES),
  RS: rim,
  LT: tom(9099),
  MT: tom(9100),
  HT: tom(9101),
};

export const kaleva: Readonly<Record<string, Render>> = Object.fromEntries(
  Object.entries(KALEVA_VOICES).map(([id, voice]) => [id, voice(KALEVA_VALUES[id])]),
);
