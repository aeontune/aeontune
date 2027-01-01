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
/** How many times the sample rate the oscillators are rendered at */
const OVER = 4;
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
 * The sum of free-running pulse oscillators with band-limited edges, as many samples as asked
 * for. Their pulses are not half of the period, which gives them even harmonics. The phases
 * start from the seed. One oscillator at a time, which is several times faster than all of them
 * sample by sample, and the cymbal asks for millions of steps.
 */
function pulses(
  sampleRate: number,
  frequencies: readonly number[],
  duty: number,
  seed: number,
  length: number,
) {
  const noise = whiteNoise(seed);
  const sum = new Float64Array(length);
  const offset = 2 * duty - 1;
  for (const frequency of frequencies) {
    const step = frequency / sampleRate;
    let phase = 0.5 + 0.5 * noise();
    for (let i = 0; i < length; i++) {
      const fall = phase >= duty ? phase - duty : phase - duty + 1;
      sum[i] += (phase < duty ? 1 : -1) + blep(phase, step) - blep(fall, step) - offset;
      phase = phase + step >= 1 ? phase + step - 1 : phase + step;
    }
  }
  const scale = 1 / frequencies.length;
  for (let i = 0; i < length; i++) sum[i] *= scale;
  return sum;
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
  /**
   * How hard the tone is pushed into its ceiling at its loudest. The push falls with the level,
   * so the overtones that it gives die away before the tone does.
   */
  drive?: number;
  /** How far the wave leans to one side of the ceiling, which gives it even overtones too */
  lean?: number;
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
  { to, rise, bend, drift = 0, slow = 1, t60, drive = 0, lean = 0, start = 0 }: Tone,
  { pitch, length, fall }: Strike,
) {
  const fade = decay(sampleRate, t60 * length);
  const fast = Math.exp(-1 / (bend * fall * sampleRate));
  const late = Math.exp(-1 / (slow * fall * sampleRate));
  const still = Math.tanh(lean);
  // The size of the pushed wave at its loudest, so that `gain` stays its peak
  const full = Math.max(Math.tanh(drive + lean) - still, still - Math.tanh(lean - drive));
  let phase = start;
  let level = 1;
  let high = rise;
  let low = drift;
  for (let i = 0; i < samples.length; i++) {
    const sine = Math.sin(2 * Math.PI * phase);
    samples[i] +=
      gain * (drive > 0 ? (Math.tanh(drive * level * sine + lean) - still) / full : level * sine);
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

/**
 * The noise of a tom: low noise that dies away. Its top falls by 18 dB an octave, which leaves
 * next to nothing of it above the drum, as in the recordings.
 */
function rumble(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  seed: number,
  dark: number,
  t60: number,
) {
  const noise = whiteNoise(seed);
  const bottom = Biquad.highpass(sampleRate, 80);
  const top = Biquad.lowpass(sampleRate, dark);
  const pole = 1 - Math.exp((-2 * Math.PI * dark) / sampleRate);
  const fade = decay(sampleRate, t60);
  let level = gain;
  let soft = 0;
  for (let i = 0; i < samples.length; i++) {
    soft += pole * (top.process(bottom.process(noise())) - soft);
    samples[i] += soft * level;
    level *= fade;
  }
}

const buffer = (sampleRate: number, time: number, length: number) =>
  new Float32Array(seconds(sampleRate, time * length));

/** Kick, toms and congas: one ringing circuit, the click of its trigger, and for the toms low noise */
const drum =
  (seed: number): Voice =>
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    ring(samples, sampleRate, 1, v as unknown as Tone, strike);
    click(samples, sampleRate, v.click, v.width, v.cut);
    if (v.noise) rumble(samples, sampleRate, v.noise, seed, v.dark, v.air * strike.length);
    return finish(samples, sampleRate);
  };

/**
 * The noise of the snares: it starts steeply, 24 dB an octave above `low`, and its top falls
 * gently above `high`, as the noise of the recording does.
 */
function rattle(
  samples: Float32Array,
  sampleRate: number,
  gain: number,
  seed: number,
  { low, high, t60 }: { low: number; high: number; t60: number },
) {
  const noise = whiteNoise(seed);
  const first = Biquad.highpass(sampleRate, low);
  const second = Biquad.highpass(sampleRate, low);
  const pole = 1 - Math.exp((-2 * Math.PI * Math.min(high, sampleRate * 0.45)) / sampleRate);
  const fade = decay(sampleRate, t60);
  let level = gain;
  let soft = 0;
  let softer = 0;
  for (let i = 0; i < samples.length; i++) {
    soft += pole * (second.process(first.process(noise())) - soft);
    softer += pole * (soft - softer);
    samples[i] += softer * level;
    level *= fade;
  }
}

/**
 * Two ringing circuits for the skin and noise for the snares. The upper circuit is over in a
 * third of the time of the lower one, so it colours the stroke and does not ring on.
 */
const snare: Voice =
  (v) =>
  (sampleRate, strike = PLAIN) => {
    const samples = buffer(sampleRate, v.time, strike.length);
    const skin = { bend: v.bend, start: v.start };
    ring(samples, sampleRate, 1, { ...skin, rise: v.rise, to: v.low, t60: v.t1 }, strike);
    ring(samples, sampleRate, v.upper, { ...skin, rise: v.lift, to: v.high, t60: v.t2 }, strike);
    rattle(samples, sampleRate, v.noise, 8081, {
      low: v.snappy,
      high: v.top,
      t60: v.air * strike.length,
    });
    click(samples, sampleRate, v.click, 0.0005, 6000);
    return finish(samples, sampleRate);
  };

/**
 * Rim and claves: short ringing circuits pushed into a ceiling that is not the same on both
 * sides, behind a gate that opens in a moment and closes again. The rim of the recording is at
 * its loudest after 2 ms, and a gate that is open at once gives a harder stroke than it has.
 */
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
    const opening = v.attack ? Math.exp(-1 / (v.attack * sampleRate)) : 0;
    let level = 1;
    let shut = 1;
    for (let i = 0; i < samples.length; i++) {
      // The lean moves the wave towards one side of the ceiling, as a diode does
      const bent = v.drive > 0 ? Math.tanh(v.drive * samples[i] + v.lean) - still : samples[i];
      samples[i] = bottom.process(bent) * level * (1 - shut);
      level *= gate;
      shut *= opening;
    }
    return finish(samples, sampleRate, 0.002);
  };

