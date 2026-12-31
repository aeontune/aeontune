/**
 * Signal model of Ukko, a wavetable synth. It renders sample by sample from a queue of notes on
 * the clock of the caller and uses nothing of the browser, so it runs in the audio worklet and in
 * tests alike.
 *
 * Two wavetable oscillators, a sine sub and noise go through a drive stage and a multimode filter
 * in each voice. The voices share a distortion, a small reverb and the output stage. Modulation is
 * computed once per chunk of at most 16 samples, and everything that could be heard as a step is
 * interpolated from sample to sample.
 */
import { motionAt, MOTIONS } from './motion.js';
import type { MotionPlace } from './motion.js';
import {
  attackSeconds,
  decaySeconds,
  detuneCents,
  DISTORTION_DB,
  ENV_CUTOFF_OCTAVES,
  EVEN_VELOCITY,
  FILTER_DRIVE_DB,
  FILTER_STEADY,
  filterQ,
  glideSeconds,
  levelGain,
  LFO_CUTOFF_OCTAVES,
  lfoHz,
  lfoPitch,
  MODE_POLY,
  P,
  RAMP_BEATS,
  RAMP_CUTOFF_OCTAVES,
  RAMP_RATE_OCTAVES,
  spaceSeconds,
  SYNC_BEATS,
  UKKO_PARAMS,
  VELOCITY_CUTOFF_OCTAVES,
} from './params.js';
import { levelFor, SINE, SINE_SIZE, SIZES, TABLE_SCALE, wavetables } from './tables.js';
import type { Wavetable } from './tables.js';

export interface UkkoNote {
  /** Seconds on the clock of the caller */
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** The pitch that a legato note glides from */
  readonly slideFrom?: number;
  /** The beat of the song on which it starts. Without one its patterns start with the note. */
  readonly beat?: number;
}

/** Modulation is computed once for this many samples. */
const CHUNK = 16;
/** Voices that sound at once in the Poly mode. A further note takes the place of the oldest. */
export const POLYPHONY = 8;
/** Room for the voices that fade out after they were replaced */
const POOL = POLYPHONY + 4;
const UNISON = 5;
/** A voice that is cut or replaced fades out over this time. */
const KILL_SECONDS = 0.003;
const SMOOTH_SECONDS = 0.008;
const SWITCH_SECONDS = 0.005;
const GAIN_SLEW_SECONDS = 0.0015;
const POSITION_SLEW_SECONDS = 0.002;
const CUTOFF_SLEW_SECONDS = 0.001;
/*
 * The steady filter. The knob glides over the steps in which a panel sends it, and the cutoff takes
 * a jump of an LFO slowly enough not to click.
 */
const STEADY_KNOB_SECONDS = 0.03;
const STEADY_SLEW_SECONDS = 0.003;
/** The highest cutoff that modulation reaches, in octaves above 20 Hz: 12.8 kHz */
const STEADY_TOP = Math.log2(640);
/** The cutoff knob presses its last octaves together below the top. */
const STEADY_KNEE = 3;
/** The movement stays above this many times the frequency of the sub. The sub alone is below it. */
const STEADY_SPLIT = 1.8;
/** What resonance leaves of the damping at least, at full resonance */
const STEADY_LEAST_DAMPING = 0.16;
/** Damping that grows with the level at the cutoff, and how fast it follows that level */
const STEADY_DAMPING = 6;
const STEADY_DAMPING_SECONDS = 0.004;
const CUTOFF_RANGE_OCTAVES = Math.log2(1000);
const NOISE_GAIN = 0.85;
const SUB_GAIN = Math.SQRT1_2;
const MAX_QUEUE = 4096;

const index = (id: string) => {
  const found = P[id];
  if (found === undefined) throw new Error(`Unknown Ukko control ${id}`);
  return found;
};
const OSC_IDS = ['Table', 'Pos', 'Oct', 'Semi', 'Fine', 'Level', 'Uni', 'Detune'] as const;
const oscIndex = (prefix: string) =>
  Object.fromEntries(OSC_IDS.map((id) => [id, index(prefix + id)])) as Record<
    (typeof OSC_IDS)[number],
    number
  >;
const A = oscIndex('a');
const B = oscIndex('b');
const B_MOD = index('bMod');
const SUB_LEVEL = index('subLevel');
const SUB_OCT = index('subOct');
const NOISE_LEVEL = index('noiseLevel');
const F_TYPE = index('fType');
const CUTOFF = index('cutoff');
const RESO = index('reso');
const F_DRIVE = index('fDrive');
const KEY_FOLLOW = index('keyFollow');
const F_MODE = index('fMode');
const VEL_CUT = index('velCut');
const D_CURVE = index('dCurve');
const D_AMOUNT = index('dAmount');
const AMP = [index('ampA'), index('ampD'), index('ampS'), index('ampR')] as const;
const MOD = [index('modA'), index('modD'), index('modS'), index('modR')] as const;
const MOD_CUT = index('modCut');
const MOD_POS = index('modPos');
const L1 = [index('l1Shape'), index('l1Sync'), index('l1Rate'), index('l1Retrig')] as const;
const L1_MOTION = index('l1Motion');
const L1_POS = index('l1Pos');
const L1_CUT = index('l1Cut');
const L1_LEVEL = index('l1Level');
const L2 = [index('l2Shape'), index('l2Sync'), index('l2Rate'), index('l2Retrig')] as const;
const L2_PITCH = index('l2Pitch');
const L2_CUT = index('l2Cut');
const R_LENGTH = index('rLength');
const R_DIR = index('rDir');
const R_CURVE = index('rCurve');
const R_PITCH = index('rPitch');
const R_CUT = index('rCut');
const R_POS = index('rPos');
const R_NOISE = index('rNoise');
const R_RATE = index('rRate');
const R_LEVEL = index('rLevel');
const MODE = index('mode');
const GLIDE = index('glide');
const SPREAD = index('spread');
const VOLUME = index('volume');
const SPACE_MIX = index('spaceMix');
const SPACE_SIZE = index('spaceSize');

const DISCRETE = UKKO_PARAMS.map(({ options }) => Boolean(options));

/** Where the voices of a unison lie between -1 and 1, in detune and in the stereo image */
const UNISON_PLACES: readonly (readonly number[])[] = [
  [0],
  [-1, 1],
  [0, -1, 1],
  [-1 / 3, 1 / 3, -1, 1],
  [0, -0.5, 0.5, -1, 1],
];

/** What the filter types take from the low-pass, band-pass, high-pass and the second stage */
const FILTER_MIX: readonly (readonly number[])[] = [
  [1, 0, 0, 0],
  [1, 0, 0, 1],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [1, 0, 1, 0],
];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const approach = (from: number, to: number, step: number) =>
  to > from ? Math.min(to, from + step) : Math.max(to, from - step);

const IDLE = 0;
const ATTACK = 1;
const DECAY = 2;
const RELEASE = 3;
/** The release aims this far below zero, so that it ends after its time. */
const ENVELOPE_FLOOR = 0.001;
/** A fall by 60 dB is this many time constants. */
const DECAY_CONSTANTS = Math.log(1 / ENVELOPE_FLOOR);

class Envelope {
  stage = IDLE;
  value = 0;

  trigger() {
    this.stage = ATTACK;
  }
  release() {
    if (this.stage !== IDLE) this.stage = RELEASE;
  }
  reset() {
    this.stage = IDLE;
    this.value = 0;
  }
  /** Advance by one chunk. A retriggered envelope rises from where it is. */
  step(attack: number, decay: number, sustain: number, release: number) {
    if (this.stage === ATTACK) {
      this.value += attack;
      if (this.value >= 1) {
        this.value = 1;
        this.stage = DECAY;
      }
    } else if (this.stage === DECAY) {
      const rest = (this.value - sustain) * decay;
      this.value = Math.abs(rest) < 1e-7 ? sustain : sustain + rest;
    } else if (this.stage === RELEASE) {
      this.value = (this.value + ENVELOPE_FLOOR) * release - ENVELOPE_FLOOR;
      if (this.value <= 0) this.reset();
    }
    return this.value;
  }
}

const SINE_SHAPE = 0;
const TRIANGLE_SHAPE = 1;
const SAW_UP_SHAPE = 2;
const SAW_DOWN_SHAPE = 3;
const SQUARE_SHAPE = 4;

