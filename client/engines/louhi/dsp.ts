/**
 * Signal model of Louhi: an organ with drawbars, a percussion of its own and a speaker that turns.
 *
 * Plain TypeScript without Web Audio or DOM types, so the same class runs in an AudioWorklet and
 * in Node for tests and measurements. Every key adds to one bus, as in an organ with an amplifier:
 *
 *   drawbars    9 sines ─ envelope ──────┐
 *   percussion  a tone with overtones ───┼─ drive (4x) ─ filter ─┬─ below 200 Hz ─────────┬─ volume
 *   click       a tick of noise ─────────┘                       └─ rotary or chorus (L/R) ┘
 *
 * In Poly all keys share the tones of one set of wheels, so a tone that two keys have in common
 * never cancels. In Mono a note starts its tones anew, so every note of a bass line hits alike.
 */
import {
  attackSeconds,
  barGain,
  clickHz,
  cutoffHz,
  DRAWBARS,
  DRIVE_DECIBELS,
  ENVELOPE_OCTAVES,
  fadeSeconds,
  LOUHI_PARAMS,
  PLAIN_VELOCITY,
  releaseSeconds,
  slideSeconds,
  STRIKE_BARS,
  strikeSeconds,
  sweepSeconds,
  VELOCITY_DECIBELS,
  VELOCITY_OCTAVES,
} from './params.js';

export interface LouhiNote {
  /** Seconds on the clock that `render` is called with */
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** The pitch that a connected note slides from in Mono, without a new percussion */
  readonly slideFrom?: number;
}

export type LouhiValues = Readonly<Record<string, number>>;

const P = Object.fromEntries(LOUHI_PARAMS.map(({ id }, index) => [id, index])) as Record<
  string,
  number
>;
/** Switches change at once or count from the next note, and knobs move smoothly. */
const SWITCHES = LOUHI_PARAMS.map(({ options }) => !!options);
const BARS = DRAWBARS.length;
/** The two lowest tones, whose level follows no velocity in Mono: the floor of a bass stays even. */
const EVEN = DRAWBARS.map(({ harmonic }) => harmonic <= 2);
const BAR_PARAMS = DRAWBARS.map(({ id }) => P[id]);

/** Keys that sound at once before the oldest one gives way */
export const MAX_VOICES = 16;
/** A voice that gave way fades in a slot of its own. */
const SLOTS = MAX_VOICES + 8;
/** Samples between two looks at the controls */
const STEP = 8;
const MAX_QUEUE = 4096;
/** A knob passes two of these in a row, so that its start has no corner that a pure tone shows. */
const SMOOTHING_SECONDS = 0.01;
/** The fade of a contact, which every start has and a note that gives way */
const CONTACT_SECONDS = 0.001;
const GIVE_SECONDS = 0.005;
const CUT_SECONDS = 0.004;
/** See the comment at the same constant of Turso: the end of a note is the start of the next. */
const SLIDE_GRACE_SECONDS = 0.002;
/**
 * Tones outside these pitches, B0 and A#8, sound an octave nearer, as on the old organs. Below is
 * only rumble, which takes the room of the bass that can be heard, and above only whistle.
 */
export const LOWEST_TONE = 23;
export const HIGHEST_TONE = 118;
const LOWEST_PITCH = 0;
const HIGHEST_PITCH = 127;
/** Overtones of the percussion with its own tone as the first */
const OVERTONES = 10;
/** The overtones fall faster than the tone, each by this share more */
const OVERTONE_HASTE = 0.1;
const CLICK_SECONDS = 0.006;
/** One drawbar at its top, which leaves the amplifier room for chords on many of them */
const BAR_LEVEL = 0.12;
/**
 * The sound below this stays in the middle and does not turn. The split falls by 24 dB an octave
 * and lies a little above 200 Hz, so that what is below 200 Hz is still.
 */
const STILL_HZ = 250;
/** The time in which a struck key opens the filter, so that it does not click */
const SWEEP_SECONDS = 0.001;
/** Where the horn of the rotary speaker takes over from the drum */
const HORN_HZ = 800;
/** Turns in a second of the horn and the drum, slow and fast */
const HORN_TURNS = [0.8, 6.7];
const DRUM_TURNS = [0.66, 5.7];
/** Seconds in which they get most of the way to another speed */
const HORN_INERTIA = 0.45;
const DRUM_INERTIA = 1.6;
/** Positions of the movement switch */
const OFF = 0;
const CHORUS = 1;
const CHORUS_TURNS = [0.55, 5.2];
/** The longest way of the sound through the speaker */
const TAIL_SECONDS = 0.03;
const QUIET = 1e-6;