/**
 * Noise through a band with two levels over time, as in the circuit: a falling ramp that starts
 * again for each of the quick claps, of which the last one falls slower, and a room behind them.
 * The room is darker than the claps.
 */
const clap: Voice =
  (v) =>
  (sampleRate, { length } = PLAIN) => {
    const samples = buffer(sampleRate, v.time, length);
    const noise = whiteNoise(8082);
    const band = Biquad.bandpass(sampleRate, v.band, v.q);
    const bottom = Biquad.highpass(sampleRate, v.thin);
    const dim = Biquad.lowpass(sampleRate, Math.min(v.dim, sampleRate * 0.45));
    const last = (Math.round(v.bursts) - 1) * v.gap;
    for (let i = 0; i < samples.length; i++) {
      const t = i / sampleRate;
      const ramp =
        t < last
          ? Math.exp((-LN60 * (t % v.gap)) / v.sharp)
          : Math.exp((-LN60 * (t - last)) / (v.last * length));
      const room = v.tail * Math.exp((-LN60 * t) / (v.room * length));
      const value = bottom.process(band.process(noise()));
      samples[i] = value * ramp + dim.process(value) * room;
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
 * over time. The cymbal takes its high band twice, as the machine does: once for a long ring,
 * and once behind a higher high-pass for a stroke that is soon over, so its top dies first.
 * Rendered above the sample rate, because the bands keep the top of the pulses.
 */
const metal =
  (seed: number): Voice =>
  (v) =>
  (sampleRate, { pitch, length } = PLAIN) => {
    const rate = sampleRate * OVER;
    const samples = new Float32Array(seconds(sampleRate, v.time * length) * OVER);
    const source = pulses(
      rate,
      OSCILLATORS.map((frequency) => frequency * pitch),
      v.duty,
      seed,
      samples.length,
    );
    const limit = rate * 0.45;
    const band = (hz: number) => Math.min(limit, hz * pitch);
    const ringing = v.quick ? v.ring : 1;
    const below = v.below || 0;
    // Each band is filtered as a whole: the cymbal is close to half a million samples up here,
    // and one filter at a time takes a third of the time of all of them sample by sample.
    const high = Biquad.bandpass(rate, band(v.band), v.q).run(source.slice());
    const low = Biquad.bandpass(rate, band(v.under || 3440), v.wide || 1).run(source);
    const struck = ringing < 1 ? Biquad.highpass(rate, band(v.edge || 8000)).run(high.slice()) : 0;
    const sum = Biquad.highpass(rate, band(v.thin)).run(high);
    const slow = decay(rate, v.t60 * length);
    const shut = slow * decay(rate, v.shut * length);
    const turn = v.hold * length * rate;
    const quick = decay(rate, (v.quick || 0.1) * length);
    const brief = decay(rate, (v.brief || 0.1) * length);
    let air = 1;
    let stroke = 1;
    let body = 1;
    for (let i = 0; i < sum.length; i++) {
      const ring = ringing * sum[i] * air;
      sum[i] = ring + (struck ? (1 - ringing) * struck[i] * stroke : 0) + below * low[i] * body;
      air *= i < turn ? slow : shut;
      stroke *= quick;
      body *= brief;
    }
    if (v.roof) Biquad.lowpass(rate, band(v.roof)).run(sum);
    const rise = Math.max(1, seconds(rate, v.attack || 0));
    for (let i = 0; i < samples.length; i++) samples[i] = (i < rise ? i / rise : 1) * sum[i];
    return finish(downsample(samples, OVER), sampleRate);
  };

/**
 * Cowbell: two of the oscillators under a level that drops fast and then rings on, through a
 * narrow band around the higher of them. A little of the pulses goes past the band behind a
 * low-pass, which is what the recording has above 2 kHz.
 */
const cowbell: Voice =
  (v) =>
  (sampleRate, { pitch, length } = PLAIN) => {
    const rate = sampleRate * OVER;
    const samples = new Float32Array(seconds(sampleRate, v.time * length) * OVER);
    const source = pulses(
      rate,
      COWBELL.map((frequency) => frequency * pitch),
      v.duty,
      8084,
      samples.length,
    );
    const band = Biquad.bandpass(rate, v.band * pitch, v.q);
    const bottom = Biquad.highpass(rate, v.thin * pitch);
    const dull = Biquad.lowpass(rate, Math.min(v.dull * pitch, rate * 0.45));
    const stroke = fading(rate, v.brief * length);
    const bell = fading(rate, v.t60 * length);
    for (let i = 0; i < samples.length; i++) {
      const value = source[i] * (stroke() + v.long * bell());
      samples[i] = bottom.process(band.process(value) + v.past * dull.process(value));
    }
    return finish(downsample(samples, OVER), sampleRate);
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
