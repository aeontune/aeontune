/**
 * Signal model of Otava, a virtual-analog polysynth built around a seven-saw oscillator. It is
 * plain arithmetic on numbers, so the audio worklet and the offline tests run the same code.
 */
import {
  attackSeconds,
  chorusHz,
  cutoffHz,
  decaySeconds,
  decibelGain,
  DELAY_BEATS,
  detuneCents,
  ENV_OCTAVES,
  glideSeconds,
  LFO_BEATS,
  LFO_FILTER_OCTAVES,
  LFO_PULSE_WIDTH,
  lfoHz,
  lfoPitchSemitones,
  MAX_FEEDBACK,
  OTAVA_INITIAL,
  VELOCITY_OCTAVES,
} from './params.js';

export interface OtavaNote {
  /** Seconds on the clock of the caller */
  start: number;
  end: number;
  pitch: number;
  /** From 0 to 1 */
  velocity: number;
  /** The pitch that the note glides from */
  slideFrom?: number;
}

export type OtavaValues = Readonly<Record<string, number>>;

/** Notes that sound at once before the oldest one gives way */
export const MAX_VOICES = 8;
/** A voice that gave way fades in a slot of its own, so the note that took its place can start. */
const SLOTS = MAX_VOICES + 4;
/** Samples between updates of pitch, cutoff and the LFO */
const CHUNK = 16;
const MAX_QUEUE = 4096;
/** Phase steps above this fold the correction of one edge over the next. */
const MAX_STEP = 0.24;
const SEMITONE = Math.LN2 / 12;
const CENT = Math.LN2 / 1200;
/** Where the six side saws sit between the centre and the full detune, low to high */
const SIDE_DETUNE = [-1, -0.57, -0.18, 0.19, 0.59, 0.94];
/** A single note of the first program at full velocity peaks near -12 dBFS with this. */
const OUTPUT_LEVEL = 0.2;
/** Makes up for the treble that the smoothing of the oscillator edges takes away */
const TILT = 0.22;
const SMOOTHING_SECONDS = 0.008;
const TREMOLO_SECONDS = 0.002;
const STEAL_SECONDS = 0.004;
const CUT_SECONDS = 0.003;
const SWITCH_SECONDS = 0.002;
const DELAY_SLEW_SECONDS = 0.06;
const MAX_DELAY_SECONDS = 2;
const CHORUS_BASE_SECONDS = 0.007;
/** Output below this for longer than the echoes run counts as silence, about -90 dBFS. */
const QUIET = 3e-5;
const CLIP_KNEE = 0.7;
/** White noise at full scale is much louder than a saw of the same peak. */
const NOISE_LEVEL = 0.6;

const ATTACK = 0;
const DECAY = 1;
const RELEASE = 2;
/** The attack aims above the top so that it arrives, and the other stages below their end. */
const ATTACK_TARGET = 1.3;
const ENV_FLOOR = 0.001;

const SUPER = 0;
const SAW = 1;
const PULSE = 2;
const TRIANGLE = 3;
const RING = 1;
const SYNC = 2;
const LP24 = 0;
const MONO = 1;
const LEGATO = 2;

// Gains that run in a straight line through a block, so that a turned knob does not buzz
const CENTRE = 0;
const NEAR = 1;
const FAR = 2;
const OSC1 = 3;
const OSC2 = 4;
const SUB = 5;
const WIDTH = 6;
const DAMPING = 7;
const FILTER_GAIN = 8;
const LOW = 9;
const BAND = 10;
const HIGH = 11;
const LEVEL = 12;
const RAMPS = 13;

const SMOOTHED = [
  'detune',
  'superMix',
  'spread',
  'pulseWidth',
  'osc2Fine',
  'balance',
  'sub',
  'level',
  'cutoff',
  'resonance',
  'keyFollow',
  'envDepth',
  'fSustain',
  'aSustain',
  'lfoPitch',
  'lfoFilter',
  'lfoAmp',
  'lfoPw',
  'chorus',
  'chorusRate',
  'delayFeedback',
  'delayMix',
] as const;

/*
 * Band-limited edges. A step in a waveform is replaced with the integral of a cubic B-spline,
 * which spreads it over four samples. `after` and `before` are the difference between that
 * and the ideal step, by the distance from the step in samples.
 */
function after(x: number) {
  if (x < 1) return x * (2 / 3 + x * x * (x / 8 - 1 / 3)) - 0.5;
  const u = 2 - x;
  const s = u * u;
  return (-s * s) / 24;
}
function before(x: number) {
  if (x >= -1) return 0.5 + x * (2 / 3 - x * x * (1 / 3 + x / 8));
  const u = x + 2;
  const s = u * u;
  return (s * s) / 24;
}
/** Correction of a unit step where the phase wraps. `d` is the phase step, `inv` one over it. */
function step(p: number, d: number, inv: number) {
  if (p < d + d) return after(p * inv);
  if (p > 1 - d - d) return before((p - 1) * inv);
  return 0;
}
/** The same for a corner, where the slope changes by one a sample */
function corner(x: number) {
  const a = x < 0 ? -x : x;
  if (a >= 1) {
    const u = 2 - a;
    const s = u * u;
    return (s * s * u) / 120;
  }
  return a * a * (1 / 3 + a * a * (a / 40 - 1 / 12)) - a / 2 + 7 / 30;
}
function bend(p: number, d: number, inv: number) {
  if (p < d + d) return corner(p * inv);
  if (p > 1 - d - d) return corner((p - 1) * inv);
  return 0;
}