class Lfo {
  phase = 0;
  hold = 0;
  private seed = 1;

  restart(seed: number) {
    this.phase = 0;
    this.seed = seed;
    this.draw();
  }
  copy(other: Lfo) {
    this.phase = other.phase;
    this.hold = other.hold;
    this.seed = other.seed;
  }
  /** The next value of the sample-and-hold, from a seeded sequence */
  private draw() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    this.hold = x / 2147483648;
  }
  /** Advance by a part of a cycle and return the value, from -1 to 1. */
  step(cycles: number, shape: number, offset: number) {
    this.phase += cycles;
    if (this.phase >= 1) {
      this.phase -= Math.floor(this.phase);
      this.draw();
    }
    return this.read(shape, offset);
  }
  /** Take the phase from a pattern. A phase that falls has begun a new cycle. */
  follow(phase: number, shape: number) {
    if (phase < this.phase) this.draw();
    this.phase = phase;
    return this.read(shape, 0);
  }
  private read(shape: number, offset: number) {
    if (shape === SINE_SHAPE) return -Math.cos(2 * Math.PI * (this.phase + offset));
    if (shape === TRIANGLE_SHAPE) {
      const p = this.phase + offset;
      const x = p - Math.floor(p);
      return x < 0.5 ? 4 * x - 1 : 3 - 4 * x;
    }
    if (shape === SAW_UP_SHAPE) return 2 * this.phase - 1;
    if (shape === SAW_DOWN_SHAPE) return 1 - 2 * this.phase;
    if (shape === SQUARE_SHAPE) return this.phase < 0.5 ? 1 : -1;
    return this.hold;
  }
}

/** What all voices share of one wavetable oscillator */
class OscillatorBank {
  table = 0;
  /** Falls to zero and rises again around a change of table */
  fade = 1;
  level = 0;
  nextLevel = 0;
  /** Unison voices that still have a level */
  slots = 1;
  maxRatio = 1;
  /** Pitch ratio to the note, from octave, semitone and fine tuning */
  tune = 1;
  readonly ratio = new Float64Array(UNISON).fill(1);
  readonly left = new Float64Array(UNISON);
  readonly right = new Float64Array(UNISON);

  update(
    values: Float64Array,
    targets: Float64Array,
    ids: typeof A,
    spread: number,
    smoothing: number,
    fadeStep: number,
    snap: boolean,
  ) {
    const wanted = targets[ids.Table];
    if (snap) {
      this.table = wanted;
      this.fade = 1;
    } else if (wanted !== this.table) {
      this.fade -= fadeStep;
      if (this.fade <= 0) {
        this.fade = 0;
        this.table = wanted;
      }
    } else if (this.fade < 1) this.fade = Math.min(1, this.fade + fadeStep);
    this.level = this.nextLevel;
    this.nextLevel = (levelGain(values[ids.Level]) * this.fade) / TABLE_SCALE;
    if (snap) this.level = this.nextLevel;
    this.tune =
      2 ** (values[ids.Oct] + (Math.round(values[ids.Semi]) + values[ids.Fine] / 100) / 12);

    const count = targets[ids.Uni];
    const places = UNISON_PLACES[count - 1];
    const cents = detuneCents(values[ids.Detune]);
    const norm = 1 / Math.sqrt(count);
    let slots = count;
    let maxRatio = 1;
    for (let u = 0; u < UNISON; u++) {
      let left = 0;
      let right = 0;
      if (u < count) {
        this.ratio[u] = 2 ** ((cents * places[u]) / 1200);
        const angle = ((1 + spread * places[u]) * Math.PI) / 4;
        left = Math.SQRT2 * Math.cos(angle) * norm;
        right = Math.SQRT2 * Math.sin(angle) * norm;
      }
      if (snap || Math.abs(left - this.left[u]) + Math.abs(right - this.right[u]) < 1e-6) {
        this.left[u] = left;
        this.right[u] = right;
      } else {
        this.left[u] += smoothing * (left - this.left[u]);
        this.right[u] += smoothing * (right - this.right[u]);
      }
      if (this.left[u] !== 0 || this.right[u] !== 0) {
        slots = Math.max(slots, u + 1);
        maxRatio = Math.max(maxRatio, this.ratio[u]);
      }
    }
    this.slots = slots;
    this.maxRatio = maxRatio;
  }
}

/** One wavetable oscillator of one voice */
class Oscillator {
  readonly phase = new Float64Array(UNISON);
  /** Phase step and frame position at the end of the last chunk */
  step = 0;
  frame = 0;
  /** Slewed position, from 0 to 1 */
  position = 0;

  constructor(private readonly offset: number) {}

  /** The first unison voice starts its cycle. The others are spread out, the same way each time. */
  reset() {
    for (let u = 0; u < UNISON; u++) {
      const x = u ? this.offset + u * 0.6180339887 : 0;
      this.phase[u] = x - Math.floor(x);
    }
  }
}

/** The integral of the drive curve of the filter: a cubic that is flat from 1.5 on */
const driveIntegral = (x: number) => {
  const size = Math.abs(x);
  return size >= 1.5 ? size - 0.5625 : 0.5 * x * x - 0.037037037037037035 * x * x * x * x;
};
/**
 * The drive curve as its mean between two samples. It folds far less back into the audible band
 * than the curve at each sample does.
 */
function smoothDrive(from: number, to: number) {
  const step = to - from;
  if (Math.abs(step) > 1e-4) return (driveIntegral(to) - driveIntegral(from)) / step;
  const middle = 0.5 * (from + to);
  const x = middle > 1.5 ? 1.5 : middle < -1.5 ? -1.5 : middle;
  return x - 0.14814814814814814 * x * x * x;
}

class Voice {
  active = false;
  /** Set until the first chunk is rendered: nothing to interpolate from yet */
  fresh = true;
  gate = false;
  /** Fading out after it was cut or replaced */
  dying = false;
  kill = 1;
  order = 0;
  end = 0;
  target = 60;
  pitch = 60;
  velocity = 1;
  /** Velocity as it was played, from 0 to 1, for the cutoff */
  touch = EVEN_VELOCITY;
  /** The beat of the song that the voice has reached, for the patterns */
  beat = 0;
  /** Seconds since the note was struck, for the ramp */
  time = 0;
  readonly amp = new Envelope();
  readonly mod = new Envelope();
  readonly lfo1 = new Lfo();
  readonly lfo2 = new Lfo();
  readonly a = new Oscillator(0.37);
  readonly b = new Oscillator(0.71);
  subPhase = 0;
  subStep = 0;
  noise = 0;
  noiseSeed = 1;
  /** Slewed cutoff in octaves above 20 Hz, and the filter coefficient at the end of the chunk */
  cutoff = 0;
  g = 0;
  /** Slewed level, and the gain at the end of the last chunk */
  slew = 0;
  out = 0;
  /** The same for the sub of the steady filter, which no LFO moves */
  subSlew = 0;
  subOut = 0;
  /** Level at the cutoff of the steady filter, for the left and the right channel */
  readonly ring = new Float64Array(2);
  /** The last input of its drive, for both channels */
  readonly drive = new Float64Array(2);
  wide = false;
  /** Two states for each of two filter stages, for the left and then the right channel */
  readonly state = new Float64Array(8);

  constructor(private readonly number: number) {}

  reset() {
    this.fresh = true;
    this.dying = false;
    this.kill = 1;
    this.amp.reset();
    this.mod.reset();
    this.a.reset();
    this.b.reset();
    this.subPhase = 0;
    this.noiseSeed = (0x9e3779b9 ^ Math.imul(this.number + 1, 0x85ebca6b)) | 1;
    this.slew = 0;
    this.out = 0;
    this.subSlew = 0;
    this.subOut = 0;
    this.ring.fill(0);
    this.drive.fill(0);
    this.wide = false;
    this.state.fill(0);
  }
}

function besselI0(x: number) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 32; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

const RING = 32;
const RING_MASK = RING - 1;

/**
 * Doubles and halves the sample rate with a half-band filter: a windowed sinc in which every
 * second coefficient is zero. `pairs` is the number of coefficients on each side of the centre.
 */