const TAU = 2 * Math.PI;
const TENTH = Math.log(10);
const gain = (decibels: number) => 10 ** (decibels / 20);
const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const clamp = (value: number, low: number, high: number) =>
  value < low ? low : value > high ? high : value;

const SINE_SIZE = 16_384;
const SINE = Float64Array.from({ length: SINE_SIZE + 1 }, (_, i) =>
  Math.sin((TAU * i) / SINE_SIZE),
);
/** The sine of a phase in turns, from a table. Its error is below -120 dB. */
function sine(turns: number) {
  const at = (turns - Math.floor(turns)) * SINE_SIZE;
  const whole = at | 0;
  return SINE[whole] + (at - whole) * (SINE[whole + 1] - SINE[whole]);
}

/**
 * Add a sine to a few samples. `turn` is its step in turns, `at` how many steps it has made before
 * the second sample, and the gain runs in a straight line. Only the first two samples are looked up.
 */
function addSine(
  bus: Float64Array,
  length: number,
  turn: number,
  at: number,
  from: number,
  to: number,
) {
  const slope = (to - from) / length;
  const twice = 2 * sine(turn + 0.25);
  let before = sine(turn * (at - 1));
  let now = sine(turn * at);
  let level = from + slope;
  for (let i = 0; i < length; i++) {
    bus[i] += level * before;
    level += slope;
    const next = twice * now - before;
    before = now;
    now = next;
  }
}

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

/** A half-band filter, a windowed sinc with every second tap zero, for doubling and halving */
class HalfBand {
  private readonly taps: Float64Array;
  private readonly ring = new Float64Array(32);
  private at = 0;
  /** The second of the two samples that `up` makes */
  odd = 0;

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

  /** One sample in, and two out: the one that is returned, and then `odd` */
  up(x: number) {
    const { ring, taps, pairs } = this;
    const at = (this.at = (this.at + 1) & 31);
    ring[at] = x;
    let sum = 0;
    for (let i = 0; i < pairs; i++)
      sum += taps[i] * (ring[(at - pairs + 1 + i) & 31] + ring[(at - pairs - i) & 31]);
    this.odd = ring[(at - pairs + 1) & 31];
    return 2 * sum;
  }

  /** Two samples in, and one out */
  down(even: number, odd: number) {
    const { ring, taps, pairs } = this;
    const at = (this.at = (this.at + 2) & 31);
    ring[(at - 1) & 31] = even;
    ring[at] = odd;
    const centre = at - 2 * pairs + 1;
    let sum = 0.5 * ring[centre & 31];
    for (let i = 0; i < pairs; i++) {
      const k = 2 * i + 1;
      sum += taps[i] * (ring[(centre - k) & 31] + ring[(centre + k) & 31]);
    }
    return sum;
  }

  reset() {
    this.ring.fill(0);
    this.odd = 0;
  }
}

/** One key that is down or dying away */
class Voice {
  active = false;
  /** The key is down */
  held = false;
  /** Fades out for another note, or for a cut */
  giving = false;
  mono = false;
  born = 0;
  end = 0;
  /** Samples since the key was let go */
  released = 0;
  /** In semitones, and where it slides to */
  pitch = 0;
  aim = 0;
  glide = 1;
  /** In Mono, the phase of the tone of the 16′ drawbar in turns */
  phase = 0;
  /** In Mono, the harmonic of each drawbar, and in Poly the turns of its wheel in a sample */
  readonly harmonics = new Float64Array(BARS);
  readonly turns = new Float64Array(BARS);
  /** In Poly, the wheel of each drawbar, which is its pitch */
  readonly wheels = new Uint8Array(BARS);
  /** The contact of the key: 0 to 1, and down again when it is let go */
  contact = 0;
  rising = true;
  /** The envelope of the drawbars */
  tone = 0;
  swelling = true;
  strike = 0;
  strikeBar = 0;
  level = 1;
  levelAim = 1;
  strikeLevel = 1;
  /** What the velocity adds to Strike */
  brighter = 0;
  /** The tick of the contacts: seconds since it began, and its noise */
  clickAge = Infinity;
  clickLevel = 0;
  seed = 1;
  low = 0;
  band = 0;

  tick(level: number) {
    this.clickAge = 0;
    this.clickLevel = level;
    this.low = this.band = 0;
    // The same key always gets the same noise, also in a loop and after a seek.
    this.seed = (0x6d2b79f5 ^ Math.imul(Math.round(this.aim * 8) + 1, 0x9e3779b1)) | 1;
  }
}

