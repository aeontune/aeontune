/**
 * Signal model of Turso: a mono bass for rhythmic lines, played from ordinary notes.
 *
 * Plain TypeScript without Web Audio or DOM types, so the same class runs in an AudioWorklet and
 * in Node for tests and measurements. Three layers play every note:
 *
 *   sub     sine ─────────────────────────────────────────────── gate ─┐
 *   body    2 oscillators ─ ladder ─ level ─ drive (all 4x) ─ low cut ─┼─ width ─ volume ─ out
 *   attack  knock, pick, slap or blip ─────────────────────────────────┘
 *
 * The sub has the same level for every note. The body and the attack follow the velocity, the
 * length and the accents of the notes.
 */
import {
  ACCENT_DECIBELS,
  ACCENT_OCTAVES,
  ACCENT_VELOCITY,
  BUILD_OCTAVES,
  DRIVE_DECIBELS,
  ENVELOPE_OCTAVES,
  GHOST_VELOCITIES,
  LFO_TURNS,
  MUTE_STEPS,
  PLAIN_VELOCITY,
  SECOND_SEMITONES,
  TURSO_LANES,
  TURSO_PARAMS,
  VELOCITY_DECIBELS,
  VELOCITY_OCTAVES,
  WOBBLE_OCTAVES,
  attackHz,
  attackSeconds,
  bodySeconds,
  clickSeconds,
  cutoffHz,
  decaySeconds,
  detuneCents,
  glideSeconds,
  lowCutHz,
  muteSeconds,
  releaseSeconds,
  toneHz,
} from './params.js';

export interface TursoNote {
  /** Seconds on the clock that `render` is called with */
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** The pitch that a connected note slides from, without a new attack */
  readonly slideFrom?: number;
}

export type TursoValues = Readonly<Record<string, number>>;
export type TursoLane = (typeof TURSO_LANES)[number];
/** Control positions for every sample of a block, or one for the whole block */
export type TursoLanes = Partial<Record<TursoLane, Float32Array>>;

const P = Object.fromEntries(TURSO_PARAMS.map(({ id }, index) => [id, index])) as Record<
  string,
  number
>;
/** Switches count from the next note, and knobs move smoothly. */
const SWITCHES = TURSO_PARAMS.map(({ options }) => !!options);

/** Samples between two looks at the controls */
const STEP = 8;
const MAX_QUEUE = 4096;
const OVERSAMPLING = 4;
const SMOOTHING_SECONDS = 0.008;
/** Seconds in which a jump in the level or tone of a connected note is smoothed */
const FEEL_SECONDS = 0.006;
const CUT_SECONDS = 0.004;
/** Seconds in which what is left of the note before fades under the sub of a new one */
const RESIDUE_SECONDS = 0.0025;
const SUB_ATTACK_SECONDS = 0.002;
const SUB_RELEASE_SECONDS = 0.018;
/** How much an accent warms the next ones, and how fast that cools */
const HEAT_SHARE = 0.45;
const HEAT_SECONDS = 0.35;
/** What the heat is before an accent in a long row of sixteenths at 125 beats a minute */
const HEAT_FULL = 0.5;
/**
 * A note can still be slid from for so many seconds after its end, because the end of a note and
 * the start of the next are the same moment and rounding may part them by a sample.
 */
const SLIDE_GRACE_SECONDS = 0.002;
/** The lowest note of the steady sub, E1. It stays in the octave from there. */
const STEADY_PITCH = 28;
const LOWEST_PITCH = 12;
const HIGHEST_PITCH = 96;
const QUIET = 1e-6;

const TAU = 2 * Math.PI;
/** Natural logarithm of ten: an envelope time counts to a tenth */
const TENTH = Math.log(10);
const gain = (decibels: number) => 10 ** (decibels / 20);
const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const clamp = (value: number, low: number, high: number) =>
  value < low ? low : value > high ? high : value;