function saw(p: number, d: number, inv: number) {
  return p + p - 1 - 2 * step(p, d, inv);
}
function pulse(p: number, d: number, inv: number, width: number) {
  let q = p - width;
  if (q < 0) q += 1;
  // Without the mean, so that a narrow pulse carries no offset into the filter.
  return (p < width ? 2 : 0) - width - width + 2 * (step(p, d, inv) - step(q, d, inv));
}
function triangle(p: number, d: number, inv: number) {
  const q = p < 0.5 ? p + 0.5 : p - 0.5;
  return 1 - 4 * Math.abs(p - 0.5) + 8 * d * (bend(p, d, inv) - bend(q, d, inv));
}
/** Oscillator 2 without the correction of its edges */
function naive(wave: number, p: number, width: number) {
  if (wave === 0) return p + p - 1;
  if (wave === 1) return (p < width ? 2 : 0) - width - width;
  return 1 - 4 * Math.abs(p - 0.5);
}
/**
 * Add a step of the given height to the four samples around it. `q` holds the samples from two
 * before the newest to one after it, and `x` is how long before the newest the step is.
 */
function placeStep(q: Float64Array, x: number, height: number) {
  q[0] += height * before(x - 2);
  q[1] += height * before(x - 1);
  q[2] += height * after(x);
  q[3] += height * after(x + 1);
}
/** The same for a corner where the slope changes by `bend` a sample */
function placeCorner(q: Float64Array, x: number, change: number) {
  q[0] += change * corner(x - 2);
  q[1] += change * corner(x - 1);
  q[2] += change * corner(x);
  q[3] += change * corner(x + 1);
}
/** Place the edges that a wave of oscillator 2 has between two phases. `x` is as above. */
function cross(
  q: Float64Array,
  shape: number,
  from: number,
  to: number,
  d: number,
  inv: number,
  x: number,
  width: number,
) {
  if (shape === 0) {
    if (to >= 1) placeStep(q, x + (to - 1) * inv, -2);
    return;
  }
  const middle = shape === 1 ? width : 0.5;
  let passed = -1;
  if (from < middle && to >= middle) passed = to - middle;
  else if (from < 1 + middle && to >= 1 + middle) passed = to - 1 - middle;
  if (shape === 1) {
    if (passed >= 0) placeStep(q, x + passed * inv, -2);
    if (to >= 1) placeStep(q, x + (to - 1) * inv, 2);
  } else {
    if (passed >= 0) placeCorner(q, x + passed * inv, -8 * d);
    if (to >= 1) placeCorner(q, x + (to - 1) * inv, 8 * d);
  }
}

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
  fade = 1;
  /** Order of the note-ons, for finding the oldest */
  born = 0;
  start = 0;
  end = 0;
  /** The pitch of the note, and the pitch that sounds while it glides there */
  key = 60;
  pitch = 60;
  glideStep = 0;
  glideLeft = 0;
  /** What the velocity makes of the level, and where the level is on its way there */
  gain = 1;
  level = 1;
  cutoffOffset = 0;
  // Phases of the centre saw, the six side saws, oscillator 2 and the sub oscillator
  s0 = 0;
  s1 = 0;
  s2 = 0;
  s3 = 0;
  s4 = 0;
  s5 = 0;
  s6 = 0;
  o2 = 0;
  ob = 0;
  /** Samples of a synced oscillator 2 that still wait for the edges after them */
  readonly pending = new Float64Array(4);
  noise = 1;
  amp = 0;
  stage = RELEASE;
  filterEnv = 0;
  filterStage = RELEASE;
  /** Tangent of the cutoff, negative until the first block has set it */
  g = -1;
  // Two filter stages for the left channel and two for the right
  l1 = 0;
  l2 = 0;
  l3 = 0;
  l4 = 0;
  r1 = 0;
  r2 = 0;
  r3 = 0;
  r4 = 0;

  resetFilter() {
    this.l1 = this.l2 = this.l3 = this.l4 = 0;
    this.r1 = this.r2 = this.r3 = this.r4 = 0;
    this.g = -1;
  }
}

/** Two delay lines swept in opposite directions, one for each side */
class Chorus {
  private readonly left: Float64Array;
  private readonly right: Float64Array;
  private readonly mask: number;
  private write = 0;
  private phase = 0;
  private sweep = 0;

  constructor(private readonly rate: number) {
    const size = 2 ** Math.ceil(Math.log2(0.03 * rate));
    this.left = new Float64Array(size);
    this.right = new Float64Array(size);
    this.mask = size - 1;
  }

  reset() {
    this.left.fill(0);
    this.right.fill(0);
    this.sweep = 0;
  }

  process(l: Float64Array, r: Float64Array, length: number, amount: number, hz: number) {
    const { left, right, mask, rate } = this;
    this.phase += (length * hz) / rate;
    this.phase -= Math.floor(this.phase);
    const depth = (0.001 + 0.0025 * amount) * rate;
    const base = CHORUS_BASE_SECONDS * rate;
    const target = depth * Math.sin(2 * Math.PI * this.phase);
    const slope = (target - this.sweep) / length;
    const wet = 0.85 * amount;
    const dry = 1 / Math.sqrt(1 + wet * wet);
    let { write, sweep } = this;
    for (let i = 0; i < length; i++) {
      sweep += slope;
      left[write] = l[i];
      right[write] = r[i];
      let at = write - base - sweep;
      let index = Math.floor(at);
      let part = at - index;
      const a = left[index & mask];
      const wetLeft = a + part * (left[(index + 1) & mask] - a);
      at = write - base + sweep;
      index = Math.floor(at);
      part = at - index;
      const b = right[index & mask];
      const wetRight = b + part * (right[(index + 1) & mask] - b);
      l[i] = dry * (l[i] + wet * wetLeft);
      r[i] = dry * (r[i] + wet * wetRight);
      write = (write + 1) & mask;
    }
    this.write = write;
    this.sweep = sweep;
  }
}

