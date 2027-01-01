/**
 * Signal model of Kullervo, an analog-style polysynth for large pads, brass swells and ladder
 * basses. It is plain arithmetic on numbers, so the audio worklet and the offline tests run the
 * same code.
 *
 * Published work that the model follows. Both sources give equations and block diagrams; no
 * code is taken from them or from any implementation of them, so no licence text applies.
 *
 * - The low-pass is a ladder of four one-pole stages with feedback around them, solved without
 *   a delay in the loop as in Vadim Zavalishin, "The Art of VA Filter Design" (Native
 *   Instruments, rev. 2.1.2, 2020), chapters 3 and 5. The saturation is applied to the solved
 *   input of the first stage, which the book describes as the cheap way to a nonlinear ladder.
 *   The high-pass is the state variable filter of the same book in its trapezoidal form.
 * - The reverb is the plate of Jon Dattorro, "Effect Design, Part 1: Reverberator and Other
 *   Filters", Journal of the Audio Engineering Society 45(9), 1997: its figure 1 and the delay
 *   lengths and output taps of its table 2, scaled to the sample rate.
 *
 * The band-limited edges of the oscillators, the note queue and the echo are the ones of Otava
 * (`../otava/dsp.ts`), copied so that the folder of an engine stands by itself.
 */
import {
  attackSeconds,
  cutoffHz,
  decaySeconds,
  decibelGain,
  DELAY_BEATS,
  DRIVE_DECIBELS,
  ENV_OCTAVES,
  fadeSeconds,
  glideSeconds,
  highPassHz,
  KULLERVO_PARAMS,
  LFO_BEATS,
  LFO_FILTER_OCTAVES,
  LFO_PULSE_WIDTH,
  lfoHz,
  lfoPitchSemitones,
  MAX_FEEDBACK,
  PLACES,
  resonanceFeedback,
  reverbSeconds,
  unisonCents,
  VELOCITY_OCTAVES,
} from './params.js';

export interface KullervoNote {
  /** Seconds on the clock of the caller */
  start: number;
  end: number;
  pitch: number;
  /** From 0 to 1 */
  velocity: number;
  /** The pitch that the note glides from */
  slideFrom?: number;
}

export type KullervoValues = Readonly<Record<string, number>>;

/** Notes that sound at once before the oldest one gives way */
export const MAX_VOICES = 8;
/** Layers of both oscillators that one note can stack */
export const MAX_UNISON = 4;
/** Cents that the fixed tuning of an oscillator is off at full Drift, each way */
export const DRIFT_TRIM_CENTS = 3;
/** Cents that an oscillator wanders at full Drift, each way */
export const DRIFT_WANDER_CENTS = 5;
/** Octaves that the cutoff of a voice is off at full Drift, each way */
export const DRIFT_CUTOFF_OCTAVES = 0.12;
/** A voice that gave way fades in a slot of its own, so the note that took its place can start. */
const SLOTS = MAX_VOICES + 4;
/** Oscillators of a voice: two for each unison layer */
const UNITS = 2 * MAX_UNISON;
/** Samples between updates of pitch, cutoff and the LFO */
const CHUNK = 16;
const MAX_QUEUE = 4096;
/** Phase steps above this fold the correction of one edge over the next. */
const MAX_STEP = 0.24;
const SEMITONE = Math.LN2 / 12;
const CENT = Math.LN2 / 1200;
/** Where the unison layers sit between the note and the full detune, by the number of layers */
const LAYER_DETUNE = [[0], [-1, 1], [-1, 1, 0.06], [-1, 1, -0.36, 0.4]];
/** Where the layers sit between the centre and the full spread. Oscillator 2 sits opposite. */
const LAYER_PAN = [[1], [1, -1], [1, -1, 0], [1, -1, -0.5, 0.5]];
/** A single note of the first program at full velocity peaks near -12 dBFS with this. */
const OUTPUT_LEVEL = 0.15;
/**
 * The level of one oscillator at the filter. The ladder is linear up to 1, so one or two
 * oscillators pass clean and a full mix or a unison stack leans into the saturation.
 */
const INPUT_LEVEL = 0.4;
/** Makes up for the treble that the smoothing of the oscillator edges takes away */
const TILT = 0.22;
const SMOOTHING_SECONDS = 0.008;
const STEAL_SECONDS = 0.004;
const CUT_SECONDS = 0.003;
const SWITCH_SECONDS = 0.002;
const VELOCITY_SECONDS = 0.002;
const DELAY_SLEW_SECONDS = 0.06;
const MAX_DELAY_SECONDS = 2;
/** Time constant of the wander of an oscillator, and how often it turns to a new aim */
const WANDER_SECONDS = 0.35;
const WANDER_TURN_SECONDS = 0.2;
const WANDER_TURN_SPAN = 0.5;
/** Output below this for longer than the effects run counts as silence, about -90 dBFS. */
const QUIET = 3e-5;
/** The tank of the reverb has passed its taps once it has been quiet for this long. */
const REVERB_QUIET_SECONDS = 1;
const CLIP_KNEE = 0.7;
/** White noise at full scale is much louder than a saw of the same peak. */
const NOISE_LEVEL = 0.6;

const ATTACK = 0;
const DECAY = 1;
const RELEASE = 2;
/** The attack aims above the top so that it arrives, and the other stages below their end. */
const ATTACK_TARGET = 1.3;
const ENV_FLOOR = 0.001;

// The numbers of a voice that change in every block. They sit in an array, because a number
// that is stored in a field of an object is put on the heap again each time.
/** The pitch that sounds, which glides to the pitch of the note */
const PITCH = 0;
/** Samples until the wander of the oscillators turns */
const TURN = 1;
/** Where the level is on its way to what the velocity makes of it */
const GAIN = 2;
const AMP = 3;
/** Falls to zero in a voice that gave way */
const FADE = 4;
const FILTER_ENV = 5;
/** Tangent of the cutoff, negative until the first block has set it */
const TANGENT = 6;
/** Phase of the sub oscillator */
const SUB_PHASE = 7;
/** What the velocity makes of the level and of the cutoff, in octaves */
const VELOCITY = 8;
const CUTOFF_OFFSET = 9;
/** How far the filter of this voice is off, from -1 to 1 */
const CUTOFF_TRIM = 10;
/** Semitones a sample of a glide */
const GLIDE_STEP = 11;
const LIVE = 12;

// The numbers that a block of every voice shares
const LFO_PHASE = 0;
/** The value of the random steps of the LFO */
const LFO_HOLD = 1;
/** What the LFO adds to the pitch and to the cutoff at its full depth for a voice */
const LFO_SEMITONES = 2;
const LFO_OCTAVES = 3;
/** Samples in which a voice fades the LFO in */
const FADE_SAMPLES = 4;
const CUTOFF_OCTAVES = 5;
const OSC2_SEMITONES = 6;
const TRANSPOSE = 7;
/** How far an envelope moves towards its aim in a sample, by stage, for the level and the filter */
const AMP_RATES = 8;
const FILTER_RATES = 11;
const STEAL_STEP = 14;
const VELOCITY_SLEW = 15;
/** Falls to zero while a switch of the sound changes */
const DIP = 16;
const DIP_STEP = 17;
const SHARED = 18;

// What the curves of the panel make of the controls
const LFO_HZ = 0;
const VIBRATO_SEMITONES = 1;
const UNISON_CENTS = 2;
const LADDER_FEEDBACK = 3;
const DRIVE_GAIN = 4;
const HIGH_PASS_TANGENT = 5;
const LEVEL_GAIN = 6;
const REVERB_DECAY = 7;
const CURVES = 8;

const SAW = 0;
const PULSE = 1;
const TRIANGLE = 2;
const MONO = 1;
const LEGATO = 2;

// Gains that run in a straight line through a block, so that a turned knob does not buzz.
// The first sixteen are the left and the right gain of each oscillator.
const UNIT_LEFT = 0;
const UNIT_RIGHT = UNITS;
const WIDTH1 = 2 * UNITS;
const WIDTH2 = WIDTH1 + 1;
const SUB = WIDTH1 + 2;
const NOISE = WIDTH1 + 3;
const FEEDBACK = WIDTH1 + 4;
const DRIVE = WIDTH1 + 5;
const POST = WIDTH1 + 6;
const HIGH_PASS = WIDTH1 + 7;
const LEVEL = WIDTH1 + 8;
const RAMPS = WIDTH1 + 9;

/** Places of the controls in the arrays of the synth */
const K = PLACES;
/** The knobs that move smoothly to where they were turned */
const SMOOTHED = [
  K.osc2Fine,
  K.pulseWidth,
  K.spread,
  K.balance,
  K.sub,
  K.noise,
  K.level,
  K.cutoff,
  K.resonance,
  K.drive,
  K.highPass,
  K.keyFollow,
  K.envDepth,
  K.fSustain,
  K.aSustain,
  K.lfoPitch,
  K.lfoPw,
  K.lfoFilter,
  K.detune,
  K.drift,
  K.ensemble,
  K.delayFeedback,
  K.delayMix,
  K.reverb,
  K.reverbTime,
];