/** The hyperbolic tangent to within 2.5%, and flat beyond 3 */
function soft(x: number) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  return (x * (27 + x * x)) / (27 + 9 * x * x);
}

const KNEE = 0.75;
/** The output as it is up to the knee, and rounded off towards full scale above it */
function ceiling(x: number) {
  if (x > KNEE) return KNEE + (1 - KNEE) * Math.tanh((x - KNEE) / (1 - KNEE));
  if (x < -KNEE) return -KNEE - (1 - KNEE) * Math.tanh((-x - KNEE) / (1 - KNEE));
  return x;
}

/** Takes the corner off a step in a wave. `t` is the phase and `dt` its step. */
function blep(t: number, dt: number) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

const RING = 32;
const RING_MASK = RING - 1;

/** Halves the sample rate with a half-band filter: a windowed sinc with every second tap zero */
class Halver {
  private readonly taps: Float64Array;
  private readonly ring = new Float64Array(RING);
  private at = 0;

  constructor(private readonly pairs: number) {
    const taps = Float64Array.from({ length: pairs }, (_, i) => {
      const k = 2 * i + 1;
      const x = k / (2 * pairs);
      // A Blackman window
      const window = 0.42 + 0.5 * Math.cos(Math.PI * x) + 0.08 * Math.cos(TAU * x);
      return ((i % 2 ? -1 : 1) / (Math.PI * k)) * window;
    });
    const sum = taps.reduce((total, tap) => total + tap, 0);
    this.taps = taps.map((tap) => (tap * 0.25) / sum);
  }

  next(even: number, odd: number) {
    const { ring, taps, pairs } = this;
    const at = (this.at + 2) & RING_MASK;
    this.at = at;
    ring[(at - 1) & RING_MASK] = even;
    ring[at] = odd;
    const centre = at - 2 * pairs + 1;
    let sum = 0.5 * ring[centre & RING_MASK];
    for (let i = 0; i < pairs; i++) {
      const k = 2 * i + 1;
      sum += taps[i] * (ring[(centre - k) & RING_MASK] + ring[(centre + k) & RING_MASK]);
    }
    return sum;
  }

  reset() {
    this.ring.fill(0);
  }
}

/** What a note says about its playing, worked out when it starts */
interface Feel {
  accented: boolean;
  /** Octaves of the filter and decibels of the body and the attack from the velocity */
  octaves: number;
  body: number;
  click: number;
  sub: number;
  /** From 0 for a note that rings to 1 for one that is wholly damped */
  damp: number;
}

/** Turso for one track */
export class Turso {
  private readonly target = Float64Array.from(TURSO_PARAMS, ({ initial }) => initial);
  private readonly smooth = Float64Array.from(TURSO_PARAMS, ({ initial }) => initial);
  private queue: TursoNote[] = [];
  private current?: TursoNote;
  private held = false;
  /** Samples since the current note ended */
  private released = 0;
  private feel: Feel = { accented: false, octaves: 0, body: 0, click: 0, sub: 0, damp: 0 };
  private rested = true;
  private cut = 0;

  // Pitches in semitones, and where they glide to
  private pitch = 36;
  private pitchAim = 36;
  private subPitch = 36;
  private subAim = 36;
  private glide = 1;

  // Envelopes
  private rising = false;
  private amp = 0;
  private sweep = 0;
  private accent = 0;
  private accentAim = 0;
  /** How far a row of accents has warmed the filter, and what the sounding accent got of it */
  private heat = 0;
  private lift = 0;
  private octaves = 0;
  private bodyGain = 1;
  private subGain = 1;
  private subLevel = 0;
  private subDamp = 1;
  private residue = 0;
  private subLast = 0;

  // Oscillators
  private phase1 = 0;
  private phase2 = 0;
  private modulator = 0;
  private subPhase = 0;
  private wobble = 0;