/** Louhi for one track */
export class Louhi {
  private readonly target = Float64Array.from(LOUHI_PARAMS, ({ initial }) => initial);
  /** Halfway to the target, and then the value that sounds */
  private readonly halfway = Float64Array.from(LOUHI_PARAMS, ({ initial }) => initial);
  private readonly smooth = Float64Array.from(LOUHI_PARAMS, ({ initial }) => initial);
  private queue: LouhiNote[] = [];
  private readonly voices = Array.from({ length: SLOTS }, () => new Voice());
  private sounding = 0;
  private born = 0;
  private rested = true;
  /** Samples since the last voice ended */
  private quiet = 0;
  private cut = 0;
  /** Samples since the wheels began to turn, with the first key after silence */
  private turned = 0;
  /** What is left of the percussion that all keys share when only the first note strikes it */
  private shared = 0;

  private readonly bus = new Float64Array(STEP);
  private readonly bars = new Float64Array(BARS);
  private readonly barSteps = new Float64Array(BARS);
  private readonly barsNow = new Float64Array(BARS);
  private readonly overtones = new Float64Array(OVERTONES);
  /** The same for a key whose velocity makes its percussion brighter or darker */
  private readonly own = new Float64Array(OVERTONES);
  /** The gain of each overtone of the percussion at the start of a block, and its step */
  private readonly from = new Float64Array(OVERTONES);
  private readonly steps = new Float64Array(OVERTONES);
  /** What all keys together ask of each wheel, at the start and at the end of a block */
  private readonly wheelFrom = new Float64Array(128);
  private readonly wheelTo = new Float64Array(128);
  private readonly wheelTurns: Float64Array;
  private readonly pace = {
    letGo: 0,
    swell: 0,
    hold: 0,
    fade: 0,
    levelNear: 0,
    clickGain: 0,
    clickShare: 0,
    clickFall: 0,
    strikeFall: 0,
    corner: 0,
    sweepFall: 0,
    push: 1,
  };
  /** A knob is on its way, or everything has to be worked out for the first time */
  private moving = true;
  private strikeGain = 0;
  private volume = 0;

  // The amplifier
  private readonly up1 = new HalfBand(8);
  private readonly up2 = new HalfBand(4);
  private readonly down1 = new HalfBand(4);
  private readonly down2 = new HalfBand(8);
  private tone1 = 0;
  private tone2 = 0;
  /** The envelope of the filter, which every struck key opens anew for all of them */
  private sweep = 0;
  private sweepAim = 0;
  private octaves = 0;
  private opened = 0;
  private g = 0;
  private offset = 0;

  // The speaker
  private readonly split = new Float64Array(6);
  private readonly still: number;
  private readonly stillGain: number;
  private below = 0;
  private above = 0;
  private drum1 = 0;
  private horn = 0;
  /** The movement that is heard, and its depth */
  private shown = 0;
  private depth = 0;
  private drum = 0;
  private hornTurns = 0;
  private drumTurns = 0;
  private readonly high: Float64Array;
  private readonly middle: Float64Array;
  private at = 0;

  private readonly cutSamples: number;

  constructor(
    private readonly rate: number,
    values: LouhiValues = {},
  ) {
    this.wheelTurns = Float64Array.from({ length: 128 }, (_, pitch) => hertz(pitch) / rate);
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.still = Math.tan((Math.PI * STILL_HZ) / rate);
    this.stillGain = 1 / (1 + this.still * (this.still + Math.SQRT2));
    const size = Math.ceil(TAIL_SECONDS * rate) + 4;
    this.high = new Float64Array(size);
    this.middle = new Float64Array(size);
    this.set(values);
    this.settle();
  }

  /** Turn the controls. Knobs move smoothly, and most switches count from the next note. */
  set(values: LouhiValues) {
    for (const [id, value] of Object.entries(values)) this.turn(id, value);
  }

  /** Turn one control. A lane of the track does it for every block. */
  turn(id: string, value: number) {
    if (Object.hasOwn(P, id) && Number.isFinite(value)) this.target[P[id]] = value;
  }