/*
 * Band-limited edges. A step in a waveform is replaced with the integral of a cubic B-spline,
 * which spreads it over four samples. With `t` the distance from the step in samples, the
 * difference between that and the ideal step is
 *
 *   after the step:   t (2/3 + t² (t/8 - 1/3)) - 1/2   for t < 1,   -(2 - t)⁴ / 24   up to 2
 *   before the step:  1/2 + t (2/3 - t² (1/3 + t/8))   for t ≥ -1,   (t + 2)⁴ / 24   down to -2
 *
 * and for a corner, where the slope changes by one a sample, with a = |t|
 *
 *   a² (1/3 + a² (a/40 - 1/12)) - a/2 + 7/30   for a < 1,   (2 - a)⁵ / 120   up to 2.
 *
 * The oscillator loops below write these out in place. A call would be shorter to read, but
 * where the compiler does not take a small function into the loop, every number that goes into
 * it and comes out of it is put on the heap, and the audio thread should not feed the garbage
 * collector.
 */

/** Move a control towards where it was turned. */
function approach(value: number, target: number, slew: number) {
  const next = value + slew * (target - value);
  // Arriving keeps the difference from shrinking into numbers that are slow to compute.
  return Math.abs(target - next) < 1e-9 ? target : next;
}

/** Xorshift, so that a render repeats exactly */
function scramble(state: number) {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return state | 0;
}

/** Leaves the level alone up to the knee and bends what is above it under full scale */
function clip(x: number) {
  const a = x < 0 ? -x : x;
  if (a <= CLIP_KNEE) return x;
  const y = CLIP_KNEE + (1 - CLIP_KNEE) * Math.tanh((a - CLIP_KNEE) / (1 - CLIP_KNEE));
  return x < 0 ? -y : y;
}

class Voice {
  active = false;
  gate = false;
  /** Gave way to a newer note and fades out */
  fading = false;
  /** Order of the note-ons, for finding the oldest */
  born = 0;
  start = 0;
  end = 0;
  /** The pitch of the note */
  key = 60;
  glideLeft = 0;
  readonly live = new Float64Array(LIVE);
  /** Phases of the oscillators, two for each unison layer */
  readonly phase = new Float64Array(UNITS);
  noise = 1;
  /**
   * How far each oscillator of this voice is off, from -1 to 1. That and the trim of its filter
   * are fixed for the life of the synth, as the trimmers of a voice board are.
   */
  readonly trim = new Float64Array(UNITS);
  /** Where each oscillator has wandered and where it is heading */
  readonly wander = new Float64Array(UNITS);
  readonly heading = new Float64Array(UNITS);
  /** Samples since the note started, for the fade-in of the LFO */
  age = 0;
  stage = RELEASE;
  filterStage = RELEASE;
  /** Four stages of the ladder and two states of the high-pass, for each side */
  readonly left = new Float64Array(6);
  readonly right = new Float64Array(6);

  resetFilter() {
    this.left.fill(0);
    this.right.fill(0);
    this.live[TANGENT] = -1;
  }
}

/**
 * The three kinds of chorus, a row each: the delay in seconds, the rate in hertz and the depth
 * in seconds of the slow and of the fast sweep, the level of the wet side at the full amount,
 * how much the dry side gives way to it, and whether three lines sound.
 */
const ENSEMBLES = Float64Array.of(
  ...[0.006, 0.5, 0.0016, 0, 0, 0.9, 0, 0],
  ...[0.006, 0.85, 0.0019, 0, 0, 0.9, 0, 0],
  ...[0.005, 0.63, 0.0011, 6.1, 0.00011, 1.25, 0.55, 1],
);
const ENSEMBLE_ROW = 8;
const ENSEMBLE_FADE_SECONDS = 0.01;

/**
 * Swept delay lines. I and II are two lines that move in opposite directions, one for each
 * side. Ens is three lines a third of a cycle apart, each moved by a slow and a fast sweep at
 * once, as in the string machines of the 1970s.
 */
class Ensemble {
  private readonly first: Float64Array;
  private readonly second: Float64Array;
  private readonly third: Float64Array;
  private readonly mask: number;
  private write = 0;
  /** Phases of the slow and the fast sweep, the fade for a change of kind, then the three lines */
  private readonly state = new Float64Array(6);
  private readonly slope = new Float64Array(3);
  /** The kind that sounds, or -1 before the first block */
  private type = -1;

  constructor(private readonly rate: number) {
    const size = 2 ** Math.ceil(Math.log2(0.03 * rate));
    this.first = new Float64Array(size);
    this.second = new Float64Array(size);
    this.third = new Float64Array(size);
    this.mask = size - 1;
    this.state[2] = 1;
  }

  reset() {
    this.first.fill(0);
    this.second.fill(0);
    this.third.fill(0);
    this.state.fill(0);
    this.state[2] = 1;
    this.type = -1;
  }

  /** `wanted` is the kind of chorus. The amount comes first in `gains`. */
  process(l: Float64Array, r: Float64Array, length: number, gains: Float64Array, wanted: number) {
    const { first, second, third, mask, rate, state, slope } = this;
    const amount = gains[0];
    let jump = false;
    if (this.type < 0) {
      this.type = wanted;
      jump = true;
    } else if (wanted !== this.type) {
      // The lines of another kind sit elsewhere, so the wet side dips while they move.
      state[2] -= length / (ENSEMBLE_FADE_SECONDS * rate);
      if (state[2] <= 0) {
        state[2] = 0;
        this.type = wanted;
        jump = true;
      }
    } else if (state[2] < 1) {
      state[2] = Math.min(1, state[2] + length / (ENSEMBLE_FADE_SECONDS * rate));
    }
    const row = ENSEMBLE_ROW * Math.min(2, Math.max(0, this.type));
    const three = ENSEMBLES[row + 7] > 0;
    state[0] += (length * ENSEMBLES[row + 1]) / rate;
    state[0] -= Math.floor(state[0]);
    state[1] += (length * ENSEMBLES[row + 3]) / rate;
    state[1] -= Math.floor(state[1]);
    for (let n = 0; n < 3; n++) {
      const offset = three ? n / 3 : n / 2;
      const target =
        rate *
        (ENSEMBLES[row] +
          ENSEMBLES[row + 2] * Math.sin(2 * Math.PI * (state[0] + offset)) +
          ENSEMBLES[row + 4] * Math.sin(2 * Math.PI * (state[1] + offset)));
      if (jump) state[3 + n] = target;
      slope[n] = (target - state[3 + n]) / length;
    }
    const wet = ENSEMBLES[row + 5] * amount * state[2];
    const dry = 1 - ENSEMBLES[row + 6] * amount * state[2];
    const norm = 1 / Math.sqrt(dry * dry + wet * wet);
    const dryGain = dry * norm;
    const sideGain = wet * norm * (three ? 0.8 : 1);
    const centreGain = three ? wet * norm * 0.6 : 0;
    const slope0 = slope[0];
    const slope1 = slope[1];
    const slope2 = slope[2];
    let sweep0 = state[3];
    let sweep1 = state[4];
    let sweep2 = state[5];
    let { write } = this;
    for (let i = 0; i < length; i++) {
      sweep0 += slope0;
      sweep1 += slope1;
      sweep2 += slope2;
      const inLeft = l[i];
      const inRight = r[i];
      first[write] = inLeft;
      second[write] = inRight;
      third[write] = 0.5 * (inLeft + inRight);
      let at = write - sweep0;
      let index = Math.floor(at);
      let part = at - index;
      let a = first[index & mask];
      const wetLeft = a + part * (first[(index + 1) & mask] - a);
      at = write - sweep1;
      index = Math.floor(at);
      part = at - index;
      a = second[index & mask];
      const wetRight = a + part * (second[(index + 1) & mask] - a);
      at = write - sweep2;
      index = Math.floor(at);
      part = at - index;
      a = third[index & mask];
      const centre = centreGain * (a + part * (third[(index + 1) & mask] - a));
      l[i] = dryGain * inLeft + sideGain * wetLeft + centre;
      r[i] = dryGain * inRight + sideGain * wetRight + centre;
      write = (write + 1) & mask;
    }
    this.write = write;
    state[3] = sweep0;
    state[4] = sweep1;
    state[5] = sweep2;
  }
}

/** Echoes that alternate between the sides and lose treble and bass on the way */
class Echo {
  private readonly left: Float64Array;
  private readonly right: Float64Array;
  private readonly mask: number;
  private write = 0;
  /**
   * The delay as it sounds, in samples, the low-passes of both sides and the bass cut, then how
   * fast the delay follows a change and the coefficients of the low-pass and the bass cut
   */
  private readonly state = new Float64Array(7);

  constructor(rate: number) {
    const size = 2 ** Math.ceil(Math.log2(MAX_DELAY_SECONDS * rate + 4));
    this.left = new Float64Array(size);
    this.right = new Float64Array(size);
    this.mask = size - 1;
    this.state[4] = 1 - Math.exp(-1 / (DELAY_SLEW_SECONDS * rate));
    this.state[5] = 1 - Math.exp((-2 * Math.PI * 4500) / rate);
    this.state[6] = 1 - Math.exp((-2 * Math.PI * 140) / rate);
  }

  reset() {
    this.left.fill(0);
    this.right.fill(0);
    this.state.fill(0, 0, 4);
  }