/** Echoes that alternate between the sides and lose treble and bass on the way */
class Echo {
  private readonly left: Float64Array;
  private readonly right: Float64Array;
  private readonly mask: number;
  private readonly slew: number;
  private readonly damping: number;
  private readonly rumble: number;
  private write = 0;
  private time = 0;
  private lowLeft = 0;
  private lowRight = 0;
  private bass = 0;

  constructor(rate: number) {
    const size = 2 ** Math.ceil(Math.log2(MAX_DELAY_SECONDS * rate + 4));
    this.left = new Float64Array(size);
    this.right = new Float64Array(size);
    this.mask = size - 1;
    this.slew = 1 - Math.exp(-1 / (DELAY_SLEW_SECONDS * rate));
    this.damping = 1 - Math.exp((-2 * Math.PI * 5500) / rate);
    this.rumble = 1 - Math.exp((-2 * Math.PI * 140) / rate);
  }

  reset() {
    this.left.fill(0);
    this.right.fill(0);
    this.lowLeft = this.lowRight = this.bass = 0;
    this.time = 0;
  }

  process(
    l: Float64Array,
    r: Float64Array,
    length: number,
    mix: number,
    feedback: number,
    samples: number,
  ) {
    const { left, right, mask, slew, damping, rumble } = this;
    // The first echo comes at the set time. Only a change while echoes run bends their pitch.
    if (!this.time) this.time = samples;
    let { write, time, lowLeft, lowRight, bass } = this;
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
    this.time = time;
    this.lowLeft = lowLeft;
    this.lowRight = lowRight;
    this.bass = bass;
  }
}

export class Otava {
  private values: Record<string, number>;
  private readonly smooth: Record<string, number> = {};
  private queue: OtavaNote[] = [];
  private readonly voices = Array.from({ length: SLOTS }, () => new Voice());
  private born = 0;
  private seed = 0x2f6e2b1;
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
  private osc2Mod = 0;
  private filterType = 0;
  private dip = 1;
  private dipping = 0;
  private readonly dipStep: number;

  private lfoPhase = 0;
  private lfoHold = 0;
  private tremolo = 1;

  // What a block of every voice shares
  private readonly ratios = new Float64Array(6).fill(1);
  /** Where each gain is at the end of the block, where it started and its step a sample */
  private readonly aim = new Float64Array(RAMPS);
  private readonly now = new Float64Array(RAMPS);
  private readonly from = new Float64Array(RAMPS);
  private readonly stride = new Float64Array(RAMPS);
  /** The first block after a rest starts where the controls are. */
  private rested = true;
  private osc2Ratio = 1;
  private transpose = 0;
  private lfoSemitones = 0;
  private cutoffOctaves = 0;
  private lfoOctaves = 0;
  private attack = 1;
  private decay = 1;
  private release = 1;
  private filterAttack = 1;
  private filterDecay = 1;
  private filterRelease = 1;
  private readonly stealStep: number;
  private readonly velocitySlew: number;

  private readonly slew: Float64Array;
  private readonly tremoloSlew: Float64Array;
  private readonly a = new Float64Array(CHUNK);
  private readonly b = new Float64Array(CHUNK);
  private readonly c = new Float64Array(CHUNK);
  private readonly e = new Float64Array(CHUNK);
  private readonly m = new Float64Array(CHUNK);
  private readonly busLeft = new Float64Array(CHUNK);
  private readonly busRight = new Float64Array(CHUNK);
  private tiltLeft1 = 0;
  private tiltLeft2 = 0;
  private tiltRight1 = 0;
  private tiltRight2 = 0;
  private readonly chorus: Chorus;
  private readonly echo: Echo;

  private readonly bpm: number;

  constructor(
    private readonly rate: number,
    bpm = 120,
    values: OtavaValues = {},
  ) {
    this.bpm = bpm > 0 && Number.isFinite(bpm) ? bpm : 120;
    this.values = { ...OTAVA_INITIAL, ...values };
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.dipStep = 1 / (SWITCH_SECONDS * rate);
    this.stealStep = 1 / (STEAL_SECONDS * rate);
    this.velocitySlew = 1 - Math.exp(-1 / (TREMOLO_SECONDS * rate));
    const table = (seconds: number) =>
      Float64Array.from({ length: CHUNK + 1 }, (_, n) => 1 - Math.exp(-n / (seconds * rate)));
    this.slew = table(SMOOTHING_SECONDS);
    this.tremoloSlew = table(TREMOLO_SECONDS);
    this.chorus = new Chorus(rate);
    this.echo = new Echo(rate);
    this.envelopes();
  }

  /** Turn the controls. Knobs move smoothly, and switches of the sound wait for a short dip. */
  set(values: OtavaValues) {
    for (const [id, value] of Object.entries(values)) {
      if (id in OTAVA_INITIAL && Number.isFinite(value)) this.values[id] = value;
    }
    this.envelopes();
  }