  // The ladder, and the filters behind the drive
  private readonly ladder = new Float64Array(4);
  private g = 0;
  private blockIn = 0;
  private blockOut = 0;
  private toned = 0;
  private cut1 = 0;
  private cut2 = 0;
  private readonly inner = new Halver(4);
  private readonly outer = new Halver(8);

  // The attack layer
  private clickAge = Infinity;
  private clickLevel = 0;
  private clickAim = 0;
  private clickPhase = 0;
  private clickHz = 0;
  private clickRoot = 0;
  private clickType = 0;
  private seed = 1;
  private noiseLow = 0;
  private noiseBand = 0;

  // The width: a short late copy of the body, in opposite phase on the two sides
  private readonly late: Float64Array;
  private lateAt = 0;
  private latePhase = 0;
  private lateLow = 0;

  private readonly inside: number;
  private readonly bpm: number;
  private readonly cutSamples: number;

  constructor(
    private readonly rate: number,
    bpm = 120,
    values: TursoValues = {},
  ) {
    this.bpm = bpm > 0 && Number.isFinite(bpm) ? bpm : 120;
    this.inside = rate * OVERSAMPLING;
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.late = new Float64Array(Math.ceil(0.02 * rate) + 4);
    this.set(values);
    this.smooth.set(this.target);
  }

  /** Turn the controls. Knobs move smoothly, and the switches count from the next note. */
  set(values: TursoValues) {
    for (const [id, value] of Object.entries(values)) {
      if (Object.hasOwn(P, id) && Number.isFinite(value)) this.target[P[id]] = value;
    }
  }