  /** The gains come in `gains`: the mix, the feedback and the delay in samples. */
  process(l: Float64Array, r: Float64Array, length: number, gains: Float64Array) {
    const { left, right, mask, state } = this;
    const slew = state[4];
    const damping = state[5];
    const rumble = state[6];
    const mix = gains[0];
    const feedback = gains[1];
    const samples = gains[2];
    // The first echo comes at the set time. Only a change while echoes run bends their pitch.
    let time = state[0] || samples;
    let lowLeft = state[1];
    let lowRight = state[2];
    let bass = state[3];
    let { write } = this;
    for (let i = 0; i < length; i++) {
      time += slew * (samples - time);
      const at = write - time;
      const index = Math.floor(at);
      const part = at - index;
      const a = left[index & mask];
      const outLeft = a + part * (left[(index + 1) & mask] - a);
      const b = right[index & mask];
      const outRight = b + part * (right[(index + 1) & mask] - b);
      lowLeft += damping * (outRight - lowLeft);
      bass += rumble * (lowLeft - bass);
      lowRight += damping * (outLeft - lowRight);
      left[write] = 0.5 * (l[i] + r[i]) + feedback * (lowLeft - bass);
      right[write] = feedback * lowRight;
      l[i] += mix * outLeft;
      r[i] += mix * outRight;
      write = (write + 1) & mask;
    }
    this.write = write;
    state[0] = time;
    state[1] = lowLeft;
    state[2] = lowRight;
    state[3] = bass;
  }
}

/** A delay line that shares its clock with the others of the reverb */
function line(length: number) {
  return new Float64Array(2 ** Math.ceil(Math.log2(length + 1)));
}

/** The sample rate that the lengths of the plate are given for */
const PLATE_RATE = 29_761;
/** Seconds around the tank, which the level passes four times the decay gain in */
const PLATE_LOOP_SECONDS = 0.725;
const PLATE_EXCURSION = 12;
const PLATE_WET = 0.6;
const PRE_DELAY_SECONDS = 0.012;

/**
 * A plate reverb after Dattorro: four all-pass diffusers into a tank of two halves that feed
 * each other. Each half is a swept all-pass, a delay, a low-pass, another all-pass and another
 * delay. The two sides of the output are sums of taps along the tank.
 *
 * Every line is a ring whose size is a power of two, and all of them are written at the same
 * clock, so a sample that is `n` samples old sits `n` places behind the clock in its ring.
 */
class Reverb {
  private readonly pre: Float64Array;
  private readonly in1: Float64Array;
  private readonly in2: Float64Array;
  private readonly in3: Float64Array;
  private readonly in4: Float64Array;
  private readonly sweptA: Float64Array;
  private readonly delayA: Float64Array;
  private readonly allpassB: Float64Array;
  private readonly delayB: Float64Array;
  private readonly sweptC: Float64Array;
  private readonly delayC: Float64Array;
  private readonly allpassD: Float64Array;
  private readonly delayD: Float64Array;
  /** Samples of each line, in the order of the fields above */
  private readonly lengths: number[];
  private readonly taps: number[];
  private clock = 0;
  /**
   * The low cut and the low-pass of the input, the low-passes of the two halves, the phase and
   * the place of the sweep of each half, then the coefficients of the low cut, the input
   * low-pass and the low-passes of the tank and the depth of the sweep in samples
   */
  private readonly state = new Float64Array(12);

  constructor(private readonly rate: number) {
    const scale = rate / PLATE_RATE;
    const samples = (count: number) => Math.max(1, Math.round(count * scale));
    this.state[11] = PLATE_EXCURSION * scale;
    const spare = Math.ceil(PLATE_EXCURSION * scale) + 3;
    this.lengths = [
      Math.max(1, Math.round(PRE_DELAY_SECONDS * rate)),
      ...[142, 107, 379, 277, 672, 4453, 1800, 3720, 908, 4217, 2656, 3163].map(samples),
    ];
    const [pre, in1, in2, in3, in4, a, da, b, db, c, dc, d, dd] = this.lengths;
    this.pre = line(pre);
    this.in1 = line(in1);
    this.in2 = line(in2);
    this.in3 = line(in3);
    this.in4 = line(in4);
    this.sweptA = line(a + spare);
    this.delayA = line(da);
    this.allpassB = line(b);
    this.delayB = line(db);
    this.sweptC = line(c + spare);
    this.delayC = line(dc);
    this.allpassD = line(d);
    this.delayD = line(dd);
    this.taps = [266, 2974, 1913, 1996, 1990, 187, 1066, 353, 3627, 1228, 2673, 2111, 335, 121].map(
      samples,
    );
    this.state[8] = 1 - Math.exp((-2 * Math.PI * 120) / rate);
    this.state[9] = 1 - Math.exp((-2 * Math.PI * 9000) / rate);
    this.state[10] = 1 - Math.exp((-2 * Math.PI * 4800) / rate);
    this.state[6] = 0.25;
  }

  reset() {
    const { pre, in1, in2, in3, in4, sweptA, delayA, allpassB, delayB } = this;
    const { sweptC, delayC, allpassD, delayD } = this;
    for (const ring of [pre, in1, in2, in3, in4, sweptA, delayA, allpassB, delayB]) ring.fill(0);
    for (const ring of [sweptC, delayC, allpassD, delayD]) ring.fill(0);
    this.state.fill(0, 0, 8);
    this.state[6] = 0.25;
    this.clock = 0;
  }

  /**
   * Add the reverb of both sides to them. The gains come in `gains`: the wet level, then the
   * decay, which the level passes at four places around the tank.
   */
  process(l: Float64Array, r: Float64Array, length: number, gains: Float64Array) {
    const { pre, in1, in2, in3, in4, sweptA, delayA, allpassB, delayB } = this;
    const { sweptC, delayC, allpassD, delayD } = this;
    const { taps, lengths, rate, state } = this;
    const lowCut = state[8];
    const bandwidth = state[9];
    const damping = state[10];
    const excursion = state[11];
    const preMask = pre.length - 1;
    const in1Mask = in1.length - 1;
    const in2Mask = in2.length - 1;
    const in3Mask = in3.length - 1;
    const in4Mask = in4.length - 1;
    const sweptAMask = sweptA.length - 1;
    const delayAMask = delayA.length - 1;
    const allpassBMask = allpassB.length - 1;
    const delayBMask = delayB.length - 1;
    const sweptCMask = sweptC.length - 1;
    const delayCMask = delayC.length - 1;
    const allpassDMask = allpassD.length - 1;
    const delayDMask = delayD.length - 1;
    const preLength = lengths[0];
    const in1Length = lengths[1];
    const in2Length = lengths[2];
    const in3Length = lengths[3];
    const in4Length = lengths[4];
    const sweptALength = lengths[5];
    const delayALength = lengths[6];
    const allpassBLength = lengths[7];
    const delayBLength = lengths[8];
    const sweptCLength = lengths[9];
    const delayCLength = lengths[10];
    const allpassDLength = lengths[11];
    const delayDLength = lengths[12];
    const tap0 = taps[0];
    const tap1 = taps[1];
    const tap2 = taps[2];
    const tap3 = taps[3];
    const tap4 = taps[4];
    const tap5 = taps[5];
    const tap6 = taps[6];
    const tap7 = taps[7];
    const tap8 = taps[8];
    const tap9 = taps[9];
    const tap10 = taps[10];
    const tap11 = taps[11];
    const tap12 = taps[12];
    const tap13 = taps[13];
    const wet = PLATE_WET * gains[0];
    const decay = gains[1];
    state[4] += (length * 0.5) / rate;
    state[4] -= Math.floor(state[4]);
    state[6] += (length * 0.31) / rate;
    state[6] -= Math.floor(state[6]);
    const slopeA = (excursion * Math.sin(2 * Math.PI * state[4]) - state[5]) / length;
    const slopeC = (excursion * Math.sin(2 * Math.PI * state[6]) - state[7]) / length;
    const diffusion = Math.min(0.5, Math.max(0.25, decay + 0.15));
    let w = this.clock;
    let low = state[0];
    let band = state[1];
    let dampA = state[2];
    let dampC = state[3];
    let sweepA = state[5];
    let sweepC = state[7];
    for (let i = 0; i < length; i++) {
      // Input: without the bass, late by the pre-delay, without the top, then diffused
      const dry = 0.5 * (l[i] + r[i]);
      low += lowCut * (dry - low);
      pre[w & preMask] = dry - low;
      band += bandwidth * (pre[(w - preLength) & preMask] - band);
      let d = in1[(w - in1Length) & in1Mask];
      let v = band - 0.75 * d;
      in1[w & in1Mask] = v;
      let x = d + 0.75 * v;
      d = in2[(w - in2Length) & in2Mask];
      v = x - 0.75 * d;
      in2[w & in2Mask] = v;
      x = d + 0.75 * v;
      d = in3[(w - in3Length) & in3Mask];
      v = x - 0.625 * d;
      in3[w & in3Mask] = v;
      x = d + 0.625 * v;
      d = in4[(w - in4Length) & in4Mask];
      v = x - 0.625 * d;
      in4[w & in4Mask] = v;
      x = d + 0.625 * v;

      // The output is read before the tank moves on.
      const outLeft =
        delayC[(w - tap0) & delayCMask] +
        delayC[(w - tap1) & delayCMask] -
        allpassD[(w - tap2) & allpassDMask] +
        delayD[(w - tap3) & delayDMask] -
        delayA[(w - tap4) & delayAMask] -
        allpassB[(w - tap5) & allpassBMask] -
        delayB[(w - tap6) & delayBMask];
      const outRight =
        delayA[(w - tap7) & delayAMask] +
        delayA[(w - tap8) & delayAMask] -
        allpassB[(w - tap9) & allpassBMask] +
        delayB[(w - tap10) & delayBMask] -
        delayC[(w - tap11) & delayCMask] -
        allpassD[(w - tap12) & allpassDMask] -
        delayD[(w - tap13) & delayDMask];
      const endLeft = delayB[(w - delayBLength) & delayBMask];
      const endRight = delayD[(w - delayDLength) & delayDMask];

      // One half of the tank
      sweepA += slopeA;
      let at = w - sweptALength - sweepA;
      let whole = Math.floor(at);
      d = sweptA[whole & sweptAMask];
      d += (at - whole) * (sweptA[(whole + 1) & sweptAMask] - d);
      v = x + decay * endRight + 0.7 * d;
      sweptA[w & sweptAMask] = v;
      dampA += damping * (delayA[(w - delayALength) & delayAMask] - dampA);
      delayA[w & delayAMask] = d - 0.7 * v;
      d = allpassB[(w - allpassBLength) & allpassBMask];
      v = decay * dampA - diffusion * d;
      allpassB[w & allpassBMask] = v;
      delayB[w & delayBMask] = d + diffusion * v;

      // The other half
      sweepC += slopeC;
      at = w - sweptCLength - sweepC;
      whole = Math.floor(at);
      d = sweptC[whole & sweptCMask];
      d += (at - whole) * (sweptC[(whole + 1) & sweptCMask] - d);
      v = x + decay * endLeft + 0.7 * d;
      sweptC[w & sweptCMask] = v;
      dampC += damping * (delayC[(w - delayCLength) & delayCMask] - dampC);
      delayC[w & delayCMask] = d - 0.7 * v;
      d = allpassD[(w - allpassDLength) & allpassDMask];
      v = decay * dampC - diffusion * d;
      allpassD[w & allpassDMask] = v;
      delayD[w & delayDMask] = d + diffusion * v;

      l[i] += wet * outLeft;
      r[i] += wet * outRight;
      w = (w + 1) & 0xfffff;
    }
    this.clock = w;
    state[0] = low;
    state[1] = band;
    state[2] = dampA;
    state[3] = dampC;
    state[5] = sweepA;
    state[7] = sweepC;
  }
}