  turn(id: string, value: number) {
    this.set({ [id]: value });
  }

  /** Add notes. A note that already sounds only takes its new end. */
  add(notes: readonly OtavaNote[]) {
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

  /** Forget every note and fade everything that sounds, the echoes too, in a few milliseconds. */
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
    const { values, rate } = this;
    // The attack arrives in its time. Decay and release cover 95% of the way in theirs.
    const rise = (id: string) =>
      1 -
      Math.exp(-Math.log(ATTACK_TARGET / (ATTACK_TARGET - 1)) / (attackSeconds(values[id]) * rate));
    const fall = (id: string) => 1 - Math.exp(-3 / (decaySeconds(values[id]) * rate));
    this.attack = rise('aAttack');
    this.decay = fall('aDecay');
    this.release = fall('aRelease');
    this.filterAttack = rise('fAttack');
    this.filterDecay = fall('fDecay');
    this.filterRelease = fall('fRelease');
  }

  private random() {
    this.seed = scramble(this.seed);
    return (this.seed >>> 0) / 4294967296;
  }

  /** Whether a switch of the sound was turned. A change of these would click at once. */
  private switched() {
    const { values } = this;
    return (
      this.osc1Wave !== Math.round(values.osc1Wave) ||
      this.osc2Wave !== Math.round(values.osc2Wave) ||
      this.osc2Mod !== Math.round(values.osc2Mod) ||
      this.filterType !== Math.round(values.filterType)
    );
  }

  private applySwitches() {
    const { values } = this;
    const type = this.filterType;
    this.osc1Wave = Math.round(values.osc1Wave);
    this.osc2Wave = Math.round(values.osc2Wave);
    this.osc2Mod = Math.round(values.osc2Mod);
    this.filterType = Math.round(values.filterType);
    if (type !== this.filterType) for (const voice of this.voices) voice.resetFilter();
  }

  private wake() {
    this.asleep = false;
    this.quiet = 0;
    // Nothing sounds, so the controls can jump to where they were turned.
    for (const id of SMOOTHED) this.smooth[id] = this.values[id];
    this.applySwitches();
    this.dip = 1;
    this.dipping = 0;
    this.tremolo = 1;
    this.rested = true;
  }

  private sleep() {
    this.asleep = true;
    this.cut = 0;
    for (const voice of this.voices) {
      voice.active = voice.gate = voice.fading = false;
    }
    this.chorus.reset();
    this.echo.reset();
    this.tiltLeft1 = this.tiltLeft2 = this.tiltRight1 = this.tiltRight2 = 0;
  }

  private strike(note: OtavaNote) {
    if (this.asleep) this.wake();
    const { values, voices } = this;
    const mode = Math.round(values.voiceMode);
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
      for (const candidate of voices) {
        if (!candidate.active) free ??= candidate;
        else if (candidate.fading) {
          if (!faintest || candidate.fade < faintest.fade) faintest = candidate;
        } else {
          sounding++;
          if (!oldest || candidate.born < oldest.born) oldest = candidate;
        }
      }
      if (sounding >= MAX_VOICES && oldest) oldest.fading = true;
      voice = free ?? faintest ?? voice;
      if (!free) voice.active = false;
    }

