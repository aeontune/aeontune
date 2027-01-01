// Tuoni as a model. The kit Tuoni plays recordings of a TR-808, and this makes the same
// sounds in code: every sound follows the structure of its circuit, and the
// numbers were fitted to the recordings of the owner's machine in
// client/samples/808 by `npm run fit`. Nothing of a recording is played. The
// tuned drums are a ringing circuit whose pitch falls as it starts, the snare
// adds noise, and the hats, the cymbal and the cowbell are pulse oscillators
// through band-pass filters, as in the machine.
import { Biquad, decay, downsample, finish, seconds, whiteNoise } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN } from './shape.js';
import type { Strike } from './shape.js';
import { TUONI_VALUES } from './tuoni-model-values.js';

/** The numbers of one sound, by name. `npm run fit` finds them. */
export type Values = Readonly<Record<string, number>>;
type Voice = (values: Values) => Render;

/** Natural logarithm of 1000: a level falls by 60 dB in `t60` seconds */
const LN60 = 6.908;

/**
 * The six oscillators of the machine that was recorded, in Hz. They run all the time, and the
 * hats, the cymbal and the cowbell are made of them. Read from the harmonics of the cymbal.
 */
export const OSCILLATORS = [210.16, 345.42, 486.16, 558.4, 823.74, 851.86] as const;
/** The two of them that the cowbell uses */
const COWBELL = [558.4, 823.74] as const;

const blep = (phase: number, step: number) => {
  if (phase < step) {
    const t = phase / step;
    return 2 * t - t * t - 1;
  }
  if (phase > 1 - step) {
    const t = (phase - 1) / step;
    return t * t + 2 * t + 1;
  }
  return 0;
};

/**
 * The sum of free-running pulse oscillators with band-limited edges. Their pulses are not
 * half of the period, which gives them even harmonics. The phases start from the seed.
 */
function pulses(sampleRate: number, frequencies: readonly number[], duty: number, seed: number) {
  const noise = whiteNoise(seed);
  const steps = frequencies.map((frequency) => frequency / sampleRate);
  const phases = frequencies.map(() => 0.5 + 0.5 * noise());
  const scale = 1 / frequencies.length;
  const offset = 2 * duty - 1;
  return () => {
    let sum = 0;
    for (let i = 0; i < steps.length; i++) {
      const phase = phases[i];
      const fall = phase >= duty ? phase - duty : phase - duty + 1;
      sum += (phase < duty ? 1 : -1) + blep(phase, steps[i]) - blep(fall, steps[i]) - offset;
      phases[i] = phase + steps[i] >= 1 ? phase + steps[i] - 1 : phase + steps[i];
    }
    return sum * scale;
  };
}

interface Tone {
  /** Hz at which the tone ends */
  to: number;
  /** How far above that it starts, as shares of it: one part falls fast and one slowly */
  rise: number;
  bend: number;
  drift?: number;
  slow?: number;
  t60: number;
  /** How hard the tone is pushed into its ceiling, which gives it overtones while it is loud */
  drive?: number;
  /**
   * Where in its cycle the tone starts, from 0 to 1. A quarter is the top of the wave, which is
   * how a band-pass answers a pulse, and it leaves less below the tone than a start from zero.
   */
  start?: number;
}

/** A ringing circuit after its trigger: a dying sine whose pitch comes down as it starts */
function ring(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  { to, rise, bend, drift = 0, slow = 1, t60, drive = 0, start = 0 }: Tone,
  { pitch, length, fall }: Strike,
) {
  const fade = decay(sampleRate, t60 * length);
  const fast = Math.exp(-1 / (bend * fall * sampleRate));
  const late = Math.exp(-1 / (slow * fall * sampleRate));
  const ceiling = drive > 0 ? 1 / Math.tanh(drive) : 1;
  let phase = start;
  let level = gain;
  let high = rise;
  let low = drift;
  for (let i = 0; i < samples.length; i++) {
    const sine = Math.sin(2 * Math.PI * phase);
    samples[i] += level * (drive > 0 ? Math.tanh(drive * sine) * ceiling : sine);
    phase += (to * pitch * (1 + high + low)) / sampleRate;
    if (phase >= 1) phase -= 1;
    high *= fast;
    low *= late;
    level *= fade;
  }
}