export class Kullervo {
  /*
   * Every number that a block reads or writes sits in an array of numbers, not in a field of an
   * object. A field keeps its number on the heap, and each store, and each load that the
   * compiler has not taken into the loop, puts a new one there. An audio thread that does that
   * tens of thousands of times a second keeps the garbage collector busy.
   */
  /** Where the controls were turned to, and where the knobs are on their way there */
  private readonly target = Float64Array.from(KULLERVO_PARAMS, ({ initial }) => initial);
  private readonly smooth = new Float64Array(KULLERVO_PARAMS.length);
  private queue: KullervoNote[] = [];
  private readonly voices = Array.from({ length: SLOTS }, () => new Voice());
  private born = 0;
  /** The slot that the next note looks at first, so that notes take the voices in turn */
  private next = 0;
  private seed = 0x4b756c6c;
  /** Samples rendered. Blocks end on a grid of it, whatever sizes the caller asks for. */
  private clock = 0;
  /** No voice sounds and the effects have run out */
  private asleep = true;
  private quiet = 0;
  /** Samples left of the fade that `silence` started */
  private cut = 0;
  private readonly cutSamples: number;

  // The switches as they sound. They follow `values` once the voices have dipped.
  private osc1Wave = 0;
  private osc2Wave = 0;
  private unison = 1;
  private dipping = 0;

  private readonly shared = new Float64Array(SHARED);
  /** What the curves make of the controls, and the positions that they were worked out for */
  private readonly curve = new Float64Array(CURVES);
  private readonly seen = new Float64Array(CURVES + 2).fill(Number.NaN);

  // What a block of every voice shares
  /** Where each gain is at the end of the block, where it started and its step a sample */
  private readonly aim = new Float64Array(RAMPS);
  private readonly now = new Float64Array(RAMPS);
  private readonly from = new Float64Array(RAMPS);
  private readonly stride = new Float64Array(RAMPS);
  /** The first block after a rest starts where the controls are. */
  private rested = true;
  /** Whether any oscillator sits off the centre, so that the two sides differ */
  private stereo = false;
  private highPassed = false;
  private readonly layerCents = new Float64Array(MAX_UNISON);
  /** The phase step of each oscillator of the voice that is being rendered, then of its sub */
  private readonly steps = new Float64Array(UNITS + 1);
  /** What a block hands to an effect: numbers in an array are not put on the heap */
  private readonly gains = new Float64Array(3);

  private readonly slew: Float64Array;
  private readonly wanderSlew: Float64Array;
  /** The two sides of a voice before and after its filters, and its level */
  private readonly a = new Float64Array(CHUNK);
  private readonly b = new Float64Array(CHUNK);
  private readonly e = new Float64Array(CHUNK);
  /** By sample: the feedback and the drive of the ladder and the high-pass, for every voice */
  private readonly feedback = new Float64Array(CHUNK);
  private readonly driven = new Float64Array(CHUNK);
  private readonly high1 = new Float64Array(CHUNK);
  private readonly high2 = new Float64Array(CHUNK);
  private readonly high3 = new Float64Array(CHUNK);
  /** By sample: the gain of a stage of the ladder and the solved loop, for one voice */
  private readonly stage = new Float64Array(CHUNK);
  private readonly solved = new Float64Array(CHUNK);
  private readonly busLeft = new Float64Array(CHUNK);
  private readonly busRight = new Float64Array(CHUNK);
  /** The two samples before the block, of each side */
  private readonly tilt = new Float64Array(4);
  private readonly ensemble: Ensemble;
  private readonly echo: Echo;
  private readonly reverb: Reverb;
  private reverbRests = true;

  private readonly bpm: number;

  constructor(
    private readonly rate: number,
    bpm = 120,
    values: KullervoValues = {},
  ) {
    this.bpm = bpm > 0 && Number.isFinite(bpm) ? bpm : 120;
    this.set(values);
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.shared[DIP] = 1;
    this.shared[DIP_STEP] = 1 / (SWITCH_SECONDS * rate);
    this.shared[STEAL_STEP] = 1 / (STEAL_SECONDS * rate);
    this.shared[VELOCITY_SLEW] = 1 - Math.exp(-1 / (VELOCITY_SECONDS * rate));
    const table = (seconds: number) =>
      Float64Array.from({ length: CHUNK + 1 }, (_, n) => 1 - Math.exp(-n / (seconds * rate)));
    this.slew = table(SMOOTHING_SECONDS);
    this.wanderSlew = table(WANDER_SECONDS);
    this.ensemble = new Ensemble(rate);
    this.echo = new Echo(rate);
    this.reverb = new Reverb(rate);
    // Every voice is a little off in its own way, the same way in every render.
    for (const voice of this.voices) {
      for (let k = 0; k < UNITS; k++) voice.trim[k] = 2 * this.random() - 1;
      voice.live[CUTOFF_TRIM] = 2 * this.random() - 1;
    }
    this.envelopes();
  }

  /** Turn the controls. Knobs move smoothly, and switches of the sound wait for a short dip. */
  set(values: KullervoValues) {
    for (const [id, value] of Object.entries(values)) {
      if (Object.hasOwn(K, id) && Number.isFinite(value)) this.target[K[id]] = value;
    }
    this.envelopes();
  }

  turn(id: string, value: number) {
    this.set({ [id]: value });
  }