    const sounded = voice.active;
    const slide = note.slideFrom !== undefined && Number.isFinite(note.slideFrom);
    if (!sounded) {
      voice.resetFilter();
      voice.amp = 0;
      voice.filterEnv = 0;
      // The saws run free, so every note meets them at other phases.
      voice.s0 = Math.round(values.osc1Wave) === SUPER ? this.random() : 0;
      voice.s1 = this.random();
      voice.s2 = this.random();
      voice.s3 = this.random();
      voice.s4 = this.random();
      voice.s5 = this.random();
      voice.s6 = this.random();
      voice.o2 = 0;
      voice.ob = 0;
      voice.pending.fill(0);
      voice.noise = scramble(this.seed) || 1;
    }
    voice.active = voice.gate = true;
    voice.fading = false;
    voice.fade = 1;
    voice.born = ++this.born;
    voice.start = note.start;
    voice.end = note.end;
    voice.key = note.pitch;
    const glide = Math.round(glideSeconds(values.glide) * this.rate);
    if (slide && glide > 0) {
      // A sounding voice glides from where it is, which may be the middle of another glide.
      if (!sounded) voice.pitch = note.slideFrom!;
      voice.glideLeft = glide;
      voice.glideStep = (note.pitch - voice.pitch) / glide;
    } else {
      voice.pitch = note.pitch;
      voice.glideLeft = 0;
    }
    if (!(mode === LEGATO && sounded && slide)) {
      // The envelopes start again from where they are, so a note over a tail does not click.
      // A note that only glides keeps the envelopes and the velocity of the note before it.
      voice.stage = voice.filterStage = ATTACK;
      const velocity = Math.min(1, Math.max(0, note.velocity));
      voice.gain = 1 - values.velLevel * (1 - velocity * velocity);
      voice.cutoffOffset = -values.velCutoff * VELOCITY_OCTAVES * (1 - velocity);
      if (!sounded) voice.level = voice.gain;
    }
    // A tempo-synced LFO starts with the phrase, which keeps it on the grid.
    if (Math.round(values.lfoSync) > 0) {
      let held = 0;
      for (const other of voices) if (other.gate) held++;
      if (held === 1) {
        this.lfoPhase = 0;
        this.lfoHold = 2 * this.random() - 1;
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
    const { values, smooth, busLeft, busRight, rate } = this;
    const slew = this.slew[length];
    // One line for each control in SMOOTHED: looking them up by name in a loop costs more than
    // the voices do.
    smooth.detune = approach(smooth.detune, values.detune, slew);
    smooth.superMix = approach(smooth.superMix, values.superMix, slew);
    smooth.spread = approach(smooth.spread, values.spread, slew);
    smooth.pulseWidth = approach(smooth.pulseWidth, values.pulseWidth, slew);
    smooth.osc2Fine = approach(smooth.osc2Fine, values.osc2Fine, slew);
    smooth.balance = approach(smooth.balance, values.balance, slew);
    smooth.sub = approach(smooth.sub, values.sub, slew);
    smooth.level = approach(smooth.level, values.level, slew);
    smooth.cutoff = approach(smooth.cutoff, values.cutoff, slew);
    smooth.resonance = approach(smooth.resonance, values.resonance, slew);
    smooth.keyFollow = approach(smooth.keyFollow, values.keyFollow, slew);
    smooth.envDepth = approach(smooth.envDepth, values.envDepth, slew);
    smooth.fSustain = approach(smooth.fSustain, values.fSustain, slew);
    smooth.aSustain = approach(smooth.aSustain, values.aSustain, slew);
    smooth.lfoPitch = approach(smooth.lfoPitch, values.lfoPitch, slew);
    smooth.lfoFilter = approach(smooth.lfoFilter, values.lfoFilter, slew);
    smooth.lfoAmp = approach(smooth.lfoAmp, values.lfoAmp, slew);
    smooth.lfoPw = approach(smooth.lfoPw, values.lfoPw, slew);
    smooth.chorus = approach(smooth.chorus, values.chorus, slew);
    smooth.chorusRate = approach(smooth.chorusRate, values.chorusRate, slew);
    smooth.delayFeedback = approach(smooth.delayFeedback, values.delayFeedback, slew);
    smooth.delayMix = approach(smooth.delayMix, values.delayMix, slew);
    if (!this.dipping && this.switched()) this.dipping = -1;

    // The LFO, one for all voices
    const sync = Math.round(values.lfoSync);
    const hz = sync > 0 ? this.bpm / (60 * LFO_BEATS[sync]) : lfoHz(values.lfoRate);
    const phase = this.lfoPhase;
    const wave = Math.round(values.lfoWave);
    let lfo = this.lfoHold;
    if (wave === 0) lfo = phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4;
    else if (wave === 1) lfo = Math.sin(2 * Math.PI * phase);
    else if (wave === 2) lfo = 1 - 2 * phase;
    else if (wave === 3) lfo = phase < 0.5 ? 1 : -1;
    this.lfoPhase += (length * hz) / rate;
    if (this.lfoPhase >= 1) {
      this.lfoPhase -= Math.floor(this.lfoPhase);
      this.lfoHold = 2 * this.random() - 1;
    }
    this.lfoSemitones = lfo * lfoPitchSemitones(smooth.lfoPitch);
    this.lfoOctaves = lfo * smooth.lfoFilter * LFO_FILTER_OCTAVES;
    const { aim, now, from, stride } = this;
    aim[WIDTH] = Math.min(
      0.95,
      Math.max(0.05, smooth.pulseWidth + lfo * smooth.lfoPw * LFO_PULSE_WIDTH),
    );

    // Oscillators
    const cents = detuneCents(smooth.detune);
    for (let i = 0; i < 6; i++) this.ratios[i] = Math.exp(SIDE_DETUNE[i] * cents * CENT);
    // The sides rise against the centre, at one loudness whatever the mix and the spread.
    const centre = 1 - 0.5 * smooth.superMix;
    const side = 0.6 * smooth.superMix * (2 - smooth.superMix);
    const power = 1 / Math.sqrt(centre * centre + 6 * side * side);
    const spread = smooth.spread;
    const pan = 1 / Math.sqrt(1 + spread * spread);
    aim[CENTRE] = centre * power;
    aim[NEAR] = side * power * pan * (1 + spread);
    aim[FAR] = side * power * pan * (1 - spread);
    aim[OSC1] = Math.cos((smooth.balance * Math.PI) / 2);
    aim[OSC2] = Math.sin((smooth.balance * Math.PI) / 2);
    aim[SUB] = smooth.sub;
    this.osc2Ratio = Math.exp(Math.round(values.osc2Semi) * SEMITONE + smooth.osc2Fine * CENT);
    this.transpose = 12 * Math.round(values.octave);

    // Filter
    this.cutoffOctaves = Math.log2(cutoffHz(smooth.cutoff) / 20);
    const type = this.filterType;
    // Resonance lifts the level around the cutoff. The gain takes part of that back.
    if (type === LP24) {
      const q = 0.72 * 6.2 ** smooth.resonance;
      aim[DAMPING] = 1 / q;
      aim[FILTER_GAIN] = Math.sqrt(0.72 / q);
    } else {
      const q = Math.SQRT1_2 * 24 ** smooth.resonance;
      aim[DAMPING] = 1 / q;
      aim[LOW] = type === 1 ? 1 : 0;
      // Between the level of the peak and the level of the skirts, which differ by Q
      aim[BAND] = type === 2 ? 1.2 / Math.sqrt(q) : 0;
      aim[HIGH] = type === 3 ? 1 : 0;
      aim[FILTER_GAIN] = type === 2 ? 1 : (Math.SQRT1_2 / q) ** 0.25;
    }
    aim[LEVEL] = OUTPUT_LEVEL * decibelGain(smooth.level);
    for (let i = 0; i < RAMPS; i++) {
      const start = this.rested ? aim[i] : now[i];
      from[i] = start;
      stride[i] = (aim[i] - start) / length;
      now[i] = aim[i];
    }
    this.rested = false;

    busLeft.fill(0, 0, length);
    busRight.fill(0, 0, length);
    let active = false;
    for (const voice of this.voices) {
      if (!voice.active) continue;
      this.voice(voice, length);
      active ||= voice.active;
    }

    // Level, tremolo and the dip of a switch
    const target = 1 - smooth.lfoAmp * 0.5 * (1 - lfo);
    const tremoloStep = (this.tremoloSlew[length] * (target - this.tremolo)) / length;
    const levelStep = stride[LEVEL];
    let level = from[LEVEL];
    const dipStep = this.dipping * this.dipStep;
    let { tremolo, dip, tiltLeft1, tiltLeft2, tiltRight1, tiltRight2 } = this;
    for (let i = 0; i < length; i++) {
      tremolo += tremoloStep;
      level += levelStep;
      dip += dipStep;
      if (dip < 0) dip = 0;
      else if (dip > 1) dip = 1;
      const gain = level * tremolo * dip;
      const l = busLeft[i];
      const r = busRight[i];
      busLeft[i] = gain * ((1 + 2 * TILT) * tiltLeft1 - TILT * (l + tiltLeft2));
      busRight[i] = gain * ((1 + 2 * TILT) * tiltRight1 - TILT * (r + tiltRight2));
      tiltLeft2 = tiltLeft1;
      tiltLeft1 = l;
      tiltRight2 = tiltRight1;
      tiltRight1 = r;
    }
    this.tremolo = tremolo;
    this.dip = dip;
    this.tiltLeft1 = tiltLeft1;
    this.tiltLeft2 = tiltLeft2;
    this.tiltRight1 = tiltRight1;
    this.tiltRight2 = tiltRight2;
    if (this.dipping < 0 && dip === 0) {
      this.applySwitches();
      this.dipping = 1;
    } else if (this.dipping > 0 && dip === 1) this.dipping = 0;

    // Effects
    this.chorus.process(busLeft, busRight, length, smooth.chorus, chorusHz(smooth.chorusRate));
    const beats = DELAY_BEATS[Math.round(values.delayTime)] ?? DELAY_BEATS[0];
    const delay = Math.min((MAX_DELAY_SECONDS - 0.01) * rate, ((beats * 60) / this.bpm) * rate);
    // The lines fill even while the echoes are turned down, so that turning them up brings
    // them in softly and not from the middle of a note.
    const feedback = smooth.delayFeedback * MAX_FEEDBACK;
    this.echo.process(busLeft, busRight, length, smooth.delayMix, feedback, delay);
    const echoes = smooth.delayMix > 0 || values.delayMix > 0;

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
    // Both delay lines have passed through the output once it has been quiet for this long.
    if (!active && this.quiet > 0.05 * rate + (echoes ? 2 * delay : 0)) this.sleep();
  }

  /** Add a block of one voice to the bus. */
  private voice(v: Voice, length: number) {
    const { rate, a, b, c, e, m, busLeft, busRight, from, stride } = this;
    const width = this.now[WIDTH];
    const widthStep = stride[WIDTH];

    // Pitch
    if (v.glideLeft > 0) {
      const steps = Math.min(length, v.glideLeft);
      v.pitch += v.glideStep * steps;
      v.glideLeft -= steps;
      if (v.glideLeft <= 0) v.pitch = v.key;
    }
    const hz = 440 * Math.exp((v.pitch + this.transpose + this.lfoSemitones - 69) * SEMITONE);
    const d0 = Math.min(MAX_STEP, hz / rate);
    const i0 = 1 / d0;

    // Oscillator 1 into `a` and `b`, the two sides. `m` keeps its phase for sync.
    let p0 = v.s0;
    const wave = this.osc1Wave;
    if (wave === SUPER) {
      const { ratios } = this;
      const centreStep = stride[CENTRE];
      const nearStep = stride[NEAR];
      const farStep = stride[FAR];
      let centreGain = from[CENTRE];
      let nearGain = from[NEAR];
      let farGain = from[FAR];
      const d1 = Math.min(MAX_STEP, d0 * ratios[0]);
      const d2 = Math.min(MAX_STEP, d0 * ratios[1]);
      const d3 = Math.min(MAX_STEP, d0 * ratios[2]);
      const d4 = Math.min(MAX_STEP, d0 * ratios[3]);
      const d5 = Math.min(MAX_STEP, d0 * ratios[4]);
      const d6 = Math.min(MAX_STEP, d0 * ratios[5]);
      const i1 = 1 / d1;
      const i2 = 1 / d2;
      const i3 = 1 / d3;
      const i4 = 1 / d4;
      const i5 = 1 / d5;
      const i6 = 1 / d6;
      let { s1: p1, s2: p2, s3: p3, s4: p4, s5: p5, s6: p6 } = v;
      for (let i = 0; i < length; i++) {
        p0 += d0;
        if (p0 >= 1) p0 -= 1;
        p1 += d1;
        if (p1 >= 1) p1 -= 1;
        p2 += d2;
        if (p2 >= 1) p2 -= 1;
        p3 += d3;
        if (p3 >= 1) p3 -= 1;
        p4 += d4;
        if (p4 >= 1) p4 -= 1;
        p5 += d5;
        if (p5 >= 1) p5 -= 1;
        p6 += d6;
        if (p6 >= 1) p6 -= 1;
        centreGain += centreStep;
        nearGain += nearStep;
        farGain += farStep;
        const middle = centreGain * saw(p0, d0, i0);
        const near = saw(p1, d1, i1) + saw(p3, d3, i3) + saw(p5, d5, i5);
        const far = saw(p2, d2, i2) + saw(p4, d4, i4) + saw(p6, d6, i6);
        a[i] = middle + nearGain * near + farGain * far;
        b[i] = middle + farGain * near + nearGain * far;
        m[i] = p0;
      }
      v.s1 = p1;
      v.s2 = p2;
      v.s3 = p3;
      v.s4 = p4;
      v.s5 = p5;
      v.s6 = p6;
    } else if (wave === SAW) {
      for (let i = 0; i < length; i++) {
        p0 += d0;
        if (p0 >= 1) p0 -= 1;
        m[i] = p0;
        a[i] = b[i] = saw(p0, d0, i0);
      }
    } else if (wave === PULSE) {
      let moving = from[WIDTH];
      for (let i = 0; i < length; i++) {
        p0 += d0;
        if (p0 >= 1) p0 -= 1;
        m[i] = p0;
        moving += widthStep;
        a[i] = b[i] = pulse(p0, d0, i0, moving);
      }
    } else if (wave === TRIANGLE) {
      for (let i = 0; i < length; i++) {
        p0 += d0;
        if (p0 >= 1) p0 -= 1;
        m[i] = p0;
        a[i] = b[i] = triangle(p0, d0, i0);
      }
    } else {
      let state = v.noise;
      for (let i = 0; i < length; i++) {
        p0 += d0;
        if (p0 >= 1) p0 -= 1;
        m[i] = p0;
        state = scramble(state);
        a[i] = b[i] = NOISE_LEVEL * (state / 2147483648);
      }
      v.noise = state;
    }
    v.s0 = p0;

    // Oscillator 2 and the sub oscillator into `c`, which both sides share
    const mod = this.osc2Mod;
    if (this.now[OSC2] > 1e-4 || from[OSC2] > 1e-4) {
      const gainStep = stride[OSC2];
      let osc2Gain = from[OSC2];
      const shape = this.osc2Wave;
      const d = Math.min(MAX_STEP, d0 * this.osc2Ratio);
      const inv = 1 / d;
      let p = v.o2;
      if (mod === SYNC) {
        // Oscillator 1 starts the wave of oscillator 2 again. That cuts a step into the wave at
        // a moment that the phase alone does not tell, so here every edge is placed by its
        // time, into the two samples before it and the two after. For that this oscillator
        // runs two samples late.
        const q = v.pending;
        for (let i = 0; i < length; i++) {
          const master = m[i];
          if (master < d0) {
            const since = master * i0;
            const to = p + (1 - since) * d;
            cross(q, shape, p, to, d, inv, since, width);
            const was = to < 1 ? to : to - 1;
            placeStep(q, since, naive(shape, 0, width) - naive(shape, was, width));
            // The triangle starts upwards again. Coming down, that is a corner as well.
            if (shape === 2 && was >= 0.5) placeCorner(q, since, 8 * d);
            p = since * d;
            cross(q, shape, 0, p, d, inv, 0, width);
          } else {
            const to = p + d;
            cross(q, shape, p, to, d, inv, 0, width);
            p = to < 1 ? to : to - 1;
          }
          osc2Gain += gainStep;
          c[i] = osc2Gain * q[0];
          q[0] = q[1];
          q[1] = q[2] + naive(shape, p, width);
          q[2] = q[3];
          q[3] = 0;
        }
      } else if (shape === 0) {
        for (let i = 0; i < length; i++) {
          p += d;
          if (p >= 1) p -= 1;
          osc2Gain += gainStep;
          c[i] = osc2Gain * saw(p, d, inv);
        }
      } else if (shape === 1) {
        let moving = from[WIDTH];
        for (let i = 0; i < length; i++) {
          p += d;
          if (p >= 1) p -= 1;
          osc2Gain += gainStep;
          moving += widthStep;
          c[i] = osc2Gain * pulse(p, d, inv, moving);
        }
      } else {
        for (let i = 0; i < length; i++) {
          p += d;
          if (p >= 1) p -= 1;
          osc2Gain += gainStep;
          c[i] = osc2Gain * triangle(p, d, inv);
        }
      }
      v.o2 = p;
      if (mod === RING) for (let i = 0; i < length; i++) c[i] *= 0.5 * (a[i] + b[i]);
    } else c.fill(0, 0, length);
    if (this.now[SUB] > 1e-4 || from[SUB] > 1e-4) {
      // A square an octave below oscillator 1
      const d = 0.5 * d0;
      const inv = 1 / d;
      const gainStep = stride[SUB];
      let subGain = from[SUB];
      let p = v.ob;
      for (let i = 0; i < length; i++) {
        p += d;
        if (p >= 1) p -= 1;
        subGain += gainStep;
        c[i] += subGain * pulse(p, d, inv, 0.5);
      }
      v.ob = p;
    }

    // Amp envelope into `e`
    const sustain = this.smooth.aSustain;
    const { attack, decay, release, stealStep, velocitySlew } = this;
    const { gain, fading } = v;
    let { amp, stage, fade, level } = v;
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
        fade -= stealStep;
        if (fade < 0) fade = 0;
      }
      // A note of another velocity on a sounding voice moves the level over a few milliseconds.
      level += velocitySlew * (gain - level);
      e[i] = amp * fade * level;
    }
    v.level = Math.abs(gain - level) < 1e-9 ? gain : level;
    v.amp = amp;
    v.stage = stage;
    v.fade = fade;
    // A voice with no sustain is over when its decay is, though the key is still down.
    if ((amp === 0 && stage !== ATTACK) || fade === 0) v.active = v.gate = false;