export class HalfBand {
  private readonly taps: Float64Array;
  private readonly input = new Float64Array(RING);
  private readonly output = new Float64Array(RING);
  private read = 0;
  private written = 0;
  even = 0;
  odd = 0;

  constructor(
    private readonly pairs: number,
    beta: number,
  ) {
    const taps = Float64Array.from({ length: pairs }, (_, i) => {
      const k = 2 * i + 1;
      const window = besselI0(beta * Math.sqrt(1 - (k / (2 * pairs)) ** 2)) / besselI0(beta);
      return ((i % 2 ? -1 : 1) / (Math.PI * k)) * window;
    });
    // Unity gain for a constant input
    const sum = taps.reduce((total, tap) => total + tap, 0);
    this.taps = taps.map((tap) => (tap * 0.25) / sum);
  }

  /** One sample in, two out, in `even` and then `odd` */
  up(x: number) {
    const { input, taps, pairs } = this;
    const at = (this.read + 1) & RING_MASK;
    this.read = at;
    input[at] = x;
    let sum = 0;
    for (let i = 0; i < pairs; i++) {
      sum +=
        taps[i] * (input[(at - pairs - i) & RING_MASK] + input[(at - pairs + i + 1) & RING_MASK]);
    }
    this.even = input[(at - pairs) & RING_MASK];
    this.odd = 2 * sum;
  }

  /** Two samples in, one out */
  down(even: number, odd: number) {
    const { output, taps, pairs } = this;
    const at = (this.written + 2) & RING_MASK;
    this.written = at;
    output[(at - 1) & RING_MASK] = even;
    output[at] = odd;
    const centre = at - 2 * pairs + 1;
    let sum = 0.5 * output[centre & RING_MASK];
    for (let i = 0; i < pairs; i++) {
      const k = 2 * i + 1;
      sum += taps[i] * (output[(centre - k) & RING_MASK] + output[(centre + k) & RING_MASK]);
    }
    return sum;
  }

  reset() {
    this.input.fill(0);
    this.output.fill(0);
  }
}

const SOFT = 0;
const HARD = 1;
const FOLD = 2;
const RECTIFY = 3;

function shape(curve: number, x: number, gain: number) {
  if (curve === SOFT) return Math.tanh(x * gain);
  if (curve === HARD) {
    const y = x * gain;
    return y > 1 ? 1 : y < -1 ? -1 : y;
  }
  if (curve === FOLD) return Math.sin(x * gain * (Math.PI / 2));
  if (curve === RECTIFY) {
    // Half of the negative side is turned up, which adds the octave. The output stage removes DC.
    const y = Math.tanh(x * gain);
    return y + 0.5 * Math.abs(y);
  }
  // Crush: the gain is the number of levels on each side of zero.
  return Math.round(x * gain) / gain;
}

/** A high-pass of 24 dB per octave whose corner may move. It parts the movement from the sub. */
class Split {
  private g = 0;
  private readonly state = new Float64Array(4);

  process(buffer: Float64Array, count: number, gEnd: number) {
    const { state } = this;
    let g = this.g || gEnd;
    const dG = (gEnd - g) / count;
    this.g = gEnd;
    for (let i = 0; i < count; i++) {
      buffer[i] = this.stage(1, g, this.stage(0, g, buffer[i]));
      g += dG;
    }
    for (let i = 0; i < 4; i++) if (Math.abs(state[i]) < 1e-30) state[i] = 0;
  }

  /** The two stages have the damping of a Butterworth filter. */
  private stage(which: number, g: number, x: number) {
    const { state } = this;
    const k = which ? 0.7653668647 : 1.847759065;
    const at = 2 * which;
    const a1 = 1 / (1 + g * (g + k));
    const v3 = x - state[at + 1];
    const v1 = a1 * (state[at] + g * v3);
    const v2 = state[at + 1] + g * v1;
    state[at] = 2 * v1 - state[at];
    state[at + 1] = 2 * v2 - state[at + 1];
    return x - k * v1 - v2;
  }

  reset() {
    this.g = 0;
    this.state.fill(0);
  }
}

/** Distortion of one channel at four times the sample rate */
class Shaper {
  private readonly outer = new HalfBand(8, 5.65);
  private readonly inner = new HalfBand(4, 5.4);
  dirty = false;

  process(
    buffer: Float64Array,
    count: number,
    curve: number,
    gain: number,
    gainEnd: number,
    trim: number,
    trimEnd: number,
    mix: number,
    mixEnd: number,
  ) {
    const { outer, inner } = this;
    const dGain = (gainEnd - gain) / count;
    const dTrim = (trimEnd - trim) / count;
    const dMix = (mixEnd - mix) / count;
    for (let i = 0; i < count; i++) {
      const dry = buffer[i];
      outer.up(dry);
      const second = outer.odd;
      inner.up(outer.even);
      const a = inner.down(shape(curve, inner.even, gain), shape(curve, inner.odd, gain));
      inner.up(second);
      const b = inner.down(shape(curve, inner.even, gain), shape(curve, inner.odd, gain));
      buffer[i] = dry + mix * (outer.down(a, b) * trim - dry);
      gain += dGain;
      trim += dTrim;
      mix += dMix;
    }
    this.dirty = true;
  }

  reset() {
    this.outer.reset();
    this.inner.reset();
    this.dirty = false;
  }
}

/** Pre-gain of the distortion and the gain that evens out its loudness, for an amount */
function distortion(curve: number, amount: number) {
  const gain = 10 ** ((amount * DISTORTION_DB) / 20);
  if (curve === FOLD) return [gain, gain ** -0.2];
  if (curve > RECTIFY) return [2 ** (7 - 6 * amount), 1];
  return [gain, gain ** -0.35];
}

const LINE_SAMPLES = [1361, 1787, 2221, 2707];
const DIFFUSER_SAMPLES = [113, 337, 131, 373];
const DIFFUSION = 0.6;

/**
 * A small reverb: two all-pass diffusers for each channel into four delay lines that feed each
 * other through a matrix which keeps the energy, each with a low-pass in its loop.
 */
class Space {
  private readonly lines: Float64Array[];
  private readonly diffusers: Float64Array[];
  private readonly at = new Int32Array(4);
  private readonly diffuserAt = new Int32Array(4);
  private readonly damp = new Float64Array(4);
  private readonly gains = new Float64Array(4);
  private readonly damping: number;
  private readonly lowCut: number;
  private lowL = 0;
  private lowR = 0;
  /** Keeps the level of the tail alike for every decay time */
  private norm = 1;
  /** Opens the input over a hundredth of a second, so that a sounding note enters without a click */
  private feed = 0;
  private readonly feedStep: number;
  dirty = false;

  constructor(private readonly rate: number) {
    const scale = rate / 48_000;
    this.lines = LINE_SAMPLES.map((length) => new Float64Array(Math.round(length * scale)));
    this.diffusers = DIFFUSER_SAMPLES.map((length) => new Float64Array(Math.round(length * scale)));
    this.damping = 1 - Math.exp((-2 * Math.PI * 5500) / rate);
    this.lowCut = 1 - Math.exp((-2 * Math.PI * 140) / rate);
    this.feedStep = 1 / (0.01 * rate);
  }

  decay(seconds: number) {
    let power = 0;
    for (let i = 0; i < 4; i++) {
      this.gains[i] = 10 ** ((-3 * this.lines[i].length) / (seconds * this.rate));
      power += this.gains[i] ** 2 / 4;
    }
    this.norm = Math.sqrt(1 - power);
  }

  private diffuse(which: number, x: number) {
    const buffer = this.diffusers[which];
    const at = this.diffuserAt[which];
    const delayed = buffer[at];
    const y = delayed - DIFFUSION * x;
    buffer[at] = x + DIFFUSION * y;
    this.diffuserAt[which] = at + 1 === buffer.length ? 0 : at + 1;
    return y;
  }