  /** Add notes. A note that already sounds only takes its new end. */
  add(notes: readonly KullervoNote[]) {
    next: for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      for (const voice of this.voices) {
        if (voice.gate && voice.key === note.pitch && Math.abs(voice.start - note.start) < 1e-4) {
          voice.end = note.end;
          continue next;
        }
      }
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0 && this.queue[index - 1].start > note.start) index--;
      this.queue.splice(index, 0, note);
    }
  }

  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear() {
    this.queue = [];
  }

  /** Forget every note and fade everything that sounds, the effects too, in a few milliseconds. */
  silence() {
    this.queue = [];
    if (!this.asleep && !this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits, the tails of the effects included */
  get finished() {
    return this.asleep && !this.queue.length;
  }

  /** How many notes sound, without the ones that fade after giving way */
  get sounding() {
    let count = 0;
    for (const voice of this.voices) if (voice.active && !voice.fading) count++;
    return count;
  }

  private envelopes() {
    const { target, rate } = this;
    // The attack arrives in its time. Decay and release cover 95% of the way in theirs.
    const rise = (id: string) =>
      1 -
      Math.exp(
        -Math.log(ATTACK_TARGET / (ATTACK_TARGET - 1)) / (attackSeconds(target[K[id]]) * rate),
      );
    const fall = (id: string) => 1 - Math.exp(-3 / (decaySeconds(target[K[id]]) * rate));
    const { shared } = this;
    shared[AMP_RATES + ATTACK] = rise('aAttack');
    shared[AMP_RATES + DECAY] = fall('aDecay');
    shared[AMP_RATES + RELEASE] = fall('aRelease');
    shared[FILTER_RATES + ATTACK] = rise('fAttack');
    shared[FILTER_RATES + DECAY] = fall('fDecay');
    shared[FILTER_RATES + RELEASE] = fall('fRelease');
  }

  /**
   * Work the curves of the panel out again for the controls that moved. Each is a call with a
   * number, which a block should not make sixty times a second for knobs that stand still.
   */
  private curves() {
    const { target, smooth, curve, seen, shared, rate } = this;
    let x = target[K.lfoRate];
    if (x !== seen[LFO_HZ]) curve[LFO_HZ] = lfoHz((seen[LFO_HZ] = x));
    x = smooth[K.lfoPitch];
    if (x !== seen[VIBRATO_SEMITONES]) {
      curve[VIBRATO_SEMITONES] = lfoPitchSemitones((seen[VIBRATO_SEMITONES] = x));
    }
    x = smooth[K.detune];
    if (x !== seen[UNISON_CENTS]) curve[UNISON_CENTS] = unisonCents((seen[UNISON_CENTS] = x));
    x = smooth[K.resonance];
    if (x !== seen[LADDER_FEEDBACK]) {
      curve[LADDER_FEEDBACK] = resonanceFeedback((seen[LADDER_FEEDBACK] = x));
    }
    x = smooth[K.drive];
    if (x !== seen[DRIVE_GAIN]) {
      curve[DRIVE_GAIN] = decibelGain(DRIVE_DECIBELS * (seen[DRIVE_GAIN] = x));
    }
    x = smooth[K.highPass];
    if (x !== seen[HIGH_PASS_TANGENT]) {
      seen[HIGH_PASS_TANGENT] = x;
      curve[HIGH_PASS_TANGENT] = Math.tan((Math.PI * Math.min(0.4 * rate, highPassHz(x))) / rate);
    }
    x = smooth[K.level];
    if (x !== seen[LEVEL_GAIN]) {
      curve[LEVEL_GAIN] = OUTPUT_LEVEL * decibelGain((seen[LEVEL_GAIN] = x));
    }
    x = smooth[K.reverbTime];
    if (x !== seen[REVERB_DECAY]) {
      seen[REVERB_DECAY] = x;
      // The level falls by 60 dB in the reverb time, and it passes this gain four times a loop.
      curve[REVERB_DECAY] = 10 ** ((-0.75 * PLATE_LOOP_SECONDS) / reverbSeconds(x));
    }
    x = target[K.lfoFade];
    if (x !== seen[CURVES]) shared[FADE_SAMPLES] = fadeSeconds((seen[CURVES] = x)) * rate;
    x = smooth[K.cutoff];
    if (x !== seen[CURVES + 1]) {
      shared[CUTOFF_OCTAVES] = Math.log2(cutoffHz((seen[CURVES + 1] = x)) / 20);
    }
  }

  private random() {
    this.seed = scramble(this.seed);
    return (this.seed >>> 0) / 4294967296;
  }

  private unisonWanted() {
    return Math.min(MAX_UNISON, Math.max(1, Math.round(this.target[K.unison])));
  }

  /** Whether a switch of the sound was turned. A change of these would click at once. */
  private switched() {
    const { target } = this;
    return (
      this.osc1Wave !== Math.round(target[K.osc1Wave]) ||
      this.osc2Wave !== Math.round(target[K.osc2Wave]) ||
      this.unison !== this.unisonWanted()
    );
  }

  private applySwitches() {
    this.osc1Wave = Math.round(this.target[K.osc1Wave]);
    this.osc2Wave = Math.round(this.target[K.osc2Wave]);
    this.unison = this.unisonWanted();
  }

  private wake() {
    this.asleep = false;
    this.quiet = 0;
    // Nothing sounds, so the controls can jump to where they were turned.
    this.smooth.set(this.target);
    this.applySwitches();
    this.shared[DIP] = 1;
    this.dipping = 0;
    this.rested = true;
  }

  private sleep() {
    this.asleep = true;
    this.cut = 0;
    for (const voice of this.voices) {
      voice.active = voice.gate = voice.fading = false;
    }
    this.ensemble.reset();
    this.echo.reset();
    this.reverb.reset();
    this.reverbRests = true;
    this.tilt.fill(0);
  }

  private strike(note: KullervoNote) {
    if (this.asleep) this.wake();
    const { target, voices } = this;
    const mode = Math.round(target[K.voiceMode]);
    let voice = voices[0];
    if (mode === MONO || mode === LEGATO) {
      for (let i = 1; i < SLOTS; i++) if (voices[i].active) voices[i].fading = true;
      // A voice that fades cannot be played again, so it gives its slot to the note at once.
      if (voice.fading) voice.active = voice.fading = false;
    } else {
      let sounding = 0;
      let oldest: Voice | undefined;
      let free: Voice | undefined;
      let faintest: Voice | undefined;
      let slot = 0;
      for (let i = 0; i < SLOTS; i++) {
        const index = (this.next + i) % SLOTS;
        const candidate = voices[index];
        if (!candidate.active) {
          if (!free) slot = index;
          free ??= candidate;
        } else if (candidate.fading) {
          if (!faintest || candidate.live[FADE] < faintest.live[FADE]) faintest = candidate;
        } else {
          sounding++;
          if (!oldest || candidate.born < oldest.born) oldest = candidate;
        }
      }
      if (sounding >= MAX_VOICES && oldest) oldest.fading = true;
      voice = free ?? faintest ?? voice;
      if (free) this.next = (slot + 1) % SLOTS;
      else voice.active = false;
    }

    const sounded = voice.active;
    const slide = note.slideFrom !== undefined && Number.isFinite(note.slideFrom);
    if (!sounded) {
      voice.resetFilter();
      voice.live[AMP] = 0;
      voice.live[FILTER_ENV] = 0;
      // The oscillators run free, so every note meets them at other phases.
      for (let k = 0; k < UNITS; k++) voice.phase[k] = this.random();
      voice.live[SUB_PHASE] = this.random();
      // Every state of the generator lies on one cycle. The multiplication puts the noise of this
      // voice at a far place on it, so that two voices never play the same noise a moment apart.
      voice.noise = Math.imul(this.seed, 0x9e3779b1) || 1;
      voice.live[TURN] = 0;
    }
    voice.active = voice.gate = true;
    voice.fading = false;
    voice.live[FADE] = 1;
    voice.born = ++this.born;
    voice.start = note.start;
    voice.end = note.end;
    voice.key = note.pitch;
    const glide = Math.round(glideSeconds(target[K.glide]) * this.rate);
    if (slide && glide > 0) {
      // A sounding voice glides from where it is, which may be the middle of another glide.
      if (!sounded) voice.live[PITCH] = note.slideFrom!;
      voice.glideLeft = glide;
      voice.live[GLIDE_STEP] = (note.pitch - voice.live[PITCH]) / glide;
    } else {
      voice.live[PITCH] = note.pitch;
      voice.glideLeft = 0;
    }
    if (!(mode === LEGATO && sounded && slide)) {
      // The envelopes start again from where they are, so a note over a tail does not click.
      // A note that only glides keeps the envelopes, the velocity and the vibrato of the note
      // before it.
      voice.stage = voice.filterStage = ATTACK;
      const velocity = Math.min(1, Math.max(0, note.velocity));
      voice.live[VELOCITY] = 1 - target[K.velLevel] * (1 - velocity * velocity);
      voice.live[CUTOFF_OFFSET] = -target[K.velCutoff] * VELOCITY_OCTAVES * (1 - velocity);
      voice.age = 0;
      if (!sounded) voice.live[GAIN] = voice.live[VELOCITY];
    }
    // A tempo-synced LFO starts with the phrase, which keeps it on the grid.
    if (Math.round(target[K.lfoSync]) > 0) {
      let held = 0;
      for (const other of voices) if (other.gate) held++;
      if (held === 1) {
        this.shared[LFO_PHASE] = 0;
        this.shared[LFO_HOLD] = 2 * this.random() - 1;
      }
    }
  }

  /** Render into both sides. The first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number) {
    const { rate, queue, voices } = this;
    const frames = left.length;
    // An event is due at the first sample whose middle is at or after it. Half a sample of
    // tolerance keeps rounding from moving an onset.
    const origin = time * rate + 0.5;
    let position = 0;
    while (position < frames) {
      let length = Math.min(CHUNK - (this.clock % CHUNK), frames - position);
      if (this.cut > 0) {
        // Notes that came after the cut wait the few milliseconds until it is over.
        length = Math.min(length, this.cut);
      } else {
        while (queue.length && Math.ceil(queue[0].start * rate - origin) <= position) {
          this.strike(queue.shift()!);
        }
        let next = queue.length ? Math.ceil(queue[0].start * rate - origin) : Infinity;
        for (let i = 0; i < SLOTS; i++) {
          const voice = voices[i];
          if (!voice.gate) continue;
          const end = Math.ceil(voice.end * rate - origin);
          if (end <= position) {
            voice.gate = false;
            voice.stage = voice.filterStage = RELEASE;
          } else if (end < next) next = end;
        }
        if (next - position < length) length = next - position;
      }
      if (this.asleep) {
        left.fill(0, position, position + length);
        right.fill(0, position, position + length);
      } else {
        this.block(left, right, position, length);
      }
      position += length;
      this.clock += length;
    }
  }

  private block(left: Float32Array, right: Float32Array, position: number, length: number) {
    const { target, smooth, busLeft, busRight, rate } = this;
    const slew = this.slew[length];
    for (let i = 0; i < SMOOTHED.length; i++) {
      const at = SMOOTHED[i];
      smooth[at] = approach(smooth[at], target[at], slew);
    }
    if (!this.dipping && this.switched()) this.dipping = -1;

    // The LFO, one for all voices. Each voice fades it in for itself.
    const sync = Math.round(target[K.lfoSync]);
    this.curves();
    const { curve } = this;
    const hz = sync > 0 ? this.bpm / (60 * LFO_BEATS[sync]) : curve[LFO_HZ];
    const { shared } = this;
    const phase = shared[LFO_PHASE];
    const wave = Math.round(target[K.lfoWave]);
    // The LFO now, and a quarter of a cycle later for the pulse of oscillator 2, so that the two
    // pulses never line up
    let lfo = 0;
    let late = 0;
    for (let n = 0; n < 2; n++) {
      const at = n === 0 ? phase : phase < 0.75 ? phase + 0.25 : phase - 0.75;
      let x = shared[LFO_HOLD];
      if (wave === 0) x = at < 0.25 ? 4 * at : at < 0.75 ? 2 - 4 * at : 4 * at - 4;
      else if (wave === 1) x = Math.sin(2 * Math.PI * at);
      else if (wave === 2) x = 1 - 2 * at;
      else if (wave === 3) x = at < 0.5 ? 1 : -1;
      if (n === 0) lfo = x;
      else late = x;
    }
    shared[LFO_PHASE] += (length * hz) / rate;
    if (shared[LFO_PHASE] >= 1) {
      shared[LFO_PHASE] -= Math.floor(shared[LFO_PHASE]);
      shared[LFO_HOLD] = 2 * this.random() - 1;
    }
    shared[LFO_SEMITONES] = lfo * curve[VIBRATO_SEMITONES];
    shared[LFO_OCTAVES] = lfo * smooth[K.lfoFilter] * LFO_FILTER_OCTAVES;
    const { aim, now, from, stride } = this;
    const sweep = smooth[K.lfoPw] * LFO_PULSE_WIDTH;
    aim[WIDTH1] = Math.min(0.95, Math.max(0.05, smooth[K.pulseWidth] + lfo * sweep));
    aim[WIDTH2] = Math.min(0.95, Math.max(0.05, smooth[K.pulseWidth] + late * sweep));

    // Oscillators: where each one sits between the sides and how loud it is
    const count = this.unison;
    const cents = curve[UNISON_CENTS];
    const detunes = LAYER_DETUNE[count - 1];
    const pans = LAYER_PAN[count - 1];
    const first = Math.cos((smooth[K.balance] * Math.PI) / 2);
    const second = Math.sin((smooth[K.balance] * Math.PI) / 2);
    // Stacked layers add like noise, so the stack is as loud as one layer.
    const layer = INPUT_LEVEL / Math.sqrt(count);
    // One layer has an oscillator on each side. Alone, an oscillator stays in the middle.
    const width = smooth[K.spread] * (count === 1 ? 2 * first * second : 1);
    for (let u = 0; u < MAX_UNISON; u++) {
      this.layerCents[u] = u < count ? detunes[u] * cents : 0;
      for (let o = 0; o < 2; o++) {
        const k = 2 * u + o;
        if (u >= count) {
          aim[UNIT_LEFT + k] = aim[UNIT_RIGHT + k] = 0;
          continue;
        }
        const gain = layer * (o ? second : first);
        const pan = width * pans[u] * (o ? 1 : -1);
        if (pan === 0) {
          aim[UNIT_LEFT + k] = aim[UNIT_RIGHT + k] = gain;
        } else {
          const angle = (Math.PI / 4) * (1 + pan);
          aim[UNIT_LEFT + k] = gain * Math.SQRT2 * Math.cos(angle);
          aim[UNIT_RIGHT + k] = gain * Math.SQRT2 * Math.sin(angle);
        }
      }
    }
    aim[SUB] = INPUT_LEVEL * smooth[K.sub];
    aim[NOISE] = INPUT_LEVEL * NOISE_LEVEL * smooth[K.noise];
    shared[OSC2_SEMITONES] = Math.round(target[K.osc2Semi]) + smooth[K.osc2Fine] / 100;
    shared[TRANSPOSE] = 12 * Math.round(target[K.octave]);

    // Filters
    const feedback = curve[LADDER_FEEDBACK];
    const drive = curve[DRIVE_GAIN];
    aim[FEEDBACK] = feedback;
    aim[DRIVE] = drive;
    // Feedback takes level away below the cutoff and drive adds level. This gives part of the
    // first back and takes part of the second away.
    aim[POST] = Math.sqrt((1 + feedback) / drive) / INPUT_LEVEL;
    this.highPassed = smooth[K.highPass] > 0 || target[K.highPass] > 0;
    aim[HIGH_PASS] = curve[HIGH_PASS_TANGENT];
    aim[LEVEL] = curve[LEVEL_GAIN];
    let stereo = false;
    for (let i = 0; i < RAMPS; i++) {
      const start = this.rested ? aim[i] : now[i];
      from[i] = start;
      stride[i] = (aim[i] - start) / length;
      now[i] = aim[i];
    }
    for (let k = 0; k < UNITS; k++) {
      if (from[UNIT_LEFT + k] !== from[UNIT_RIGHT + k]) stereo = true;
      if (aim[UNIT_LEFT + k] !== aim[UNIT_RIGHT + k]) stereo = true;
    }
    this.stereo = stereo;
    this.rested = false;
    const { driven, high1, high2, high3 } = this;
    let loop = from[FEEDBACK];
    let push = from[DRIVE];
    let bound = from[HIGH_PASS];
    for (let i = 0; i < length; i++) {
      loop += stride[FEEDBACK];
      push += stride[DRIVE];
      bound += stride[HIGH_PASS];
      this.feedback[i] = loop;
      driven[i] = push;
      const a1 = 1 / (1 + bound * (bound + Math.SQRT2));
      high1[i] = a1;
      high2[i] = bound * a1;
      high3[i] = bound * bound * a1;
    }

    busLeft.fill(0, 0, length);
    busRight.fill(0, 0, length);
    let active = false;
    for (const voice of this.voices) {
      if (!voice.active) continue;
      this.voice(voice, length);
      active ||= voice.active;
    }

    // Level and the dip of a switch
    const levelStep = stride[LEVEL];
    let level = from[LEVEL];
    const dipStep = this.dipping * shared[DIP_STEP];
    const { tilt } = this;
    let dip = shared[DIP];
    let tiltLeft1 = tilt[0];
    let tiltLeft2 = tilt[1];
    let tiltRight1 = tilt[2];
    let tiltRight2 = tilt[3];
    for (let i = 0; i < length; i++) {
      level += levelStep;
      dip += dipStep;
      if (dip < 0) dip = 0;
      else if (dip > 1) dip = 1;
      const out = level * dip;
      const l = busLeft[i];
      const r = busRight[i];
      busLeft[i] = out * ((1 + 2 * TILT) * tiltLeft1 - TILT * (l + tiltLeft2));
      busRight[i] = out * ((1 + 2 * TILT) * tiltRight1 - TILT * (r + tiltRight2));
      tiltLeft2 = tiltLeft1;
      tiltLeft1 = l;
      tiltRight2 = tiltRight1;
      tiltRight1 = r;
    }
    shared[DIP] = dip;
    tilt[0] = tiltLeft1;
    tilt[1] = tiltLeft2;
    tilt[2] = tiltRight1;
    tilt[3] = tiltRight2;
    if (this.dipping < 0 && dip === 0) {
      this.applySwitches();
      this.dipping = 1;
    } else if (this.dipping > 0 && dip === 1) this.dipping = 0;

    // Effects
    const type = Math.round(target[K.ensembleType]);
    const { gains } = this;
    gains[0] = smooth[K.ensemble];
    this.ensemble.process(busLeft, busRight, length, gains, type);
    const beats = DELAY_BEATS[Math.round(target[K.delayTime])] ?? DELAY_BEATS[0];
    const delay = Math.min((MAX_DELAY_SECONDS - 0.01) * rate, ((beats * 60) / this.bpm) * rate);
    // The lines fill even while the echoes are turned down, so that turning them up brings
    // them in softly and not from the middle of a note.
    gains[0] = smooth[K.delayMix];
    gains[1] = smooth[K.delayFeedback] * MAX_FEEDBACK;
    gains[2] = delay;
    this.echo.process(busLeft, busRight, length, gains);
    const echoes = smooth[K.delayMix] > 0 || target[K.delayMix] > 0;
    const reverberates = smooth[K.reverb] > 0 || target[K.reverb] > 0;
    if (reverberates) {
      gains[0] = smooth[K.reverb];
      gains[1] = curve[REVERB_DECAY];
      this.reverb.process(busLeft, busRight, length, gains);
      this.reverbRests = false;
    } else if (!this.reverbRests) {
      this.reverb.reset();
      this.reverbRests = true;
    }

    // Output
    let peak = 0;
    const { cutSamples } = this;
    let { cut } = this;
    const cutting = cut > 0;
    for (let i = 0; i < length; i++) {
      let l = busLeft[i];
      let r = busRight[i];
      if (cutting) {
        const fade = --cut / cutSamples;
        l *= fade;
        r *= fade;
      }
      l = clip(l);
      r = clip(r);
      left[position + i] = l;
      right[position + i] = r;
      const loud = Math.max(Math.abs(l), Math.abs(r));
      if (loud > peak) peak = loud;
    }
    if (cutting) {
      this.cut = cut;
      if (cut <= 0) this.sleep();
      return;
    }
    this.quiet = peak < QUIET ? this.quiet + length : 0;
    // Both delay lines and the tank of the reverb have passed through the output once it has
    // been quiet for this long.
    const tail =
      0.05 * rate + (echoes ? 2 * delay : 0) + (reverberates ? REVERB_QUIET_SECONDS * rate : 0);
    if (!active && this.quiet > tail) this.sleep();
  }

  /*
   * One oscillator added to both sides of a voice, a function for each wave. Their phase and
   * step come in arrays and they call nothing, so that they put nothing on the heap.
   */

  /** A saw: a ramp with one step where the phase wraps */
  private saws(phases: Float64Array, k: number, length: number) {
    const { a, b, from, stride } = this;
    const d = this.steps[k];
    const inv = 1 / d;
    // An edge reaches two samples to each side.
    const near = d + d;
    const far = 1 - near;
    const leftStep = stride[UNIT_LEFT + k];
    const rightStep = stride[UNIT_RIGHT + k];
    let leftGain = from[UNIT_LEFT + k];
    let rightGain = from[UNIT_RIGHT + k];
    let p = phases[k];
    for (let i = 0; i < length; i++) {
      p += d;
      if (p >= 1) p -= 1;
      leftGain += leftStep;
      rightGain += rightStep;
      let edge = 0;
      if (p < near) {
        const t = p * inv;
        if (t < 1) edge = t * (4 / 3 + t * t * (t / 4 - 2 / 3)) - 1;
        else {
          const u = (2 - t) * (2 - t);
          edge = (-u * u) / 12;
        }
      } else if (p > far) {
        const t = (p - 1) * inv;
        if (t >= -1) edge = 1 + t * (4 / 3 - t * t * (2 / 3 + t / 4));
        else {
          const u = (t + 2) * (t + 2);
          edge = (u * u) / 12;
        }
      }
      const x = p + p - 1 - edge;
      a[i] += leftGain * x;
      b[i] += rightGain * x;
    }
    phases[k] = p;
  }

  /** A pulse whose width moves through the block: a step up at the wrap and one down at the width */
  private pulses(phases: Float64Array, k: number, width: number, length: number) {
    const { a, b, from, stride } = this;
    const d = this.steps[k];
    const inv = 1 / d;
    // An edge reaches two samples to each side.
    const near = d + d;
    const far = 1 - near;
    const leftStep = stride[UNIT_LEFT + k];
    const rightStep = stride[UNIT_RIGHT + k];
    let leftGain = from[UNIT_LEFT + k];
    let rightGain = from[UNIT_RIGHT + k];
    const widthStep = stride[width];
    let moving = from[width];
    let p = phases[k];
    for (let i = 0; i < length; i++) {
      p += d;
      if (p >= 1) p -= 1;
      leftGain += leftStep;
      rightGain += rightStep;
      moving += widthStep;
      let q = p - moving;
      if (q < 0) q += 1;
      let up = 0;
      if (p < near) {
        const t = p * inv;
        if (t < 1) up = t * (4 / 3 + t * t * (t / 4 - 2 / 3)) - 1;
        else {
          const u = (2 - t) * (2 - t);
          up = (-u * u) / 12;
        }
      } else if (p > far) {
        const t = (p - 1) * inv;
        if (t >= -1) up = 1 + t * (4 / 3 - t * t * (2 / 3 + t / 4));
        else {
          const u = (t + 2) * (t + 2);
          up = (u * u) / 12;
        }
      }
      let down = 0;
      if (q < near) {
        const t = q * inv;
        if (t < 1) down = t * (4 / 3 + t * t * (t / 4 - 2 / 3)) - 1;
        else {
          const u = (2 - t) * (2 - t);
          down = (-u * u) / 12;
        }
      } else if (q > far) {
        const t = (q - 1) * inv;
        if (t >= -1) down = 1 + t * (4 / 3 - t * t * (2 / 3 + t / 4));
        else {
          const u = (t + 2) * (t + 2);
          down = (u * u) / 12;
        }
      }
      // Without the mean, so that a narrow pulse carries no offset into the filter.
      const x = (p < moving ? 2 : 0) - moving - moving + up - down;
      a[i] += leftGain * x;
      b[i] += rightGain * x;
    }
    phases[k] = p;
  }

  /** A triangle: a corner at the wrap and one half a cycle later */
  private triangles(phases: Float64Array, k: number, length: number) {
    const { a, b, from, stride } = this;
    const d = this.steps[k];
    const inv = 1 / d;
    // An edge reaches two samples to each side.
    const near = d + d;
    const far = 1 - near;
    const leftStep = stride[UNIT_LEFT + k];
    const rightStep = stride[UNIT_RIGHT + k];
    let leftGain = from[UNIT_LEFT + k];
    let rightGain = from[UNIT_RIGHT + k];
    const turn = 8 * d;
    let p = phases[k];
    for (let i = 0; i < length; i++) {
      p += d;
      if (p >= 1) p -= 1;
      leftGain += leftStep;
      rightGain += rightStep;
      const q = p < 0.5 ? p + 0.5 : p - 0.5;
      let low = 0;
      if (p < near || p > far) {
        const t = Math.abs((p < near ? p : p - 1) * inv);
        if (t < 1) low = t * t * (1 / 3 + t * t * (t / 40 - 1 / 12)) - t / 2 + 7 / 30;
        else {
          const u = (2 - t) * (2 - t);
          low = (u * u * (2 - t)) / 120;
        }
      }
      let high = 0;
      if (q < near || q > far) {
        const t = Math.abs((q < near ? q : q - 1) * inv);
        if (t < 1) high = t * t * (1 / 3 + t * t * (t / 40 - 1 / 12)) - t / 2 + 7 / 30;
        else {
          const u = (2 - t) * (2 - t);
          high = (u * u * (2 - t)) / 120;
        }
      }
      const x = 1 - 4 * Math.abs(p - 0.5) + turn * (low - high);
      a[i] += leftGain * x;
      b[i] += rightGain * x;
    }
    phases[k] = p;
  }

  /** A sine by its series over a quarter of the cycle, within 4e-6 of the true one */
  private sines(phases: Float64Array, k: number, length: number) {
    const { a, b, from, stride } = this;
    const d = this.steps[k];
    const leftStep = stride[UNIT_LEFT + k];
    const rightStep = stride[UNIT_RIGHT + k];
    let leftGain = from[UNIT_LEFT + k];
    let rightGain = from[UNIT_RIGHT + k];
    let p = phases[k];
    for (let i = 0; i < length; i++) {
      p += d;
      if (p >= 1) p -= 1;
      leftGain += leftStep;
      rightGain += rightStep;
      let q = p < 0.5 ? p : p - 1;
      if (q > 0.25) q = 0.5 - q;
      else if (q < -0.25) q = -0.5 - q;
      const t = 2 * Math.PI * q;
      const s = t * t;
      const x = t * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s / 362_880))));
      a[i] += leftGain * x;
      b[i] += rightGain * x;
    }
    phases[k] = p;
  }

  /** A square an octave below oscillator 1, in the middle. Its step is in `steps[UNITS]`. */
  private subs(v: Voice, length: number) {
    const { a, b, from, stride } = this;
    const d = this.steps[UNITS];
    const inv = 1 / d;
    const near = d + d;
    const far = 1 - near;
    const gainStep = stride[SUB];
    let gain = from[SUB];
    let p = v.live[SUB_PHASE];
    for (let i = 0; i < length; i++) {
      p += d;
      if (p >= 1) p -= 1;
      gain += gainStep;
      const q = p < 0.5 ? p + 0.5 : p - 0.5;
      let up = 0;
      if (p < near) {
        const t = p * inv;
        if (t < 1) up = t * (4 / 3 + t * t * (t / 4 - 2 / 3)) - 1;
        else {
          const u = (2 - t) * (2 - t);
          up = (-u * u) / 12;
        }
      } else if (p > far) {
        const t = (p - 1) * inv;
        if (t >= -1) up = 1 + t * (4 / 3 - t * t * (2 / 3 + t / 4));
        else {
          const u = (t + 2) * (t + 2);
          up = (u * u) / 12;
        }
      }
      let down = 0;
      if (q < near) {
        const t = q * inv;
        if (t < 1) down = t * (4 / 3 + t * t * (t / 4 - 2 / 3)) - 1;
        else {
          const u = (2 - t) * (2 - t);
          down = (-u * u) / 12;
        }
      } else if (q > far) {
        const t = (q - 1) * inv;
        if (t >= -1) down = 1 + t * (4 / 3 - t * t * (2 / 3 + t / 4));
        else {
          const u = (t + 2) * (t + 2);
          down = (u * u) / 12;
        }
      }
      const x = gain * ((p < 0.5 ? 1 : -1) + up - down);
      a[i] += x;
      b[i] += x;
    }
    v.live[SUB_PHASE] = p;
  }

  /** White noise, in the middle */
  private hiss(v: Voice, length: number) {
    const { a, b, from, stride } = this;
    const gainStep = stride[NOISE];
    let gain = from[NOISE];
    let state = v.noise;
    for (let i = 0; i < length; i++) {
      state = scramble(state);
      gain += gainStep;
      const x = gain * (state / 2147483648);
      a[i] += x;
      b[i] += x;
    }
    v.noise = state;
  }

  /** A high-pass of 12 dB an octave over one side of a voice, in place */
  private highPass(x: Float64Array, state: Float64Array, length: number) {
    const { high1, high2, high3 } = this;
    let s1 = state[4];
    let s2 = state[5];
    for (let i = 0; i < length; i++) {
      const input = x[i];
      const v3 = input - s2;
      const v1 = high1[i] * s1 + high2[i] * v3;
      const v2 = s2 + high2[i] * s1 + high3[i] * v3;
      s1 = v1 + v1 - s1;
      s2 = v2 + v2 - s2;
      x[i] = input - Math.SQRT2 * v1 - v2;
    }
    state[4] = s1;
    state[5] = s2;
  }

  /**
   * The ladder over one side of a voice, in place. The input of the first stage is solved from
   * the states of all four, as if the loop had no delay, and then bent: it passes unchanged up
   * to 1 and approaches 2 above that. The bend holds the level of a filter that rings by itself.
   */
  private ladder(x: Float64Array, state: Float64Array, length: number) {
    const { stage, solved, feedback, driven } = this;
    let s1 = state[0];
    let s2 = state[1];
    let s3 = state[2];
    let s4 = state[3];
    for (let i = 0; i < length; i++) {
      const G = stage[i];
      const rest = (1 - G) * (G * (G * (G * s1 + s2) + s3) + s4);
      let u = (driven[i] * x[i] - feedback[i] * rest) * solved[i];
      if (u > 1) u = 2 - 1 / u;
      else if (u < -1) u = -2 - 1 / u;
      let v = (u - s1) * G;
      let y = v + s1;
      s1 = y + v;
      v = (y - s2) * G;
      y = v + s2;
      s2 = y + v;
      v = (y - s3) * G;
      y = v + s3;
      s3 = y + v;
      v = (y - s4) * G;
      y = v + s4;
      s4 = y + v;
      x[i] = y;
    }
    state[0] = s1;
    state[1] = s2;
    state[2] = s3;
    state[3] = s4;
  }

  /** Add a block of one voice to the bus. */
  private voice(v: Voice, length: number) {
    const { rate, a, b, e, from, now, stride, smooth, shared, stereo } = this;
    const { live } = v;

    // Pitch
    if (v.glideLeft > 0) {
      const steps = Math.min(length, v.glideLeft);
      live[PITCH] += live[GLIDE_STEP] * steps;
      v.glideLeft -= steps;
      if (v.glideLeft <= 0) live[PITCH] = v.key;
    }
    const sounding = live[PITCH] + shared[TRANSPOSE];
    // The LFO comes in over the fade time of the note: not at all at first, then smoothly.
    let fade = 1;
    if (v.age < shared[FADE_SAMPLES]) {
      const t = v.age / shared[FADE_SAMPLES];
      fade = t * t * (3 - 2 * t);
    }
    v.age += length;
    // Drift: each oscillator wanders towards an aim that it changes a few times a second.
    live[TURN] -= length;
    if (live[TURN] <= 0) {
      for (let k = 0; k < UNITS; k++) v.heading[k] = 2 * this.random() - 1;
      live[TURN] = (WANDER_TURN_SECONDS + WANDER_TURN_SPAN * this.random()) * rate;
    }
    const ease = this.wanderSlew[length];
    const drift = smooth[K.drift];
    const semitones = sounding + shared[LFO_SEMITONES] * fade - 69;

    // Oscillators into `a` and `b`, the two sides
    a.fill(0, 0, length);
    b.fill(0, 0, length);
    for (let k = 0; k < UNITS; k++) {
      v.wander[k] += ease * (v.heading[k] - v.wander[k]);
      const silent =
        from[UNIT_LEFT + k] === 0 &&
        now[UNIT_LEFT + k] === 0 &&
        from[UNIT_RIGHT + k] === 0 &&
        now[UNIT_RIGHT + k] === 0;
      if (silent && k > 0) continue;
      const second = k & 1;
      const cents =
        this.layerCents[k >> 1] +
        drift * (DRIFT_TRIM_CENTS * v.trim[k] + DRIFT_WANDER_CENTS * v.wander[k]);
      const pitch = semitones + (second ? shared[OSC2_SEMITONES] : 0);
      const d = Math.min(MAX_STEP, (440 * Math.exp(pitch * SEMITONE + cents * CENT)) / rate);
      // The sub oscillator is divided down from the first oscillator, so it wanders with it.
      if (k === 0) this.steps[UNITS] = 0.5 * d;
      if (silent) continue;
      this.steps[k] = d;
      const wave = second ? this.osc2Wave : this.osc1Wave;
      if (wave === SAW) this.saws(v.phase, k, length);
      else if (wave === PULSE) this.pulses(v.phase, k, second ? WIDTH2 : WIDTH1, length);
      else if (wave === TRIANGLE) this.triangles(v.phase, k, length);
      else this.sines(v.phase, k, length);
    }
    if (now[SUB] > 1e-5 || from[SUB] > 1e-5) this.subs(v, length);
    if (now[NOISE] > 1e-5 || from[NOISE] > 1e-5) this.hiss(v, length);

    // Amp envelope into `e`
    const sustain = smooth[K.aSustain];
    const attack = shared[AMP_RATES + ATTACK];
    const decay = shared[AMP_RATES + DECAY];
    const release = shared[AMP_RATES + RELEASE];
    const stealStep = shared[STEAL_STEP];
    const velocitySlew = shared[VELOCITY_SLEW];
    const gain = live[VELOCITY];
    const { fading } = v;
    let { stage } = v;
    let amp = live[AMP];
    let stolen = live[FADE];
    let level = live[GAIN];
    for (let i = 0; i < length; i++) {
      if (stage === ATTACK) {
        amp += attack * (ATTACK_TARGET - amp);
        if (amp >= 1) {
          amp = 1;
          stage = DECAY;
        }
      } else if (stage === DECAY) {
        amp += decay * (sustain - ENV_FLOOR - amp);
        if (amp < sustain) amp = sustain;
      } else {
        amp -= release * (ENV_FLOOR + amp);
        if (amp < 0) amp = 0;
      }
      if (fading) {
        stolen -= stealStep;
        if (stolen < 0) stolen = 0;
      }
      // A note of another velocity on a sounding voice moves the level over a few milliseconds.
      level += velocitySlew * (gain - level);
      e[i] = amp * stolen * level;
    }
    live[GAIN] = Math.abs(gain - level) < 1e-9 ? gain : level;
    live[AMP] = amp;
    v.stage = stage;
    live[FADE] = stolen;
    // A voice with no sustain is over when its decay is, though the key is still down.
    if ((amp === 0 && stage !== ATTACK) || stolen === 0) v.active = v.gate = false;

    // Filter envelope, at the end of the block
    const filterSustain = smooth[K.fSustain];
    const filterAttack = shared[FILTER_RATES + ATTACK];
    const filterDecay = shared[FILTER_RATES + DECAY];
    const filterRelease = shared[FILTER_RATES + RELEASE];
    let { filterStage } = v;
    let filterEnv = live[FILTER_ENV];
    for (let i = 0; i < length; i++) {
      if (filterStage === ATTACK) {
        filterEnv += filterAttack * (ATTACK_TARGET - filterEnv);
        if (filterEnv >= 1) {
          filterEnv = 1;
          filterStage = DECAY;
        }
      } else if (filterStage === DECAY) {
        filterEnv += filterDecay * (filterSustain - ENV_FLOOR - filterEnv);
        if (filterEnv < filterSustain) filterEnv = filterSustain;
      } else {
        filterEnv -= filterRelease * (ENV_FLOOR + filterEnv);
        if (filterEnv < 0) filterEnv = 0;
      }
    }
    live[FILTER_ENV] = filterEnv;
    v.filterStage = filterStage;

    // High-pass, then the ladder. Where no oscillator sits off the centre, the sides are the
    // same and one of them is enough.
    const { left, right } = v;
    if (this.highPassed) {
      this.highPass(a, left, length);
      if (stereo) this.highPass(b, right, length);
    } else {
      left[4] = left[5] = 0;
    }
    const octaves =
      shared[CUTOFF_OCTAVES] +
      (smooth[K.keyFollow] * (sounding - 60)) / 12 +
      smooth[K.envDepth] * ENV_OCTAVES * filterEnv +
      live[CUTOFF_OFFSET] +
      shared[LFO_OCTAVES] * fade +
      drift * DRIFT_CUTOFF_OCTAVES * live[CUTOFF_TRIM];
    const cutoff = Math.min(0.45 * rate, Math.max(16, 20 * 2 ** octaves));
    // The tangent of the cutoff runs in a straight line through the block.
    const tangent = Math.tan((Math.PI * cutoff) / rate);
    let g = live[TANGENT] < 0 ? tangent : live[TANGENT];
    const slope = (tangent - g) / length;
    const { stage: stageGain, solved, feedback } = this;
    for (let i = 0; i < length; i++) {
      g += slope;
      const G = g / (1 + g);
      const square = G * G;
      stageGain[i] = G;
      solved[i] = 1 / (1 + feedback[i] * square * square);
    }
    live[TANGENT] = g;
    this.ladder(a, left, length);
    const postStep = stride[POST];
    let post = from[POST];
    const { busLeft, busRight } = this;
    if (stereo) {
      this.ladder(b, right, length);
      for (let i = 0; i < length; i++) {
        post += postStep;
        const out = e[i] * post;
        busLeft[i] += a[i] * out;
        busRight[i] += b[i] * out;
      }
    } else {
      // The other side follows, so that it is ready when an oscillator moves off the centre.
      right.set(left);
      for (let i = 0; i < length; i++) {
        post += postStep;
        const out = a[i] * e[i] * post;
        busLeft[i] += out;
        busRight[i] += out;
      }
    }
  }
}