    // Filter envelope, at the end of the block
    const filterSustain = this.smooth.fSustain;
    const { filterAttack, filterDecay, filterRelease } = this;
    let { filterEnv, filterStage } = v;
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
    v.filterEnv = filterEnv;
    v.filterStage = filterStage;

    // Filter: a state variable filter in its trapezoidal form, which stays stable while the
    // cutoff moves. The tangent of the cutoff runs in a straight line through the block.
    const { smooth } = this;
    const octaves =
      this.cutoffOctaves +
      (smooth.keyFollow * (v.pitch + this.transpose - 60)) / 12 +
      smooth.envDepth * ENV_OCTAVES * filterEnv +
      v.cutoffOffset +
      this.lfoOctaves;
    const cutoff = Math.min(0.45 * rate, Math.max(16, 20 * 2 ** octaves));
    const tangent = Math.tan((Math.PI * cutoff) / rate);
    let g = v.g < 0 ? tangent : v.g;
    const slope = (tangent - g) / length;
    const dampingStep = stride[DAMPING];
    const osc1Step = stride[OSC1];
    const gainStep = stride[FILTER_GAIN];
    let k = from[DAMPING];
    let osc1Gain = from[OSC1];
    let filterGain = from[FILTER_GAIN];
    let { l1, l2, r1, r2 } = v;
    if (this.filterType === LP24) {
      let { l3, l4, r3, r4 } = v;
      for (let i = 0; i < length; i++) {
        g += slope;
        k += dampingStep;
        osc1Gain += osc1Step;
        filterGain += gainStep;
        const a1 = 1 / (1 + g * (g + k));
        const a2 = g * a1;
        const a3 = g * a2;
        const shared = c[i];
        const level = e[i] * filterGain;
        let v3 = a[i] * osc1Gain + shared - l2;
        let v1 = a1 * l1 + a2 * v3;
        let v2 = l2 + a2 * l1 + a3 * v3;
        l1 = v1 + v1 - l1;
        l2 = v2 + v2 - l2;
        v3 = v2 - l4;
        v1 = a1 * l3 + a2 * v3;
        v2 = l4 + a2 * l3 + a3 * v3;
        l3 = v1 + v1 - l3;
        l4 = v2 + v2 - l4;
        busLeft[i] += v2 * level;
        v3 = b[i] * osc1Gain + shared - r2;
        v1 = a1 * r1 + a2 * v3;
        v2 = r2 + a2 * r1 + a3 * v3;
        r1 = v1 + v1 - r1;
        r2 = v2 + v2 - r2;
        v3 = v2 - r4;
        v1 = a1 * r3 + a2 * v3;
        v2 = r4 + a2 * r3 + a3 * v3;
        r3 = v1 + v1 - r3;
        r4 = v2 + v2 - r4;
        busRight[i] += v2 * level;
      }
      v.l3 = l3;
      v.l4 = l4;
      v.r3 = r3;
      v.r4 = r4;
    } else {
      const lowStep = stride[LOW];
      const bandStep = stride[BAND];
      const highStep = stride[HIGH];
      let lowMix = from[LOW];
      let bandMix = from[BAND];
      let highMix = from[HIGH];
      for (let i = 0; i < length; i++) {
        lowMix += lowStep;
        bandMix += bandStep;
        highMix += highStep;
        g += slope;
        k += dampingStep;
        osc1Gain += osc1Step;
        filterGain += gainStep;
        const a1 = 1 / (1 + g * (g + k));
        const a2 = g * a1;
        const a3 = g * a2;
        const shared = c[i];
        const level = e[i] * filterGain;
        let x = a[i] * osc1Gain + shared;
        let v3 = x - l2;
        let v1 = a1 * l1 + a2 * v3;
        let v2 = l2 + a2 * l1 + a3 * v3;
        l1 = v1 + v1 - l1;
        l2 = v2 + v2 - l2;
        busLeft[i] += (lowMix * v2 + bandMix * v1 + highMix * (x - k * v1 - v2)) * level;
        x = b[i] * osc1Gain + shared;
        v3 = x - r2;
        v1 = a1 * r1 + a2 * v3;
        v2 = r2 + a2 * r1 + a3 * v3;
        r1 = v1 + v1 - r1;
        r2 = v2 + v2 - r2;
        busRight[i] += (lowMix * v2 + bandMix * v1 + highMix * (x - k * v1 - v2)) * level;
      }
    }
    v.g = g;
    v.l1 = l1;
    v.l2 = l2;
    v.r1 = r1;
    v.r2 = r2;
  }
}