  /** Add notes. They may come in any order. */
  add(notes: readonly LouhiNote[]) {
    for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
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

  /** Forget every note and fade what sounds in a few milliseconds. */
  silence() {
    this.queue = [];
    if (!this.rested && !this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.rested && !this.queue.length;
  }

  /** Put every control where it was turned, while nothing sounds. */
  private settle() {
    this.halfway.set(this.target);
    this.smooth.set(this.target);
    this.moving = true;
    for (let bar = 0; bar < BARS; bar++) this.bars[bar] = barGain(this.target[BAR_PARAMS[bar]]);
    this.strikeGain = this.strikeVolume();
    this.volume = 2 * this.target[P.volume] ** 2;
    const fast = Math.round(this.target[P.speed]);
    const rotary = Math.round(this.target[P.movement]) !== CHORUS;
    this.shown = Math.round(this.target[P.movement]);
    this.depth = this.shown === OFF ? 0 : this.target[P.depth];
    this.hornTurns = (rotary ? HORN_TURNS : CHORUS_TURNS)[fast];
    this.drumTurns = DRUM_TURNS[fast];
  }

  private strikeVolume() {
    return 1.5 * this.smooth[P.percussion] ** 2;
  }

  private reset() {
    for (const voice of this.voices) voice.active = voice.held = false;
    this.sounding = 0;
    this.shared = 0;
    for (const filter of [this.up1, this.up2, this.down1, this.down2]) filter.reset();
    this.tone1 = this.tone2 = this.offset = 0;
    this.sweep = this.sweepAim = this.octaves = this.opened = this.g = 0;
    this.split.fill(0);
    this.drum1 = this.horn = this.drum = 0;
    this.high.fill(0);
    this.middle.fill(0);
    this.rested = true;
  }

  /** A slot for a new note. When every key is taken the oldest gives way. */
  private slot() {
    const { voices } = this;
    let playing = 0;
    let oldest: Voice | undefined;
    for (const voice of voices) {
      if (!voice.active || voice.giving) continue;
      playing++;
      // A key that is up goes before one that is down.
      if (
        !oldest ||
        (oldest.held && !voice.held) ||
        (oldest.held === voice.held && voice.born < oldest.born)
      )
        oldest = voice;
    }
    if (playing >= MAX_VOICES && oldest) this.give(oldest);
    return (
      voices.find(({ active }) => !active) ??
      voices.reduce((a, b) => (b.giving && b.contact < a.contact ? b : a))
    );
  }

  private give(voice: Voice) {
    voice.giving = true;
    voice.held = false;
  }

  private strike(note: LouhiNote) {
    const { target, smooth, rate, voices } = this;
    if (this.rested) {
      this.rested = false;
      this.settle();
    }
    const force = clamp(note.velocity, 0, 1) - PLAIN_VELOCITY;
    const level = gain(VELOCITY_DECIBELS * target[P.velocityLevel] * force);
    const strikeLevel = gain(VELOCITY_DECIBELS * target[P.velocityPercussion] * force);
    const mono = Math.round(target[P.mode]) === 1;
    // The wheels have the pitches of the keys and none between them.
    const key = clamp(note.pitch, LOWEST_PITCH, HIGHEST_PITCH);
    const pitch = mono ? key : Math.round(key);
    if (mono) {
      const before = voices.find(
        (voice) =>
          voice.active &&
          voice.mono &&
          !voice.giving &&
          (voice.held || voice.released <= SLIDE_GRACE_SECONDS * rate),
      );
      if (note.slideFrom !== undefined && before) {
        before.aim = pitch;
        before.glide = 1 - Math.exp(-3 / (slideSeconds(smooth[P.slide]) * rate));
        before.levelAim = level;
        before.end = note.end;
        before.held = true;
        before.rising = before.contact < 1;
        before.released = 0;
        return;
      }
      for (const voice of voices) if (voice.active) this.give(voice);
    }
    // The first note strikes the percussion, and the others get what is left of it.
    const first = Math.round(target[P.percussionMode]) === 1;
    if (!first || !voices.some(({ active, held }) => active && held)) this.shared = 1;
    if (!this.sounding) this.turned = 0;

    const voice = this.slot();
    if (!voice.active) this.sounding++;
    voice.active = voice.held = true;
    voice.giving = false;
    voice.mono = mono;
    voice.born = this.born++;
    voice.end = note.end;
    voice.released = 0;
    voice.pitch = voice.aim = pitch;
    voice.glide = 1;
    voice.phase = 0;
    for (let bar = 0; bar < BARS; bar++) {
      const { harmonic, semitones } = DRAWBARS[bar];
      let octaves = 0;
      while (pitch + semitones + 12 * octaves < LOWEST_TONE) octaves++;
      while (pitch + semitones + 12 * octaves > HIGHEST_TONE) octaves--;
      voice.harmonics[bar] = harmonic * 2 ** octaves;
      voice.wheels[bar] = pitch + semitones + 12 * octaves;
      voice.turns[bar] = hertz(pitch + semitones + 12 * octaves) / rate;
    }
    voice.contact = 0;
    voice.rising = true;
    voice.tone = 0;
    voice.swelling = true;
    voice.strike = this.shared;
    const tone = clamp(Math.round(target[P.harmonic]), 0, STRIKE_BARS.length - 1);
    voice.strikeBar = STRIKE_BARS[tone];
    voice.level = voice.levelAim = level;
    voice.strikeLevel = strikeLevel;
    voice.brighter = target[P.velocityStrike] * force;
    this.sweepAim = 1;
    this.octaves = VELOCITY_OCTAVES * target[P.velocityFilter] * force;
    voice.tick(strikeLevel);
  }

  /** Render into two channels, whose first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number) {
    const { rate, voices } = this;
    const frames = left.length;
    // An event is due at the first sample whose middle is at or after it. Half a sample of
    // tolerance keeps rounding from moving an onset.
    const origin = time * rate + 0.5;
    let position = 0;
    while (position < frames) {
      let length = Math.min(STEP - (position % STEP), frames - position);
      if (this.cut > 0) length = Math.min(length, this.cut);
      else {
        let next = Infinity;
        // Ends come first, so that a key which is struck again at the same moment strikes anew.
        for (const voice of voices) {
          if (!voice.active || !voice.held) continue;
          const end = Math.ceil(voice.end * rate - origin);
          if (end <= position) {
            voice.held = false;
            voice.released = 0;
          }
        }
        while (this.queue.length && Math.ceil(this.queue[0].start * rate - origin) <= position)
          this.strike(this.queue.shift()!);
        if (this.queue.length) next = Math.ceil(this.queue[0].start * rate - origin);
        for (const voice of voices) {
          if (!voice.active || !voice.held) continue;
          next = Math.min(next, Math.ceil(voice.end * rate - origin));
        }
        if (next > position && next - position < length) length = next - position;
      }
      if (this.rested) {
        left.fill(0, position, position + length);
        right.fill(0, position, position + length);
      } else this.block(left, right, position, length);
      position += length;
    }
  }

  /** A few samples with the same controls */
  private block(left: Float32Array, right: Float32Array, position: number, length: number) {
    const { target, halfway, smooth, rate, bars, barSteps, bus } = this;
    const near = 1 - Math.exp(-length / (SMOOTHING_SECONDS * rate));
    let { moving } = this;
    this.moving = false;
    for (let i = 0; i < smooth.length; i++) {
      const aim = target[i];
      if (smooth[i] === aim && halfway[i] === aim) continue;
      moving = true;
      const middle = halfway[i] + near * (aim - halfway[i]);
      const next = smooth[i] + near * (middle - smooth[i]);
      // Arriving ends the work that a turned knob makes.
      const arrived = Math.abs(aim - middle) < 1e-7 && Math.abs(aim - next) < 1e-7;
      if (SWITCHES[i] || arrived) halfway[i] = smooth[i] = aim;
      else {
        halfway[i] = middle;
        smooth[i] = next;
        this.moving = true;
      }
    }

    // A pure tone lets every step of its level be heard, so the gains move with each sample.
    for (let bar = 0; bar < BARS; bar++)
      barSteps[bar] = moving ? (barGain(smooth[BAR_PARAMS[bar]]) - bars[bar]) / length : 0;
    const strikeFrom = this.strikeGain;
    this.strikeGain = this.strikeVolume();

    if (moving) this.turnPace();
    const strikeFall = Math.exp(-this.pace.strikeFall * length);
    this.shared *= strikeFall;

    bus.fill(0, 0, length);
    for (const voice of this.voices)
      if (voice.active) this.play(voice, length, strikeFrom, strikeFall);
    for (let wheel = LOWEST_TONE; wheel <= HIGHEST_TONE; wheel++) {
      const from = this.wheelFrom[wheel];
      const to = this.wheelTo[wheel];
      if (from === 0 && to === 0) continue;
      addSine(bus, length, this.wheelTurns[wheel], this.turned + 2, from, to);
      this.wheelFrom[wheel] = this.wheelTo[wheel] = 0;
    }
    for (let bar = 0; bar < BARS; bar++) bars[bar] += length * barSteps[bar];
    this.turned += length;
    this.quiet = this.sounding ? 0 : this.quiet + length;

    const loudest = this.speak(left, right, position, length);
    const faded = this.cut < 0;
    if (faded) this.cut = 0;
    if (faded || (this.quiet > TAIL_SECONDS * rate && loudest < QUIET)) this.reset();
  }

  /** What all keys have in common, worked out again only while a control moves */
  private turnPace() {
    const { smooth, rate, pace } = this;
    pace.letGo = Math.exp(-TENTH / (releaseSeconds(smooth[P.release]) * rate));
    pace.swell = 1 / Math.max(1, attackSeconds(smooth[P.attack]) * rate);
    pace.hold = smooth[P.hold];
    pace.fade = Math.exp(-TENTH / (fadeSeconds(smooth[P.fade]) * rate));
    pace.levelNear = 1 - Math.exp(-1 / (0.006 * rate));
    pace.clickGain = 0.9 * smooth[P.click] ** 1.5;
    pace.clickShare =
      2 * Math.sin((Math.PI * Math.min(clickHz(smooth[P.clickTone]), rate / 7)) / rate);
    pace.clickFall = TENTH / (CLICK_SECONDS * rate);
    pace.strikeFall = TENTH / (strikeSeconds(smooth[P.percussionDecay]) * rate);
    pace.corner = cutoffHz(smooth[P.cutoff]) / rate;
    pace.sweepFall = TENTH / (sweepSeconds(smooth[P.envDecay]) * rate);
    pace.push = gain(DRIVE_DECIBELS * smooth[P.drive]);
    this.colour(this.overtones, smooth[P.strike]);
  }

  /**
   * The level of each overtone of the percussion, from a pure tone to a strike that is all
   * overtones. At the upper end a fifth that is held can stay even while only its overtones strike.
   */
  private colour(overtones: Float64Array, strike: number) {
    overtones[0] = (1 - strike) ** 2;
    const fall = 0.15 + 0.75 * strike;
    let next = Math.min(1, 2 * strike) ** 1.5;
    for (let k = 1; k < OVERTONES; k++) {
      overtones[k] = k === OVERTONES - 1 ? 0.5 * next : next;
      next *= fall;
    }
  }

  /** Add a key to the bus. */
  private play(voice: Voice, length: number, strikeFrom: number, strikeFall: number) {
    const { smooth, rate, bars, barSteps, barsNow, bus, from, steps } = this;
    const { swell, hold, fade, levelNear, clickGain, clickShare, clickFall } = this.pace;
    const contactStep = 1 / Math.max(1, CONTACT_SECONDS * rate);
    const giveStep = 1 / (GIVE_SECONDS * rate);
    const letGo = voice.giving ? 0 : this.pace.letGo;

    if (!voice.held) voice.released += length;

    // The percussion, whose overtones each have a fall of their own
    const { mono, strikeBar } = voice;
    const strikeTo = voice.strike * strikeFall;
    const struck = this.strikeGain + strikeFrom > 0 && voice.strike > 1e-5;
    const base = mono
      ? voice.harmonics[strikeBar] * (hertz(voice.pitch - 12) / rate)
      : voice.turns[strikeBar];
    let partials = 0;
    let { overtones } = this;
    if (struck && voice.brighter) {
      overtones = this.own;
      this.colour(overtones, clamp(smooth[P.strike] + voice.brighter, 0, 1));
    }
    if (struck) {
      // Each overtone falls by a share more than the one below it.
      let share = voice.strike;
      let shareTo = strikeTo;
      const more = share ** OVERTONE_HASTE;
      const moreTo = shareTo ** OVERTONE_HASTE;
      for (let k = 0; k < OVERTONES && base * (k + 1) < 0.42; k++) {
        const start = strikeFrom * overtones[k] * share;
        // The higher ones fall faster, so none behind one that has faded is left.
        if (k && start < 1e-5 && voice.contact > 0 && voice.strike < 0.5) break;
        from[k] = start;
        steps[k] = (this.strikeGain * overtones[k] * shareTo - start) / length;
        share *= more;
        shareTo *= moreTo;
        partials = k + 1;
      }
    }

    barsNow.set(bars);
    const { contact: contactFrom } = voice;
    const heldFrom = contactFrom * voice.tone * voice.level;
    let turns = hertz(voice.pitch - 12) / rate;
    const sliding = voice.glide < 1;
    for (let i = 0; i < length; i++) {
      if (voice.held && voice.rising) {
        voice.contact += contactStep;
        if (voice.contact >= 1) {
          voice.contact = 1;
          voice.rising = false;
        }
      } else if (voice.giving) voice.contact = Math.max(0, voice.contact - giveStep);
      else if (!voice.held) voice.contact *= letGo;
      if (voice.swelling) {
        voice.tone += swell;
        if (voice.tone >= 1) {
          voice.tone = 1;
          voice.swelling = false;
        }
      } else voice.tone = hold + (voice.tone - hold) * fade;
      voice.level += levelNear * (voice.levelAim - voice.level);

      if (sliding) {
        voice.pitch += voice.glide * (voice.aim - voice.pitch);
        turns = hertz(voice.pitch - 12) / rate;
      }
      let held = 0;
      let even = 0;
      let hit = 0;
      if (mono) {
        voice.phase += turns;
        // A tone that fell an octave or two can turn a whole number of times only in several turns.
        if (voice.phase >= 8) voice.phase -= 8;
        const { phase, harmonics } = voice;
        for (let bar = 0; bar < BARS; bar++) {
          barsNow[bar] += barSteps[bar];
          if (barsNow[bar] <= 0) continue;
          const tone = barsNow[bar] * sine(harmonics[bar] * phase);
          if (EVEN[bar]) even += tone;
          else held += tone;
        }
        const root = harmonics[strikeBar] * phase;
        for (let k = 0; k < partials; k++)
          hit += (from[k] + (i + 1) * steps[k]) * sine((k + 1) * root);
      }
      let sound =
        voice.contact * ((held * voice.level + even) * voice.tone + hit * voice.strikeLevel);

      if (voice.clickAge < Infinity) {
        let { seed } = voice;
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        voice.seed = seed;
        const noise = (seed >>> 0) / 0x80000000 - 1;
        voice.low += clickShare * voice.band;
        voice.band += clickShare * (noise - voice.low - 0.8 * voice.band);
        const envelope = Math.exp(-clickFall * voice.clickAge++);
        sound += 2.5 * clickGain * voice.clickLevel * envelope * voice.band;
        if (envelope < 1e-4) voice.clickAge = Infinity;
      }
      bus[i] += BAR_LEVEL * sound;
    }
    if (!mono) {
      // The sines of a key in Poly are added for the whole block.
      const heldTo = voice.contact * voice.tone * voice.level;
      for (let bar = 0; bar < BARS; bar++) {
        const wheel = voice.wheels[bar];
        this.wheelFrom[wheel] += BAR_LEVEL * bars[bar] * heldFrom;
        this.wheelTo[wheel] += BAR_LEVEL * Math.max(0, bars[bar] + length * barSteps[bar]) * heldTo;
      }
      const loud = BAR_LEVEL * voice.strikeLevel;
      for (let k = 0; k < partials; k++) {
        const to = loud * voice.contact * (from[k] + length * steps[k]);
        addSine(bus, length, base * (k + 1), this.turned + 2, loud * contactFrom * from[k], to);
      }
    }
    voice.strike = strikeTo;
    if (!voice.held && voice.contact < 1e-5 && voice.clickAge === Infinity) {
      voice.active = false;
      this.sounding--;
    }
  }

  /** One sample through a filter of two poles, into what is below its corner and what is above */
  private halve(index: number, x: number) {
    const { split, still, stillGain } = this;
    const high = (x - (Math.SQRT2 + still) * split[index] - split[index + 1]) * stillGain;
    const band = still * high + split[index];
    const low = still * band + split[index + 1];
    split[index] = still * high + band;
    split[index + 1] = still * band + low;
    this.below = low;
    this.above = high;
  }

  /** The bus through the amplifier and the speaker. Returns the highest sample. */
  private speak(left: Float32Array, right: Float32Array, position: number, length: number) {
    const { smooth, target, rate, bus, up1, up2, down1, down2, high, middle } = this;
    const drive = smooth[P.drive];
    const { push } = this.pace;
    // The level of a full registration stays as the drive is turned up, and its first part fades
    // the stage in, so that no drive leaves the sines as they are.
    const mix = Math.min(1, 10 * drive);
    const makeup = 0.25 / soft(0.25 * push);
    const lean = 0.15;
    const leant = soft(lean);
    const block = Math.exp((-TAU * 8) / rate);
    // A low-pass of two poles in state-variable form, flat up to its corner without resonance
    if (this.sweepAim > 0) {
      this.sweep += length / (SWEEP_SECONDS * rate);
      if (this.sweep >= 1) {
        this.sweep = 1;
        this.sweepAim = 0;
      }
    } else this.sweep *= Math.exp(-this.pace.sweepFall * length);
    this.opened += (1 - Math.exp(-length / (0.002 * rate))) * (this.octaves - this.opened);
    const corner =
      this.pace.corner * 2 ** (this.opened + ENVELOPE_OCTAVES * smooth[P.envMod] * this.sweep);
    const aim = Math.tan(Math.PI * clamp(corner, 30 / rate, 0.42));
    let g = this.g || aim;
    const gStep = (aim - g) / length;
    this.g = aim;
    const damping = Math.SQRT2 * (1 - 0.92 * smooth[P.resonance]);

    // The depth goes down and up again where the movement is switched.
    const depthFrom = this.depth;
    this.depth +=
      (1 - Math.exp(-length / (SMOOTHING_SECONDS * rate))) *
      ((this.shown === Math.round(target[P.movement]) ? smooth[P.depth] : 0) - this.depth);
    if (this.shown !== Math.round(target[P.movement]) && this.depth < 0.002)
      this.shown = Math.round(target[P.movement]);
    const movement = this.shown;
    if (movement === OFF) this.depth = 0;
    const depthStep = (this.depth - depthFrom) / length;
    let depth = depthFrom;
    const rotary = movement !== CHORUS;
    const fast = Math.round(target[P.speed]);
    const hornAim = (rotary ? HORN_TURNS : CHORUS_TURNS)[fast];
    const drumAim = DRUM_TURNS[fast];
    this.hornTurns += (1 - Math.exp(-length / (HORN_INERTIA * rate))) * (hornAim - this.hornTurns);
    this.drumTurns += (1 - Math.exp(-length / (DRUM_INERTIA * rate))) * (drumAim - this.drumTurns);
    const hornStep = this.hornTurns / rate;
    // A fast chorus swings by less. The swing follows the speed, so that a switch does not click.
    const share = (this.hornTurns - CHORUS_TURNS[0]) / (CHORUS_TURNS[1] - CHORUS_TURNS[0]);
    const swing = 0.0022 - 0.0016 * clamp(share, 0, 1);
    const drumStep = this.drumTurns / rate;
    const split = 1 - Math.exp((-TAU * HORN_HZ) / rate);
    const size = high.length;
    /** A line of a few milliseconds, read between two samples */
    const late = (line: Float64Array, seconds: number) => {
      const wait = seconds * rate;
      const whole = Math.floor(wait);
      const first = line[(this.at - whole + size) % size];
      return first + (wait - whole) * (line[(this.at - whole - 1 + size) % size] - first);
    };

    let { volume } = this;
    this.volume = 2 * smooth[P.volume] ** 2;
    const volumeStep = (this.volume - volume) / length;
    let loudest = 0;
    for (let i = 0; i < length; i++) {
      // The amplifier, whose bend makes new overtones, runs at four times the rate.
      const even = up1.up(bus[i]);
      const odd = up1.odd;
      let amplified = 0;
      for (let half = 0; half < 2; half++) {
        const one = up2.up(half ? odd : even);
        const two = up2.odd;
        const bentOne = one + mix * (makeup * (soft(push * one + lean) - leant) - one);
        const bentTwo = two + mix * (makeup * (soft(push * two + lean) - leant) - two);
        const down = down1.down(bentOne, bentTwo);
        amplified = half ? down2.down(amplified, down) : down;
      }
      // The lean of the stage leaves an offset, which goes out through a high-pass at 8 Hz.
      if (mix > 0) {
        this.offset += (1 - block) * (amplified - this.offset);
        amplified -= mix * this.offset;
      }
      g += gStep;
      const a1 = 1 / (1 + g * (g + damping));
      const a2 = g * a1;
      const a3 = g * a2;
      const v3 = amplified - this.tone2;
      const v1 = a1 * this.tone1 + a2 * v3;
      const v2 = this.tone2 + a2 * this.tone1 + a3 * v3;
      this.tone1 = 2 * v1 - this.tone1;
      this.tone2 = 2 * v2 - this.tone2;

      // The speaker: what is low stays in the middle, and the rest goes round. The two halves
      // add up to a level that is flat.
      this.halve(0, v2);
      const upper = this.above;
      this.halve(2, this.below);
      const lowest = this.below;
      this.halve(4, upper);
      const rest = this.above;
      this.drum1 += split * (rest - this.drum1);
      this.horn += hornStep;
      if (this.horn >= 1) this.horn -= 1;
      this.drum += drumStep;
      if (this.drum >= 1) this.drum -= 1;
      this.at = (this.at + 1) % size;
      high[this.at] = rest - this.drum1;
      middle[this.at] = this.drum1;
      depth += depthStep;
      let l = rest;
      let r = rest;
      if (depth > 0) {
        if (rotary) {
          // Two ears a third of a turn apart hear the horn come and go, higher and lower.
          const near = sine(this.horn);
          const far = sine(this.horn + 0.33);
          const drumNear = sine(this.drum + 0.25);
          const drumFar = sine(this.drum + 0.58);
          const way = 0.00035 * depth;
          l =
            (1 + 0.5 * depth * near) * late(high, way * (1 - near)) +
            (1 + 0.3 * depth * drumNear) * late(middle, way * (1 - drumNear));
          r =
            (1 + 0.5 * depth * far) * late(high, way * (1 - far)) +
            (1 + 0.3 * depth * drumFar) * late(middle, way * (1 - drumFar));
        } else {
          const one = 0.006 + swing * sine(this.horn);
          const two = 0.006 + swing * sine(this.horn + 0.5);
          const wet = 0.7 * depth;
          const dry = 1 / Math.sqrt(1 + wet * wet);
          l = dry * (rest + wet * (late(high, one) + late(middle, one)));
          r = dry * (rest + wet * (late(high, two) + late(middle, two)));
        }
      }
      volume += volumeStep;
      let fade = volume;
      if (this.cut > 0) {
        fade *= (this.cut - 1) / this.cutSamples;
        // The end of the cut is told to the caller, which then forgets everything.
        this.cut = this.cut === 1 ? -1 : this.cut - 1;
      }
      const x = ceiling(fade * (lowest + l));
      const y = ceiling(fade * (lowest + r));
      left[position + i] = x;
      right[position + i] = y;
      const top = Math.max(Math.abs(x), Math.abs(y));
      if (top > loudest) loudest = top;
    }
    return loudest;
  }
}