  /** Add notes. They may come in any order. */
  add(notes: readonly TursoNote[]) {
    for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0 && this.queue[index - 1].start > note.start) index--;
      this.queue.splice(index, 0, note);
    }
  }

  /** Forget the notes that have not started. The sounding note runs to its end. */
  clear() {
    this.queue = [];
  }

  /** Forget every note and fade what sounds in a few milliseconds. */
  silence() {
    this.queue = [];
    if (!this.rested && !this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.rested && !this.queue.length;
  }

  private reset() {
    this.current = undefined;
    this.held = false;
    this.rising = false;
    this.amp = this.sweep = this.accent = this.accentAim = this.lift = 0;
    this.subLevel = this.residue = this.subLast = 0;
    this.phase1 = this.phase2 = this.modulator = this.subPhase = this.wobble = 0;
    this.ladder.fill(0);
    this.g = 0;
    this.blockIn = this.blockOut = this.toned = this.cut1 = this.cut2 = 0;
    this.inner.reset();
    this.outer.reset();
    this.clickAge = Infinity;
    this.clickLevel = this.clickAim = this.noiseLow = this.noiseBand = 0;
    this.late.fill(0);
    this.latePhase = this.lateLow = 0;
    this.rested = true;
  }

  /** Read the playing from the velocity and the length of a note. */
  private read(note: TursoNote): Feel {
    const { target } = this;
    const velocity = clamp(note.velocity, 0, 1);
    const accented = velocity >= ACCENT_VELOCITY;
    // 0 for a plain note, 0.13 for the loudest one without an accent and -0.87 for the softest
    const force = (Math.min(velocity, ACCENT_VELOCITY) - PLAIN_VELOCITY) / ACCENT_VELOCITY;
    const [whole, none] = GHOST_VELOCITIES;
    const ghost = target[P.ghost] * clamp((none - velocity) / (none - whole), 0, 1);
    // The shorter a note is under the limit of the Mute switch, the more it is damped.
    const limit = MUTE_STEPS[clamp(Math.round(target[P.muteMode]), 0, MUTE_STEPS.length - 1)];
    const steps = ((note.end - note.start) * this.bpm) / 15;
    const muted =
      limit === Infinity ? 1 : limit ? clamp((1.02 * limit - steps) / (0.5 * limit), 0, 1) : 0;
    const damp = Math.max(ghost, muted);
    const level =
      VELOCITY_DECIBELS * target[P.velocityLevel] * force +
      (accented ? ACCENT_DECIBELS * target[P.accent] : 0);
    return {
      accented,
      octaves: VELOCITY_OCTAVES * target[P.velocityTone] * force - 0.6 * muted - 0.8 * ghost,
      body: gain(level - 7 * ghost),
      // A ghost note is mostly the finger on the string, so the attack falls by less.
      click: gain(level + 3 * ghost + (accented ? target[P.accent] : 0)),
      sub: gain(target[P.subFeel] * (0.6 * VELOCITY_DECIBELS * force * 0.5 - 8 * ghost)),
      damp,
    };
  }

  private strike(note: TursoNote) {
    const { target, rate } = this;
    const open =
      this.current && (this.held || this.released <= SLIDE_GRACE_SECONDS * rate) && !this.rested;
    const slide = note.slideFrom !== undefined && open;
    const feel = this.read(note);
    this.feel = feel;
    this.current = note;
    this.held = true;
    this.released = 0;
    const pitch = clamp(note.pitch, LOWEST_PITCH, HIGHEST_PITCH);
    this.pitchAim = pitch;
    const octave = Math.round(target[P.subOctave]);
    this.subAim =
      octave === 2
        ? STEADY_PITCH + ((((pitch - STEADY_PITCH) % 12) + 12) % 12)
        : octave === 1
          ? pitch - 12
          : pitch;
    // The capacitor of a TB-303 in short: every accent leaves a charge that lifts the next one.
    if (feel.accented) {
      this.lift = Math.min(1, this.heat / HEAT_FULL) * target[P.buildUp];
      this.heat += HEAT_SHARE * (1 - this.heat);
    }
    this.accentAim = feel.accented ? 1 : 0;
    if (slide) {
      this.glide = 1 - Math.exp(-3 / (glideSeconds(target[P.glide]) * rate));
      // An accent that is slid to opens the filter again, without a new attack.
      if (feel.accented) this.sweep = Math.max(this.sweep, 0.6);
      return;
    }
    this.glide = 1;
    this.pitch = this.pitchAim;
    this.subPitch = this.subAim;
    this.accent = this.accentAim;
    this.octaves = feel.octaves;
    this.bodyGain = feel.body;
    this.subGain = feel.sub;
    this.subDamp = 1;
    if (this.rested) {
      this.reset();
      this.current = note;
      this.held = true;
      this.accent = this.accentAim = feel.accented ? 1 : 0;
      if (feel.accented) this.lift = Math.min(1, this.lift);
      this.rested = false;
      this.smooth.set(target);
    }
    // Every note starts at the same place of the waves, so that all of them hit alike and the
    // body stands in step with the sub.
    this.residue = this.subLast;
    this.subPhase = 0;
    this.phase1 = 0;
    this.phase2 = 0;
    this.modulator = 0;
    this.wobble = 0;
    this.sweep = 1;
    this.rising = true;
    // The attack layer
    this.clickType = Math.round(target[P.clickType]);
    this.clickAge = 0;
    this.clickAim = feel.click * (1 + 0.6 * (feel.accented ? this.lift : 0));
    this.clickPhase = 0;
    this.clickRoot = hertz(pitch);
    this.clickHz = attackHz(target[P.clickTone]);
    this.noiseLow = this.noiseBand = 0;
    // The same note always gets the same noise, also in a loop and after a seek.
    this.seed = (0x6d2b79f5 ^ Math.imul(Math.round(pitch * 8) + 1, 0x9e3779b1)) | 1;
  }

  /** Render into two channels, whose first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number, lanes?: TursoLanes) {
    const { rate, queue } = this;
    const frames = left.length;
    // An event is due at the first sample whose middle is at or after it. Half a sample of
    // tolerance keeps rounding from moving an onset.
    const origin = time * rate + 0.5;
    let position = 0;
    while (position < frames) {
      let length = Math.min(STEP - (position % STEP), frames - position);
      if (this.cut > 0) length = Math.min(length, this.cut);
      else {
        while (this.queue.length && Math.ceil(queue[0].start * rate - origin) <= position) {
          this.strike(queue.shift()!);
        }
        let next = queue.length ? Math.ceil(queue[0].start * rate - origin) : Infinity;
        if (this.held && this.current) {
          const end = Math.ceil(this.current.end * rate - origin);
          if (end <= position) this.held = false;
          else next = Math.min(next, end);
        }
        if (next - position < length) length = next - position;
      }
      // The heat of the accents cools also in a rest.
      this.heat *= Math.exp(-length / (HEAT_SECONDS * rate));
      if (this.rested) {
        left.fill(0, position, position + length);
        right.fill(0, position, position + length);
      } else {
        this.block(left, right, position, length, lanes);
      }
      position += length;
    }
  }

  /** A few samples with the same controls */
  private block(
    left: Float32Array,
    right: Float32Array,
    position: number,
    length: number,
    lanes?: TursoLanes,
  ) {
    const { target, smooth, rate, feel, ladder, late, inner, outer, inside } = this;
    const near = 1 - Math.exp(-length / (SMOOTHING_SECONDS * rate));
    for (let i = 0; i < smooth.length; i++) {
      smooth[i] = SWITCHES[i] ? target[i] : smooth[i] + near * (target[i] - smooth[i]);
    }
    if (lanes) {
      for (const name of TURSO_LANES) {
        const lane = lanes[name];
        // A negative value is a lane that does not play.
        const value = lane?.[Math.min(position, lane.length - 1)];
        if (value !== undefined && value >= 0) smooth[P[name]] = Math.min(1, value);
      }
    }
    const { damp } = feel;
    if (!this.held) this.released += length;

    // Envelopes, as the share that is left after one sample
    const fall = (seconds: number) => Math.exp(-TENTH / (seconds * rate));
    const muteTime = muteSeconds(smooth[P.muteTime]);
    const release = fall(releaseSeconds(smooth[P.release]));
    const rise = 1 / Math.max(1, attackSeconds(smooth[P.attack]) * rate);
    const sustain = this.held ? smooth[P.sustain] * (1 - damp) : 0;
    const ringTime = bodySeconds(smooth[P.bodyDecay]);
    const ampFall = this.held ? fall(ringTime * (muteTime / ringTime) ** damp) : release;
    // An accent decays faster in the filter, as on a TB-303, and a row of them stays open longer.
    const sweepTime = decaySeconds(smooth[P.decay]) * (1 - 0.35 * this.accent * smooth[P.accent]);
    const sweepFall = fall(
      Math.max(0.01, sweepTime * (Math.min(1, muteTime / sweepTime) || 1) ** damp),
    );
    const feelNear = 1 - Math.exp(-1 / (FEEL_SECONDS * rate));

    // The filter
    this.wobble +=
      (LFO_TURNS[clamp(Math.round(target[P.wobbleRate]), 0, LFO_TURNS.length - 1)] *
        this.bpm *
        length) /
      (60 * rate);
    const swing = smooth[P.wobble] * WOBBLE_OCTAVES * (0.5 - 0.5 * Math.cos(TAU * this.wobble));
    const accented = this.accent * smooth[P.accent];
    const corner =
      cutoffHz(smooth[P.cutoff]) *
      2 **
        (this.octaves +
          swing +
          smooth[P.track] * ((this.pitch - 36) / 12) +
          this.sweep *
            (ENVELOPE_OCTAVES * smooth[P.envMod] +
              accented * (ACCENT_OCTAVES + BUILD_OCTAVES * this.lift)) +
          accented * BUILD_OCTAVES * 0.35 * this.lift);
    const aim = Math.tan((Math.PI * clamp(corner, 30, 0.42 * rate)) / inside);
    let g = this.g || aim;
    const gStep = (aim - g) / (length * OVERSAMPLING);
    const feedback =
      3.85 * Math.min(1, smooth[P.resonance] * (1 + 0.25 * accented * (1 + this.lift)));
    // The ladder loses its bass as the resonance rises. Part of it is put back.
    const restore = 1 + 0.55 * feedback;
    const steep = Math.round(smooth[P.slope]) === 1;

    // The drive
    const type = Math.round(smooth[P.driveType]);
    const push = gain(DRIVE_DECIBELS * smooth[P.drive]);
    const level = (x: number) =>
      type === 2 ? Math.sin(Math.min(1.5, x)) : type === 1 ? x / Math.sqrt(1 + x * x) : soft(x);
    // Half of what the playing does to the level comes before the drive, where it changes the
    // tone, and half behind it. The level of a plain note stays as the drive is turned up.
    const steady = 0.45 / level(0.45 * push);
    const lean = type === 0 ? 0.12 * Math.min(1, smooth[P.drive] * 3) : 0;
    const leanOut = soft(lean);
    const block = Math.exp((-TAU * 12) / inside);
    const toneNear = 1 - Math.exp((-TAU * Math.min(toneHz(smooth[P.tone]), 0.4 * rate)) / inside);
    const lowCut = 1 - Math.exp((-TAU * lowCutHz(smooth[P.lowCut])) / rate);

    // The oscillators
    const wave = Math.round(smooth[P.wave]);
    const shape = smooth[P.shape];
    const second = smooth[P.second];
    const mixed = 1 / Math.sqrt(1 + second * second);
    const spread = detuneCents(smooth[P.detune]) / 100;
    const interval =
      SECOND_SEMITONES[clamp(Math.round(smooth[P.interval]), 0, SECOND_SEMITONES.length - 1)];
    const duty = 0.5 - 0.45 * shape;
    const force = clamp(1 + 0.35 * this.octaves + 0.5 * accented, 0.15, 2);
    const index = wave >= 3 ? (0.25 + 4.5 * shape * shape) * force * (0.15 + 0.85 * this.sweep) : 0;
    const ratio = wave === 4 ? 3.53 : 2;

    // The sub
    const warmth = smooth[P.subWarmth];
    const hold = smooth[P.subHold];
    const subFalls = fall(muteTime * 1.5) ** (smooth[P.subFeel] * damp);
    const subNear =
      1 - Math.exp(-1 / ((this.held ? SUB_ATTACK_SECONDS : SUB_RELEASE_SECONDS / TENTH) * rate));
    const residueFall = Math.exp(-1 / (RESIDUE_SECONDS * rate));

    const clickFall = clickSeconds(smooth[P.clickLength]);
    const volume = 0.6 * smooth[P.volume] ** 2;
    const subVolume = 0.42 * smooth[P.sub];
    const bodyVolume = 1.7 * smooth[P.body];
    const clickVolume = 0.8 * smooth[P.click] ** 1.5;
    const width = 0.7 * smooth[P.width];
    const cutting = this.cut > 0;
    // The pitch is worked out for every sample only while it moves.
    const sliding = this.glide < 1;
    const ratio2 = second > 0 ? 2 ** ((interval + spread) / 12) : 1;
    let hz = hertz(this.pitch);
    let subHz = hertz(this.subPitch);
    const lateSlew = 1 - Math.exp((-TAU * 250) / rate);

    let loudest = 0;
    for (let i = 0; i < length; i++) {
      // Playing: a connected note moves to its own feel in a few milliseconds.
      this.accent += feelNear * (this.accentAim - this.accent);
      this.octaves += feelNear * (feel.octaves - this.octaves);
      this.bodyGain += feelNear * (feel.body - this.bodyGain);
      this.subGain += feelNear * (feel.sub - this.subGain);
      if (sliding) {
        this.pitch += this.glide * (this.pitchAim - this.pitch);
        this.subPitch += this.glide * (this.subAim - this.subPitch);
        hz = hertz(this.pitch);
        subHz = hertz(this.subPitch);
      }
      if (this.rising) {
        this.amp += rise;
        if (this.amp >= 1) {
          this.amp = 1;
          this.rising = false;
        }
        if (!this.held) this.rising = false;
      } else this.amp = sustain + (this.amp - sustain) * ampFall;
      this.sweep *= sweepFall;

      // The body, at four times the rate
      const step1 = hz / inside;
      const step2 = step1 * ratio2;
      const before = this.amp * Math.sqrt(this.bodyGain) * push * 0.5;
      let half = 0;
      let made = 0;
      for (let n = 0; n < OVERSAMPLING; n++) {
        this.phase1 += step1;
        if (this.phase1 >= 1) this.phase1 -= 1;
        this.phase2 += step2;
        if (this.phase2 >= 1) this.phase2 -= 1;
        let x = 0;
        if (wave >= 3) {
          this.modulator += step1 * ratio;
          if (this.modulator >= 1) this.modulator -= 1;
          const bend = index * Math.sin(TAU * this.modulator);
          x = Math.sin(TAU * this.phase1 + bend);
          if (second > 0) x = mixed * (x + second * Math.sin(TAU * this.phase2 + bend));
        } else {
          x = this.wave(wave, this.phase1, step1, duty, shape);
          if (second > 0)
            x = mixed * (x + second * this.wave(wave, this.phase2, step2, duty, shape));
        }

        // Ladder of four one-pole filters without a delay in its loop
        g += gStep;
        const a = 1 / (1 + g);
        const b = g * a;
        const sum =
          b * b * b * ladder[0] * a + b * b * ladder[1] * a + b * ladder[2] * a + ladder[3] * a;
        let u = soft((restore * x - feedback * sum) / (1 + feedback * b * b * b * b));
        let two = 0;
        for (let pole = 0; pole < 4; pole++) {
          const v = (u - ladder[pole]) * b;
          const y = v + ladder[pole];
          ladder[pole] = y + v;
          u = y;
          if (pole === 1) two = y;
        }
        const filtered = steep ? u : two;

        // The drive
        const driven = before * 2 * filtered + lean;
        let shaped = 0;
        if (type === 0) shaped = soft(driven) - leanOut;
        else if (type === 1) shaped = driven / Math.sqrt(1 + driven * driven);
        else shaped = Math.sin(driven);
        this.blockOut = block * (this.blockOut + shaped - this.blockIn);
        this.blockIn = shaped;
        this.toned += toneNear * (this.blockOut - this.toned);
        if (n & 1) {
          const down = inner.next(half, this.toned);
          if (n === 3) made = outer.next(made, down);
          else made = down;
        } else half = this.toned;
      }
      let body = made * steady * Math.sqrt(this.bodyGain);
      // Two gentle high-passes make room for the sub.
      this.cut1 += lowCut * (body - this.cut1);
      body -= this.cut1;
      this.cut2 += lowCut * (body - this.cut2);
      body -= this.cut2;
      body *= bodyVolume;

      // The sub
      this.subPhase += subHz / rate;
      if (this.subPhase >= 1) this.subPhase -= 1;
      this.subLevel += subNear * ((this.held ? 1 : 0) - this.subLevel);
      this.subDamp *= subFalls;
      const sine = Math.sin(TAU * this.subPhase);
      this.residue *= residueFall;
      // Warmth bends the sine a little, which adds a third harmonic for small speakers.
      const bent = sine + warmth * 0.35 * (sine * (1 - sine * sine) * 2 - 0.25 * sine);
      const sub =
        bent * this.subLevel * this.subDamp * this.subGain * (hold + (1 - hold) * this.amp) +
        this.residue;
      this.subLast = sub;

      const click = this.clickAge < Infinity ? this.nextClick(clickFall) * clickVolume : 0;

      const middle = subVolume * sub + body + click;
      let side = 0;
      if (width > 0) {
        this.latePhase += 0.31 / rate;
        if (this.latePhase >= 1) this.latePhase -= 1;
        late[this.lateAt] = body;
        const wait = (0.009 + 0.003 * Math.sin(TAU * this.latePhase)) * rate;
        const whole = Math.floor(wait);
        const size = late.length;
        const first = late[(this.lateAt - whole + size) % size];
        const other = late[(this.lateAt - whole - 1 + size) % size];
        const wet = first + (wait - whole) * (other - first);
        this.lateAt = (this.lateAt + 1) % size;
        this.lateLow += lateSlew * (wet - this.lateLow);
        side = width * (wet - this.lateLow);
      }
      let fade = volume;
      if (this.cut > 0) fade *= --this.cut / this.cutSamples;
      left[position + i] = ceiling(fade * (middle + side));
      right[position + i] = ceiling(fade * (middle - side));
      const size = Math.abs(middle) + Math.abs(side);
      if (size > loudest) loudest = size;
    }
    this.g = aim;
    const faded = cutting && this.cut === 0;
    if (faded || (!this.held && loudest < QUIET && this.amp < QUIET)) this.reset();
  }

  private wave(wave: number, phase: number, step: number, duty: number, shape: number) {
    if (wave === 0) {
      // Shape blends in a second saw half a turn away, which hollows the wave.
      const saw = 1 - 2 * phase + blep(phase, step);
      if (shape <= 0.5) return saw;
      const other = phase + 0.5 >= 1 ? phase - 0.5 : phase + 0.5;
      return saw - (2 * shape - 1) * 0.8 * (1 - 2 * other + blep(other, step));
    }
    if (wave === 1) {
      const fallen = phase - duty + (phase < duty ? 1 : 0);
      return (phase < duty ? 1 : -1) + blep(phase, step) - blep(fallen, step) - (2 * duty - 1);
    }
    // A triangle whose tops are pressed flat as Shape rises
    const at = phase + 0.25 >= 1 ? phase - 0.75 : phase + 0.25;
    const triangle = 1 - 4 * Math.abs(at - 0.5);
    return 1.15 * soft(triangle * (1 + 5 * shape)) * (1 - 0.35 * shape);
  }

  /** One sample of the attack layer */
  private nextClick(length: number) {
    const { rate } = this;
    const t = this.clickAge / rate;
    this.clickAge++;
    this.clickLevel += 0.2 * (this.clickAim - this.clickLevel);
    const envelope = Math.exp((-TENTH * t) / length);
    if (envelope < 1e-5) {
      this.clickAge = Infinity;
      this.clickLevel = 0;
      return 0;
    }
    let sound = 0;
    if (this.clickType === 0) {
      // A knock: a sine that falls to its tone from three times above
      this.clickPhase += (this.clickHz * (1 + 2 * Math.exp((-3 * TENTH * t) / length))) / rate;
      sound = Math.sin(TAU * this.clickPhase);
    } else if (this.clickType === 3) {
      // A blip: a short square two octaves above the note
      this.clickPhase += (4 * this.clickRoot) / rate;
      sound = 0.7 * soft(4 * Math.sin(TAU * this.clickPhase));
    } else {
      let { seed } = this;
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      this.seed = seed;
      const noise = (seed >>> 0) / 0x80000000 - 1;
      // A band-pass of two poles at the tone
      const f = 2 * Math.sin((Math.PI * Math.min(this.clickHz, rate / 7)) / rate);
      this.noiseLow += f * this.noiseBand;
      this.noiseBand += f * (noise - this.noiseLow - 0.7 * this.noiseBand);
      sound = 1.4 * this.noiseBand;
      if (this.clickType === 2) {
        // A slap: the string strikes the frets and its high partials ring for a moment.
        this.clickPhase += this.clickRoot / rate;
        const turn = TAU * this.clickPhase;
        sound =
          0.6 * sound * envelope +
          0.42 *
            (Math.sin(5.02 * turn) + 0.8 * Math.sin(7.06 * turn) + 0.6 * Math.sin(11.2 * turn));
      }
    }
    return sound * envelope * this.clickLevel;
  }
}