/** What the trigger pulse leaves in the output beside the ringing: a short pulse behind a low-pass */
function click(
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

/** Noise between two filters that dies away, added to the samples */
function hiss(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  seed: number,
  { low, high, t60, attack = 0 }: { low: number; high: number; t60: number; attack?: number },
) {
  const noise = whiteNoise(seed);
  const bottom = Biquad.highpass(sampleRate, low);
  const top = Biquad.lowpass(sampleRate, Math.min(high, sampleRate * 0.45));
  const fade = decay(sampleRate, t60);
  const rise = seconds(sampleRate, attack);
  let level = gain;
  for (let i = 0; i < samples.length; i++) {
    const value = top.process(bottom.process(noise()));
    if (i < rise) samples[i] += (gain * value * i) / rise;
    else {
      samples[i] += value * level;
      level *= fade;
    }
  }
}

const buffer = (sampleRate: number, time: number, length: number) =>
  new Float32Array(seconds(sampleRate, time * length));

/** Kick, toms and congas: one ringing circuit, the click of its trigger, and for the toms a little low noise */
const drum =
  (seed: number): Voice =>
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    ring(samples, sampleRate, 1, v as unknown as Tone, strike);
    click(samples, sampleRate, v.click, v.width, v.cut);
    if (v.noise)
      hiss(samples, sampleRate, v.noise, seed, {
        low: 80,
        high: v.dark,
        t60: v.air * strike.length,
      });
    return finish(samples, sampleRate);
  };

/** Two ringing circuits for the skin and noise behind a high-pass for the snares */
const snare: Voice =
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    const skin = { rise: v.rise, bend: v.bend, start: v.start };
    ring(samples, sampleRate, 1, { ...skin, to: v.low, t60: v.t1 }, strike);
    ring(samples, sampleRate, v.upper, { ...skin, to: v.high, t60: v.t2 }, strike);
    hiss(samples, sampleRate, v.noise, 8081, {
      low: v.snappy,
      high: v.top,
      t60: v.air * strike.length,
    });
    click(samples, sampleRate, v.click, 0.0005, 6000);
    return finish(samples, sampleRate);
  };

/** Rim and claves: short ringing circuits pushed into a ceiling that is not the same on both sides */
const stick: Voice =
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    const wood = { rise: 0, bend: 1, start: v.start };
    ring(samples, sampleRate, 1, { ...wood, to: v.high, t60: v.t1 }, strike);
    if (v.lower) ring(samples, sampleRate, v.lower, { ...wood, to: v.low, t60: v.t2 }, strike);
    click(samples, sampleRate, v.click, 0.0003, 9000);
    const bottom = Biquad.highpass(sampleRate, v.thin);
    const gate = decay(sampleRate, v.gate * strike.length);
    const still = Math.tanh(v.lean);
    let level = 1;
    for (let i = 0; i < samples.length; i++) {
      // The lean moves the wave towards one side of the ceiling, as a diode does
      const bent = v.drive > 0 ? Math.tanh(v.drive * samples[i] + v.lean) - still : samples[i];
      samples[i] = bottom.process(bent) * level;
      level *= gate;
    }
    return finish(samples, sampleRate, 0.002);
  };

/**
 * Noise through a band with two levels over time, as in the circuit: a falling ramp that starts
 * again for each of the quick claps, of which the last one falls slower, and a room behind them.
 */
const clap: Voice =
  (v) =>
  (sampleRate, { length } = PLAIN) => {
    const samples = buffer(sampleRate, v.time, length);
    const noise = whiteNoise(8082);
    const band = Biquad.bandpass(sampleRate, v.band, v.q);
    const bottom = Biquad.highpass(sampleRate, v.thin);
    const last = (Math.round(v.bursts) - 1) * v.gap;
    for (let i = 0; i < samples.length; i++) {
      const t = i / sampleRate;
      const ramp =
        t < last
          ? Math.exp((-LN60 * (t % v.gap)) / v.sharp)
          : Math.exp((-LN60 * (t - last)) / (v.last * length));
      const room = v.tail * Math.exp((-LN60 * t) / (v.room * length));
      samples[i] = bottom.process(band.process(noise())) * (ramp + room);
    }
    return finish(samples, sampleRate);
  };