  /** Adds the reverb to the buffers and returns the peak of the tail. */
  process(left: Float64Array, right: Float64Array, count: number, mix: number, mixEnd: number) {
    const { lines, at, damp, gains, damping, norm } = this;
    const [l0, l1, l2, l3] = lines;
    const dMix = (mixEnd - mix) / count;
    let peak = 0;
    for (let i = 0; i < count; i++) {
      const dryL = left[i];
      const dryR = right[i];
      // Bass stays out of the reverb.
      this.lowL += this.lowCut * (dryL - this.lowL);
      this.lowR += this.lowCut * (dryR - this.lowR);
      if (this.feed < 1) this.feed = Math.min(1, this.feed + this.feedStep);
      const inL = this.diffuse(1, this.diffuse(0, (dryL - this.lowL) * this.feed));
      const inR = this.diffuse(3, this.diffuse(2, (dryR - this.lowR) * this.feed));
      const o0 = l0[at[0]];
      const o1 = l1[at[1]];
      const o2 = l2[at[2]];
      const o3 = l3[at[3]];
      damp[0] += damping * (o0 - damp[0]);
      damp[1] += damping * (o1 - damp[1]);
      damp[2] += damping * (o2 - damp[2]);
      damp[3] += damping * (o3 - damp[3]);
      const half = 0.5 * (damp[0] + damp[1] + damp[2] + damp[3]);
      l0[at[0]] = (damp[0] - half) * gains[0] + inL;
      l1[at[1]] = (damp[1] - half) * gains[1] + inR;
      l2[at[2]] = (damp[2] - half) * gains[2] + inL;
      l3[at[3]] = (damp[3] - half) * gains[3] + inR;
      if (++at[0] === l0.length) at[0] = 0;
      if (++at[1] === l1.length) at[1] = 0;
      if (++at[2] === l2.length) at[2] = 0;
      if (++at[3] === l3.length) at[3] = 0;
      const wetL = (o0 - o2) * norm;
      const wetR = (o1 - o3) * norm;
      const level = Math.abs(wetL) + Math.abs(wetR);
      if (level > peak) peak = level;
      left[i] = dryL * (1 - 0.5 * mix) + wetL * mix;
      right[i] = dryR * (1 - 0.5 * mix) + wetR * mix;
      mix += dMix;
    }
    // Values this small would slow the arithmetic down long before they could be heard.
    for (let i = 0; i < 4; i++) if (Math.abs(damp[i]) < 1e-30) damp[i] = 0;
    this.dirty = true;
    return peak;
  }

  clear() {
    for (const line of this.lines) line.fill(0);
    for (const diffuser of this.diffusers) diffuser.fill(0);
    this.damp.fill(0);
    this.lowL = this.lowR = 0;
    this.feed = 0;
    this.dirty = false;
  }
}

/** Above this the output is rounded off, so that it never passes full scale. */
const CLIP_KNEE = 0.8;
const clip = (x: number) => {
  if (x > CLIP_KNEE)
    return CLIP_KNEE + (1 - CLIP_KNEE) * Math.tanh((x - CLIP_KNEE) / (1 - CLIP_KNEE));
  if (x < -CLIP_KNEE)
    return -CLIP_KNEE + (1 - CLIP_KNEE) * Math.tanh((x + CLIP_KNEE) / (1 - CLIP_KNEE));
  return x;
};

export class Ukko {
  private readonly bpm: number;
  private readonly tables: readonly Wavetable[];
  private readonly target = Float64Array.from(UKKO_PARAMS, ({ initial }) => initial);
  private readonly value = Float64Array.from(this.target);
  private queue: UkkoNote[] = [];
  private readonly voices = Array.from({ length: POOL }, (_, number) => new Voice(number));
  private mono?: Voice;
  private order = 0;
  private live = 0;
  /** Nothing sounds and nothing rings: the output is zero. */
  private resting = true;
  /** The controls jump to their values where nothing can be heard of it. */
  private settle = true;

  private readonly mixL = new Float64Array(CHUNK);
  private readonly mixR = new Float64Array(CHUNK);
  private readonly busL = new Float64Array(CHUNK);
  private readonly busR = new Float64Array(CHUNK);
  /** The subs of the steady filter, which go around the distortion */
  private readonly busSub = new Float64Array(CHUNK);

  private readonly a = new OscillatorBank();
  private readonly b = new OscillatorBank();
  private sub = 0;
  private nextSub = 0;
  private subTune = 0.5;
  private wide = false;
  private spreadNow = 0;
  private readonly filterFrom = new Float64Array(4);
  private readonly filterTo = new Float64Array(4);
  private k1 = 1;
  private k2 = 1;
  private bandGain = 1;
  private driveIn = 0.5;
  private driveOut = 2;
  private driveBlend = 0;
  private filterGain = 1;
  private cutoffBase = 0;
  private maxHz: number;

  private readonly ampSteps = new Float64Array(3);
  private readonly modSteps = new Float64Array(3);
  private readonly free1 = new Lfo();
  private readonly free2 = new Lfo();
  private lfo1Rate = 1;
  private lfo2Rate = 1;
  private rampSeconds = 1;
  private rampPower = 1;
  private glide = 1;
  private gainSlew = 1;
  private positionSlew = 1;
  private cutoffSlew = 1;

  /** The behavior of the filter. It changes where `modeFade` has closed the output. */
  private steady = false;
  private modeFade = 1;
  private readonly splitL = new Split();
  private readonly splitR = new Split();
  /** Frequency of the lowest sub, as a part of the sample rate */
  private lowest = 0;
  private corner = 0;
  private ringFollow = 1;
  /** Swing of the cutoff to each side that the controls allow, in octaves */
  private swingUp = 0;
  private swingDown = 0;
  private readonly place: MotionPlace = { phase: 0, depth: 0, middle: 0 };

  private readonly shaperL = new Shaper();
  private readonly shaperR = new Shaper();
  private curve = 0;
  private driveMix = 0;
  private driveGain = 1;
  private driveTrim = 1;

  private readonly space: Space;
  private spaceMix = 0;
  /** Samples since the tail of the reverb was last above the threshold */
  private tail = 0;
  /** Falls to zero where the reverb is cut */
  private spaceFade = 1;
  private spaceCut = false;

  private volume = 1;
  /** Closes the output once nothing sounds, so that what is left in the DC filter ends too */
  private gate = 0;
  /** Set by a cut until the next note starts */
  private cut = false;
  private readonly dc: number;
  private dcInL = 0;
  private dcOutL = 0;
  private dcInR = 0;
  private dcOutR = 0;

  constructor(
    private readonly rate: number,
    bpm = 120,
    tables = wavetables(),
  ) {
    this.bpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
    this.tables = tables;
    this.space = new Space(rate);
    this.maxHz = Math.min(20_000, 0.45 * rate);
    this.dc = 1 - (2 * Math.PI * 10) / rate;
    this.free1.restart(0x1f123bb5);
    this.free2.restart(0x5f356495);
  }

  /** Turn controls, by their IDs. They move to the new values over a few milliseconds. */
  set(values: Readonly<Record<string, number>>) {
    for (const id in values) this.turn(id, values[id]);
  }

  /** Turn one control. A lane of the track does it for every block. */
  turn(id: string, value: number) {
    const at = P[id];
    if (at === undefined || !Number.isFinite(value)) return;
    const { min, max, options } = UKKO_PARAMS[at];
    const limited = Math.min(max, Math.max(min, value));
    this.target[at] = options ? Math.round(limited) : limited;
  }

  /** Add notes. They need not be in time order. */
  add(notes: readonly UkkoNote[]) {
    const { queue } = this;
    for (const note of notes) {
      if (queue.length >= MAX_QUEUE) return;
      let at = queue.length;
      while (at > 0 && queue[at - 1].start > note.start) at--;
      queue.splice(at, 0, note);
    }
  }

  /** Whether nothing sounds, rings or waits */
  get finished() {
    return this.resting && !this.queue.length;
  }

  /** Voices that sound and are not fading out after a cut */
  get sounding() {
    let count = 0;
    for (const voice of this.voices) if (voice.active && !voice.dying) count++;
    return count;
  }

  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear() {
    this.queue = [];
  }

  /** Forget every note and fade all sound out within a few milliseconds. */
  silence() {
    this.queue = [];
    this.mono = undefined;
    for (const voice of this.voices) if (voice.active) voice.dying = true;
    if (this.space.dirty) this.spaceCut = true;
    this.cut = true;
  }

  private allocate() {
    let found: Voice | undefined;
    for (const voice of this.voices) {
      if (!voice.active) return voice;
      // Every voice is in use. Take the one that has faded furthest.
      if (voice.dying && (!found || voice.out < found.out)) found = voice;
    }
    if (!found) {
      found = this.voices[0];
      for (const voice of this.voices) if (voice.order < found.order) found = voice;
    }
    found.active = false;
    if (this.mono === found) this.mono = undefined;
    return found;
  }

  private start(voice: Voice, note: UkkoNote) {
    const sounding = voice.active;
    if (!sounding) voice.reset();
    voice.active = true;
    voice.gate = true;
    voice.end = note.end;
    voice.target = note.pitch;
    voice.velocity = 0.2 + 0.8 * clamp01(note.velocity);
    voice.touch = clamp01(note.velocity);
    voice.beat = note.beat ?? 0;
    voice.time = 0;
    voice.order = ++this.order;
    // A sounding voice glides from where it is, a new one from the pitch of the note before.
    if (note.slideFrom === undefined) voice.pitch = note.pitch;
    else if (!sounding) voice.pitch = note.slideFrom;
    voice.amp.trigger();
    voice.mod.trigger();
    if (this.target[L1[3]]) voice.lfo1.restart(0x1f123bb5);
    else voice.lfo1.copy(this.free1);
    if (this.target[L2[3]]) voice.lfo2.restart(0x5f356495);
    else voice.lfo2.copy(this.free2);
    this.resting = false;
    this.cut = false;
  }

  private strike(note: UkkoNote) {
    const mode = this.target[MODE];
    if (mode !== MODE_POLY) {
      const voice = this.mono;
      if (voice?.active && !voice.dying) {
        // Legato: the sounding note takes the new pitch without a new attack.
        if (mode === 0 && voice.gate && note.slideFrom !== undefined) {
          voice.target = note.pitch;
          voice.end = note.end;
          voice.touch = clamp01(note.velocity);
          if (note.beat !== undefined) voice.beat = note.beat;
        } else this.start(voice, note);
        return;
      }
      this.mono = this.allocate();
      this.start(this.mono, note);
      return;
    }
    let sounding = 0;
    let oldest: Voice | undefined;
    for (const voice of this.voices) {
      if (!voice.active || voice.dying) continue;
      sounding++;
      // Released voices go first.
      if (
        !oldest ||
        (voice.gate ? 1e15 : 0) + voice.order < (oldest.gate ? 1e15 : 0) + oldest.order
      )
        oldest = voice;
    }
    if (oldest && sounding >= POLYPHONY) oldest.dying = true;
    this.start(this.allocate(), note);
  }

  /** Render into the two channels, whose first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number) {
    const { rate, voices } = this;
    const length = left.length;
    if (this.resting && !(this.queue.length && this.queue[0].start <= time + length / rate)) {
      left.fill(0);
      right.fill(0);
      return;
    }
    let i = 0;
    while (i < length) {
      // Half a sample of tolerance keeps rounding from moving an onset.
      const now = time + (i + 0.5) / rate;
      while (this.queue.length && this.queue[0].start <= now) this.strike(this.queue.shift()!);
      let count = Math.min(CHUNK, length - i);
      // A chunk ends where the next note starts or a sounding one ends.
      if (this.queue.length) {
        const until = Math.ceil((this.queue[0].start - time) * rate - 0.5) - i;
        if (until < count) count = Math.max(1, until);
      }
      for (const voice of voices) {
        if (!voice.active || !voice.gate) continue;
        if (voice.end <= now) {
          voice.gate = false;
          voice.amp.release();
          voice.mod.release();
        } else {
          const until = Math.ceil((voice.end - time) * rate - 0.5) - i;
          if (until < count) count = Math.max(1, until);
        }
      }
      this.chunk(left, right, i, count);
      i += count;
    }
  }

  private lfoRate(ids: typeof L1) {
    const beats = SYNC_BEATS[this.target[ids[1]]];
    return beats ? this.bpm / 60 / beats : lfoHz(this.value[ids[2]]);
  }

  /** What the voices share for a chunk of `count` samples */
  private prepare(count: number) {
    const { value: v, target: t, rate } = this;
    const snap = this.settle;
    this.settle = false;
    const smoothing = 1 - Math.exp(-count / (SMOOTH_SECONDS * rate));
    const mode = t[F_MODE] === FILTER_STEADY;
    if (snap) {
      this.steady = mode;
      this.modeFade = 1;
    }
    const knob = v[CUTOFF];
    for (let i = 0; i < v.length; i++) {
      const rest = t[i] - v[i];
      v[i] = snap || DISCRETE[i] || Math.abs(rest) < 1e-7 ? t[i] : v[i] + smoothing * rest;
    }
    const seconds = count / rate;
    const switching = seconds / SWITCH_SECONDS;
    if (this.steady && !snap) {
      const follow = 1 - Math.exp(-seconds / STEADY_KNOB_SECONDS);
      v[CUTOFF] = knob + follow * (t[CUTOFF] - knob);
    }

    const spread = v[SPREAD];
    this.spreadNow = spread;
    this.wide = spread > 0 || t[SPREAD] > 0;
    this.a.update(v, t, A, spread, smoothing, switching, snap);
    this.b.update(v, t, B, spread, smoothing, switching, snap);
    // A sub under a dull sound hides nothing, so its level is smoothed twice: a fade without a corner.
    const sub = levelGain(v[SUB_LEVEL]) * SUB_GAIN;
    this.sub = snap ? sub : this.nextSub;
    const way = sub - this.sub;
    this.nextSub = Math.abs(way) < 1e-7 ? sub : this.sub + smoothing * way;
    this.subTune = 2 ** v[SUB_OCT];

    const mix = FILTER_MIX[t[F_TYPE]];
    for (let i = 0; i < 4; i++) {
      this.filterFrom[i] = snap ? mix[i] : this.filterTo[i];
      this.filterTo[i] = approach(this.filterFrom[i], mix[i], switching);
    }
    // The two stages of the 24 dB low-pass share the resonance.
    const k = 1 / filterQ(v[RESO]);
    this.k1 = k + this.filterTo[3] * (Math.sqrt(k) - k);
    this.k2 = Math.sqrt(k);
    this.bandGain = Math.sqrt(this.k1);
    // Even out the loudness that drive and resonance add.
    this.filterGain = 1 / (1 + 0.6 * v[RESO]);
    this.driveIn = 0.5 * 10 ** ((v[F_DRIVE] * FILTER_DRIVE_DB) / 20);
    this.driveOut = 2 * Math.sqrt(0.5 / this.driveIn) * this.filterGain;
    // Without drive the stage is exactly linear, so that it adds no harmonics to a high note.
    this.driveBlend = Math.min(1, v[F_DRIVE] * 8);
    this.cutoffBase = v[CUTOFF] * CUTOFF_RANGE_OCTAVES;
    if (this.steady) this.steadyFilter();

    const envelope = (steps: Float64Array, ids: typeof AMP) => {
      steps[0] = seconds / attackSeconds(v[ids[0]]);
      steps[1] = Math.exp((-seconds * DECAY_CONSTANTS) / decaySeconds(v[ids[1]]));
      steps[2] = Math.exp((-seconds * DECAY_CONSTANTS) / decaySeconds(v[ids[3]]));
    };
    envelope(this.ampSteps, AMP);
    envelope(this.modSteps, MOD);

    this.lfo1Rate = this.lfoRate(L1);
    this.lfo2Rate = this.lfoRate(L2);
    this.free1.step(this.lfo1Rate * seconds, 0, 0);
    this.free2.step(this.lfo2Rate * seconds, 0, 0);
    this.rampSeconds = (RAMP_BEATS[t[R_LENGTH]] * 60) / this.bpm;
    this.rampPower = 4 ** v[R_CURVE];
    const glide = glideSeconds(v[GLIDE]);
    this.glide = glide < 0.0005 ? 1 : 1 - Math.exp((-3 * seconds) / glide);
    this.gainSlew = 1 - Math.exp(-seconds / GAIN_SLEW_SECONDS);
    this.positionSlew = 1 - Math.exp(-seconds / POSITION_SLEW_SECONDS);
    this.cutoffSlew =
      1 - Math.exp(-seconds / (this.steady ? STEADY_SLEW_SECONDS : CUTOFF_SLEW_SECONDS));
    return snap;
  }