/** Maracas: high noise that swells for a moment and stops */
const shaker: Voice =
  (v) =>
  (sampleRate, { length } = PLAIN) => {
    const samples = buffer(sampleRate, v.time, length);
    hiss(samples, sampleRate, 1, 8083, {
      low: v.thin,
      high: v.top,
      t60: v.t60 * length,
      attack: v.attack,
    });
    return finish(samples, sampleRate, 0.003);
  };

/** A level that dies away, and from `hold` seconds on faster, as when a gate closes */
const fading = (sampleRate: number, t60: number, hold = Infinity, shut = t60) => {
  const slow = decay(sampleRate, t60);
  const fast = decay(sampleRate, shut);
  const turn = hold * sampleRate;
  let level = 1;
  let i = 0;
  return () => {
    const now = level;
    level *= i++ < turn ? slow : slow * fast;
    return now;
  };
};

/**
 * Hats and cymbal: the six oscillators through a high and a low band, each with its own level
 * over time. Rendered at twice the sample rate, because the bands keep the top of the pulses.
 */
const metal =
  (seed: number): Voice =>
  (v) =>
  (sampleRate, { pitch, length } = PLAIN) => {
    const rate = sampleRate * 2;
    const samples = new Float32Array(seconds(sampleRate, v.time * length) * 2);
    const source = pulses(
      rate,
      OSCILLATORS.map((frequency) => frequency * pitch),
      v.duty,
      seed,
    );
    const limit = rate * 0.45;
    const upper = Biquad.bandpass(rate, Math.min(limit, v.band * pitch), v.q);
    const thin = Biquad.highpass(rate, Math.min(limit, v.thin * pitch));
    const lower = Biquad.bandpass(rate, Math.min(limit, (v.under || 3440) * pitch), v.wide || 1);
    const air = fading(rate, v.t60 * length, v.hold * length, v.shut * length);
    // The cymbal has two levels on its high band: a stroke that is soon over and a long ring
    const stroke = fading(rate, (v.quick || 0.1) * length);
    const ringing = v.quick ? v.ring : 1;
    const body = fading(rate, (v.brief || 0.1) * length);
    const rise = Math.max(1, seconds(rate, v.attack || 0));
    const below = v.below || 0;
    for (let i = 0; i < samples.length; i++) {
      const value = source();
      const swell = i < rise ? i / rise : 1;
      samples[i] =
        swell *
        (thin.process(upper.process(value)) * air() * (ringing + (1 - ringing) * stroke()) +
          below * lower.process(value) * body());
    }
    return finish(downsample(samples, 2), sampleRate);
  };

/**
 * Cowbell: two of the oscillators under a level that drops fast and then rings on, through a
 * narrow band around the higher of them. A little of the pulses goes past the band, which is
 * what the recording has above 2 kHz.
 */
const cowbell: Voice =
  (v) =>
  (sampleRate, { pitch, length } = PLAIN) => {
    const rate = sampleRate * 2;
    const samples = new Float32Array(seconds(sampleRate, v.time * length) * 2);
    const source = pulses(
      rate,
      COWBELL.map((frequency) => frequency * pitch),
      v.duty,
      8084,
    );
    const band = Biquad.bandpass(rate, v.band * pitch, v.q);
    const bottom = Biquad.highpass(rate, v.thin * pitch);
    const stroke = fading(rate, v.brief * length);
    const bell = fading(rate, v.t60 * length);
    for (let i = 0; i < samples.length; i++) {
      const value = source() * (stroke() + v.long * bell());
      samples[i] = bottom.process(band.process(value) + v.past * value);
    }
    return finish(downsample(samples, 2), sampleRate);
  };

/** How each sound is built. `npm run fit` renders them with the numbers that it tries. */
export const TUONI_VOICES: Readonly<Record<string, Voice>> = {
  BD: drum(8085),
  SD: snare,
  CP: clap,
  CH: metal(8086),
  OH: metal(8087),
  CY: metal(8088),
  RS: stick,
  LT: drum(8089),
  MT: drum(8090),
  HT: drum(8091),
  CB: cowbell,
  HC: drum(8092),
  MC: drum(8093),
  LC: drum(8094),
  MA: shaker,
  CL: stick,
};

export const tuoniModel: Readonly<Record<string, Render>> = Object.fromEntries(
  Object.entries(TUONI_VOICES).map(([id, voice]) => [id, voice(TUONI_VALUES[id])]),
);