  /** What the steady filter needs beyond the classic one */
  private steadyFilter() {
    const { value: v } = this;
    const sway = (Math.abs(v[L1_CUT]) + Math.abs(v[L2_CUT])) * LFO_CUTOFF_OCTAVES;
    const env = v[MOD_CUT] * ENV_CUTOFF_OCTAVES;
    const ramp = v[R_CUT] * RAMP_CUTOFF_OCTAVES;
    this.swingUp = sway + Math.max(0, env) + Math.max(0, ramp);
    this.swingDown = sway + Math.max(0, -env) + Math.max(0, -ramp);
    this.ringFollow = 1 - Math.exp(-1 / (STEADY_DAMPING_SECONDS * this.rate));
    const k = 1 / filterQ(v[RESO]) + STEADY_LEAST_DAMPING * v[RESO];
    this.k1 = k + this.filterTo[3] * (Math.sqrt(k) - k);
    this.k2 = Math.sqrt(k);
    this.bandGain = Math.sqrt(this.k1);
    // Drive adds harmonics and no level: the loss is what a saw gains from it.
    const drive = v[F_DRIVE];
    this.driveOut *= 1 / (1 + 1.62 * drive * (1 - 0.8 * drive));
  }

  /**
   * The cutoff of the steady filter in octaves above 20 Hz. The knob keeps its value until the
   * swing would pass the top. From there its last octaves are pressed together, so that the
   * movement is as wide with the knob at its end as in the middle.
   */
  private steadyCutoff(middle: number, swing: number, floor: number) {
    const highest = Math.max(1, STEADY_TOP - this.swingUp);
    const knee = Math.max(0, highest - STEADY_KNEE);
    let centre = middle;
    if (centre > knee)
      centre = knee + ((centre - knee) * (highest - knee)) / (CUTOFF_RANGE_OCTAVES - knee);
    // Downwards the swing ends where the sub is left alone, in place of staying there for a while.
    if (swing < 0 && this.swingDown > 0)
      return centre + swing * clamp01((centre - floor) / this.swingDown);
    return Math.min(STEADY_TOP, centre + swing);
  }

  /** Add one oscillator of a voice to the mix buffers. */
  private oscillate(
    bank: OscillatorBank,
    osc: Oscillator,
    step: number,
    fresh: boolean,
    count: number,
  ) {
    const table = this.tables[bank.table];
    const frameEnd = osc.position * (table.frames - 1);
    let frame = fresh ? frameEnd : Math.min(osc.frame, table.frames - 1);
    let inc = fresh ? step : osc.step;
    osc.frame = frameEnd;
    osc.step = step;
    let level = bank.level;
    if (level === 0 && bank.nextLevel === 0) return;
    const dFrame = (frameEnd - frame) / count;
    const dInc = (step - inc) / count;
    const dLevel = (bank.nextLevel - level) / count;
    const mip = levelFor(Math.max(inc, step) * bank.maxRatio);
    const size = SIZES[mip];
    const stride = size + 1;
    const start = table.offsets[mip];
    const { data } = table;
    const { ratio, left, right, slots } = bank;
    const { phase } = osc;
    const { mixL, mixR } = this;
    if (this.wide) {
      for (let i = 0; i < count; i++) {
        const whole = frame | 0;
        const between = frame - whole;
        const first = start + whole * stride;
        const second = first + stride;
        let l = 0;
        let r = 0;
        for (let u = 0; u < slots; u++) {
          let p = phase[u] + inc * ratio[u];
          if (p >= 1) p -= 1;
          phase[u] = p;
          const x = p * size;
          const j = x | 0;
          const f = x - j;
          const a = data[first + j];
          const b = data[second + j];
          const lower = a + f * (data[first + j + 1] - a);
          const sample = lower + between * (b + f * (data[second + j + 1] - b) - lower);
          l += sample * left[u];
          r += sample * right[u];
        }
        mixL[i] += l * level;
        mixR[i] += r * level;
        frame += dFrame;
        inc += dInc;
        level += dLevel;
      }
      return;
    }
    for (let i = 0; i < count; i++) {
      const whole = frame | 0;
      const between = frame - whole;
      const first = start + whole * stride;
      const second = first + stride;
      let sum = 0;
      for (let u = 0; u < slots; u++) {
        let p = phase[u] + inc * ratio[u];
        if (p >= 1) p -= 1;
        phase[u] = p;
        const x = p * size;
        const j = x | 0;
        const f = x - j;
        const a = data[first + j];
        const b = data[second + j];
        const lower = a + f * (data[first + j + 1] - a);
        sum += (lower + between * (b + f * (data[second + j + 1] - b) - lower)) * left[u];
      }
      mixL[i] += sum * level;
      frame += dFrame;
      inc += dInc;
      level += dLevel;
    }
  }

  /** Drive and filter one channel of a voice in place. */
  private filter(
    buffer: Float64Array,
    state: Float64Array,
    at: number,
    g: number,
    gEnd: number,
    count: number,
  ) {
    const { k1, k2, driveIn, driveOut, driveBlend, filterGain, filterFrom, filterTo } = this;
    const dG = (gEnd - g) / count;
    let low = filterFrom[0];
    let band = filterFrom[1] * this.bandGain;
    let high = filterFrom[2];
    let second = filterFrom[3];
    const dLow = (filterTo[0] - low) / count;
    const dBand = (filterTo[1] * this.bandGain - band) / count;
    const dHigh = (filterTo[2] - high) / count;
    const dSecond = (filterTo[3] - second) / count;
    const twoStages = second > 0 || filterTo[3] > 0;
    let s1 = state[at];
    let s2 = state[at + 1];
    let s3 = state[at + 2];
    let s4 = state[at + 3];
    for (let i = 0; i < count; i++) {
      // Drive: a cubic that is almost straight at low levels and flat from 1.5 on
      const clean = buffer[i] * filterGain;
      let x = buffer[i] * driveIn;
      x = x > 1.5 ? 1.5 : x < -1.5 ? -1.5 : x;
      x = clean + driveBlend * ((x - 0.14814814814814814 * x * x * x) * driveOut - clean);
      // State variable filter in the trapezoidal form, which stays stable while the cutoff moves
      const a1 = 1 / (1 + g * (g + k1));
      const a2 = g * a1;
      const v3 = x - s2;
      const v1 = a1 * s1 + a2 * v3;
      const v2 = s2 + a2 * s1 + g * a2 * v3;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;
      let y = low * v2 + band * v1 + high * (x - k1 * v1 - v2);
      if (twoStages) {
        const b1 = 1 / (1 + g * (g + k2));
        const b2 = g * b1;
        const w3 = y - s4;
        const w1 = b1 * s3 + b2 * w3;
        const w2 = s4 + b2 * s3 + g * b2 * w3;
        s3 = 2 * w1 - s3;
        s4 = 2 * w2 - s4;
        y += second * (w2 - y);
      }
      buffer[i] = y;
      g += dG;
      low += dLow;
      band += dBand;
      high += dHigh;
      second += dSecond;
    }
    // Values this small would slow the arithmetic down long before they could be heard.
    state[at] = Math.abs(s1) < 1e-30 ? 0 : s1;
    state[at + 1] = Math.abs(s2) < 1e-30 ? 0 : s2;
    state[at + 2] = Math.abs(s3) < 1e-30 ? 0 : s3;
    state[at + 3] = Math.abs(s4) < 1e-30 ? 0 : s4;
  }

  /**
   * The same for the steady filter. Its damping grows with the level at the cutoff, so that no
   * harmonic passes far above the rest.
   */
  private filterSteady(
    buffer: Float64Array,
    voice: Voice,
    channel: 0 | 1,
    g: number,
    gEnd: number,
    count: number,
  ) {
    const { k1, k2, driveIn, driveOut, driveBlend, filterGain, filterFrom, filterTo } = this;
    const { state, ring, drive } = voice;
    const follow = this.ringFollow;
    const at = 4 * channel;
    const dG = (gEnd - g) / count;
    let low = filterFrom[0];
    let band = filterFrom[1] * this.bandGain;
    let high = filterFrom[2];
    let second = filterFrom[3];
    const dLow = (filterTo[0] - low) / count;
    const dBand = (filterTo[1] * this.bandGain - band) / count;
    const dHigh = (filterTo[2] - high) / count;
    const dSecond = (filterTo[3] - second) / count;
    const twoStages = second > 0 || filterTo[3] > 0;
    let s1 = state[at];
    let s2 = state[at + 1];
    let s3 = state[at + 2];
    let s4 = state[at + 3];
    let level = ring[channel];
    let before = drive[channel];
    for (let i = 0; i < count; i++) {
      const clean = buffer[i] * filterGain;
      const pushed = buffer[i] * driveIn;
      const driven = smoothDrive(before, pushed);
      before = pushed;
      const x = clean + driveBlend * (driven * driveOut - clean);
      const k = k1 + STEADY_DAMPING * level;
      const a1 = 1 / (1 + g * (g + k));
      const v3 = x - s2;
      const v1 = a1 * (s1 + g * v3);
      const v2 = s2 + g * v1;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;
      level += follow * (v1 * v1 - level);
      let y = low * v2 + band * v1 + high * (x - k * v1 - v2);
      if (twoStages) {
        const b1 = 1 / (1 + g * (g + k2 + STEADY_DAMPING * level));
        const w1 = b1 * (s3 + g * (y - s4));
        const w2 = s4 + g * w1;
        s3 = 2 * w1 - s3;
        s4 = 2 * w2 - s4;
        y += second * (w2 - y);
      }
      buffer[i] = y;
      g += dG;
      low += dLow;
      band += dBand;
      high += dHigh;
      second += dSecond;
    }
    state[at] = Math.abs(s1) < 1e-30 ? 0 : s1;
    state[at + 1] = Math.abs(s2) < 1e-30 ? 0 : s2;
    state[at + 2] = Math.abs(s3) < 1e-30 ? 0 : s3;
    state[at + 3] = Math.abs(s4) < 1e-30 ? 0 : s4;
    ring[channel] = level < 1e-30 ? 0 : level;
    drive[channel] = before;
  }

  private renderVoice(voice: Voice, count: number) {
    const { value: v, target: t, rate, mixL, mixR, busL, busR, busSub, wide } = this;
    const seconds = count / rate;
    const { fresh } = voice;
    voice.fresh = false;
    voice.time += seconds;

    let ramp =
      voice.time >= this.rampSeconds ? 1 : (voice.time / this.rampSeconds) ** this.rampPower;
    if (t[R_DIR]) ramp = 1 - ramp;
    const faster = v[R_RATE] ? 2 ** (v[R_RATE] * RAMP_RATE_OCTAVES * ramp) : 1;
    // The first LFO starts at the bottom of its shape, the second one in the middle.
    const motion = t[L1_MOTION] ? MOTIONS[t[L1_MOTION] - 1] : undefined;
    voice.beat += (seconds * this.bpm) / 60;
    let lfo1: number;
    if (motion) {
      const { place } = this;
      motionAt(motion, voice.beat, place);
      const wave = voice.lfo1.follow(place.phase, t[L1[0]]);
      lfo1 = Math.max(-1, Math.min(1, place.middle + place.depth * wave));
    } else lfo1 = voice.lfo1.step(this.lfo1Rate * faster * seconds, t[L1[0]], 0);
    const lfo2 = voice.lfo2.step(this.lfo2Rate * seconds, t[L2[0]], 0.25);
    const amp = voice.amp.step(this.ampSteps[0], this.ampSteps[1], v[AMP[2]], this.ampSteps[2]);
    const mod = voice.mod.step(this.modSteps[0], this.modSteps[1], v[MOD[2]], this.modSteps[2]);

    const away = voice.target - voice.pitch;
    voice.pitch = Math.abs(away) < 1e-4 ? voice.target : voice.pitch + this.glide * away;
    const pitch = voice.pitch + lfoPitch(v[L2_PITCH]) * lfo2 + v[R_PITCH] * ramp;
    const base = (440 * 2 ** ((pitch - 69) / 12)) / rate;

    const move = v[MOD_POS] * mod + v[L1_POS] * lfo1 + v[R_POS] * ramp;
    const positionA = clamp01(v[A.Pos] + move);
    const positionB = clamp01(v[B.Pos] + (t[B_MOD] ? move : 0));
    voice.a.position = fresh
      ? positionA
      : voice.a.position + this.positionSlew * (positionA - voice.a.position);
    voice.b.position = fresh
      ? positionB
      : voice.b.position + this.positionSlew * (positionB - voice.b.position);

    const { steady } = this;
    // The frequency that the sub has, or would have, as a part of the sample rate
    const subStep = Math.min(0.45, base * this.subTune);
    if (this.lowest === 0 || subStep < this.lowest) this.lowest = subStep;
    let octaves =
      this.cutoffBase +
      (v[KEY_FOLLOW] * (voice.pitch - 60)) / 12 +
      v[MOD_CUT] * ENV_CUTOFF_OCTAVES * mod +
      v[L1_CUT] * LFO_CUTOFF_OCTAVES * lfo1 +
      v[L2_CUT] * LFO_CUTOFF_OCTAVES * lfo2 +
      v[R_CUT] * RAMP_CUTOFF_OCTAVES * ramp;
    // Harder notes open the filter.
    const touch = v[VEL_CUT] * VELOCITY_CUTOFF_OCTAVES * (voice.touch - EVEN_VELOCITY);
    if (touch) octaves += touch;
    if (steady) {
      const middle = this.cutoffBase + (v[KEY_FOLLOW] * (voice.pitch - 60)) / 12 + touch;
      octaves = this.steadyCutoff(middle, octaves - middle, Math.log2((subStep * rate) / 20));
    }
    voice.cutoff = fresh ? octaves : voice.cutoff + this.cutoffSlew * (octaves - voice.cutoff);
    const hz = Math.min(this.maxHz, Math.max(16, 20 * 2 ** voice.cutoff));
    const g = Math.tan((Math.PI * hz) / rate);
    const gFrom = fresh ? g : voice.g;
    voice.g = g;

    let level = amp * voice.velocity;
    // The sub of the steady filter keeps its level: velocity moves it half as far, the LFO not.
    let subLevelTo = amp * Math.sqrt(voice.velocity);
    const tremolo = v[L1_LEVEL];
    if (tremolo > 0) level *= 1 - tremolo * (0.5 - 0.5 * lfo1);
    else if (tremolo < 0) level *= 1 + tremolo * (0.5 + 0.5 * lfo1);
    const swell = v[R_LEVEL];
    if (swell > 0) level *= (1 - swell + swell * ramp) ** 2;
    else if (swell < 0) level *= (1 + swell * ramp) ** 2;
    if (swell > 0) subLevelTo *= (1 - swell + swell * ramp) ** 2;
    else if (swell < 0) subLevelTo *= (1 + swell * ramp) ** 2;
    voice.subSlew += this.gainSlew * (subLevelTo - voice.subSlew);
    voice.slew += this.gainSlew * (level - voice.slew);
    // The envelope has ended: let the last of the slew out and free the voice.
    const ended =
      voice.amp.stage === IDLE && voice.slew < 1e-4 && (!steady || voice.subSlew < 1e-4);
    if (ended) voice.slew = voice.subSlew = 0;
    if (voice.dying) voice.kill = Math.max(0, voice.kill - seconds / KILL_SECONDS);

    mixL.fill(0, 0, count);
    if (wide) {
      mixR.fill(0, 0, count);
      if (!voice.wide) {
        voice.state.copyWithin(4, 0, 4);
        voice.ring[1] = voice.ring[0];
        voice.drive[1] = voice.drive[0];
      }
    }
    voice.wide = wide;
    this.oscillate(this.a, voice.a, Math.min(0.45, base * this.a.tune), fresh, count);
    this.oscillate(this.b, voice.b, Math.min(0.45, base * this.b.tune), fresh, count);

    const noiseEnd = levelGain(clamp01(v[NOISE_LEVEL] + v[R_NOISE] * ramp)) * NOISE_GAIN;
    let noise = fresh ? noiseEnd : voice.noise;
    voice.noise = noiseEnd;
    if (noise > 0 || noiseEnd > 0) {
      const dNoise = (noiseEnd - noise) / count;
      const apart = this.spreadNow;
      let seed = voice.noiseSeed;
      for (let i = 0; i < count; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const first = seed / 2147483648;
        mixL[i] += first * noise;
        if (wide) {
          // The channels get noise of their own as the spread opens.
          seed ^= seed << 13;
          seed ^= seed >>> 17;
          seed ^= seed << 5;
          mixR[i] += (first + apart * (seed / 2147483648 - first)) * noise;
        }
        noise += dNoise;
      }
      voice.noiseSeed = seed;
    }

    if (steady) {
      this.filterSteady(mixL, voice, 0, gFrom, g, count);
      if (wide) this.filterSteady(mixR, voice, 1, gFrom, g, count);
    } else {
      this.filter(mixL, voice.state, 0, gFrom, g, count);
      if (wide) this.filter(mixR, voice.state, 4, gFrom, g, count);
    }

    // The sub goes around the filter, so that the bass stays whole under any filter type.
    const subGain = voice.subOut;
    const subGainEnd = voice.subSlew * voice.kill;
    voice.subOut = subGainEnd;
    if (this.sub > 0 || this.nextSub > 0) {
      let inc = fresh ? subStep : voice.subStep;
      const dInc = (subStep - inc) / count;
      let subLevel = this.sub;
      const dLevel = (this.nextSub - subLevel) / count;
      let p = voice.subPhase;
      for (let i = 0; i < count; i++) {
        p += inc;
        if (p >= 1) p -= 1;
        const x = p * SINE_SIZE;
        const j = x | 0;
        const sample = (SINE[j] + (x - j) * (SINE[j + 1] - SINE[j])) * subLevel;
        if (steady) busSub[i] += sample * (subGain + ((subGainEnd - subGain) * i) / count);
        else {
          mixL[i] += sample;
          if (wide) mixR[i] += sample;
        }
        inc += dInc;
        subLevel += dLevel;
      }
      voice.subPhase = p;
    }
    voice.subStep = subStep;

    let gain = voice.out;
    const gainEnd = voice.slew * voice.kill;
    voice.out = gainEnd;
    const dGain = (gainEnd - gain) / count;
    if (wide) {
      for (let i = 0; i < count; i++) {
        busL[i] += mixL[i] * gain;
        busR[i] += mixR[i] * gain;
        gain += dGain;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const sample = mixL[i] * gain;
        busL[i] += sample;
        busR[i] += sample;
        gain += dGain;
      }
    }
    if (ended || (voice.dying && voice.kill === 0)) {
      voice.active = false;
      voice.gate = false;
      if (this.mono === voice) this.mono = undefined;
    }
  }

  private chunk(left: Float32Array, right: Float32Array, offset: number, count: number) {
    const { value: v, target: t, rate, busL, busR, voices } = this;
    const snap = this.prepare(count);
    busL.fill(0, 0, count);
    busR.fill(0, 0, count);
    const { steady, busSub } = this;
    if (steady) busSub.fill(0, 0, count);
    this.lowest = 0;
    let live = 0;
    for (const voice of voices) {
      if (!voice.active) continue;
      this.renderVoice(voice, count);
      if (voice.active) live++;
    }
    this.live = live;
    const switching = count / rate / SWITCH_SECONDS;

    // The distortion fades in and out around a bypass and around a change of curve.
    if (snap) this.curve = t[D_CURVE];
    const wanted = t[D_AMOUNT] > 0 && this.curve === t[D_CURVE] ? 1 : 0;
    const mixFrom = snap ? wanted : this.driveMix;
    const mixTo = approach(mixFrom, wanted, switching);
    const [gain, trim] = distortion(this.curve, v[D_AMOUNT]);
    if (mixFrom > 0 || mixTo > 0) {
      const gainFrom = snap || !this.shaperL.dirty ? gain : this.driveGain;
      const trimFrom = snap || !this.shaperL.dirty ? trim : this.driveTrim;
      this.shaperL.process(busL, count, this.curve, gainFrom, gain, trimFrom, trim, mixFrom, mixTo);
      this.shaperR.process(busR, count, this.curve, gainFrom, gain, trimFrom, trim, mixFrom, mixTo);
    } else {
      if (this.shaperL.dirty) {
        this.shaperL.reset();
        this.shaperR.reset();
      }
      this.curve = t[D_CURVE];
    }
    this.driveMix = mixTo;
    this.driveGain = gain;
    this.driveTrim = trim;

    if (steady) this.join(count);

    let ringing = false;
    const spaceFrom = (snap ? v[SPACE_MIX] : this.spaceMix) * this.spaceFade;
    if (this.spaceCut) this.spaceFade = Math.max(0, this.spaceFade - count / rate / KILL_SECONDS);
    this.spaceMix = v[SPACE_MIX];
    const spaceTo = this.spaceMix * this.spaceFade;
    if (spaceFrom > 0 || spaceTo > 0) {
      this.space.decay(spaceSeconds(v[SPACE_SIZE]));
      const peak = this.space.process(busL, busR, count, spaceFrom, spaceTo);
      this.tail = peak > 1e-5 ? 0 : this.tail + count;
      ringing = this.tail < 0.25 * rate;
    } else if (this.space.dirty) this.space.clear();
    if (this.spaceCut && this.spaceFade === 0) {
      this.space.clear();
      this.spaceCut = false;
      this.spaceFade = 1;
      ringing = false;
    }

    // A change of the behavior of the filter closes the output for a moment.
    const fade = this.modeFade;
    if (steady !== (t[F_MODE] === FILTER_STEADY)) {
      this.modeFade = Math.max(0, fade - switching);
      if (this.modeFade === 0) this.changeMode(!steady);
    } else if (fade < 1) this.modeFade = Math.min(1, fade + switching);
    const volumeEnd = 10 ** (v[VOLUME] / 20);
    const open = (live > 0 || ringing) && !this.cut;
    const gateEnd = snap ? 1 : approach(this.gate, open ? 1 : 0, count / rate / KILL_SECONDS);
    let volume = (snap ? volumeEnd : this.volume) * (snap ? 1 : this.gate);
    this.volume = volumeEnd;
    this.gate = gateEnd;
    const dVolume = (volumeEnd * gateEnd - volume) / count;
    const { dc } = this;
    for (let i = 0; i < count; i++) {
      const l = busL[i] - this.dcInL + dc * this.dcOutL;
      this.dcInL = busL[i];
      this.dcOutL = l;
      const r = busR[i] - this.dcInR + dc * this.dcOutR;
      this.dcInR = busR[i];
      this.dcOutR = r;
      left[offset + i] = clip(l * volume);
      right[offset + i] = clip(r * volume);
      volume += dVolume;
    }
    if (fade < 1 || this.modeFade < 1) {
      for (let i = 0; i < count; i++) {
        const part = fade + ((this.modeFade - fade) * i) / count;
        left[offset + i] *= part;
        right[offset + i] *= part;
      }
    }
    if (live === 0 && gateEnd === 0) this.rest();
  }

  /** Take the lows out of the movement and put the sub in their place. */
  private join(count: number) {
    const { busL, busR, busSub, rate } = this;
    // As the sub is turned down, the lows of the oscillators come back in its place.
    const share = clamp01(this.nextSub / (0.3 * SUB_GAIN));
    const step = Math.max(10 / rate, STEADY_SPLIT * this.lowest * share);
    if (this.lowest > 0) this.corner = Math.tan(Math.PI * Math.min(0.45, step));
    this.splitL.process(busL, count, this.corner);
    this.splitR.process(busR, count, this.corner);
    for (let i = 0; i < count; i++) {
      busL[i] += busSub[i];
      busR[i] += busSub[i];
    }
  }

  private changeMode(steady: boolean) {
    this.steady = steady;
    this.splitL.reset();
    this.splitR.reset();
    for (const voice of this.voices) voice.ring.fill(0);
  }

  private rest() {
    this.resting = true;
    this.settle = true;
    this.shaperL.reset();
    this.shaperR.reset();
    this.splitL.reset();
    this.splitR.reset();
    this.space.clear();
    this.spaceCut = false;
    this.spaceFade = 1;
    this.tail = 0;
    this.dcInL = this.dcOutL = this.dcInR = this.dcOutR = 0;
  }
}
