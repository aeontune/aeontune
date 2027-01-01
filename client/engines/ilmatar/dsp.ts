/**
 * Signal model of Ilmatar, a voice that hums and sings the words of its notes.
 *
 * The file has no Web Audio or DOM types, so the same model runs in an audio worklet in the
 * browser and in Node for tests and measurements. README.md describes the signal path.
 */
import type { SungLyric } from '../../../shared/lyrics.js';
import { Compressor } from '../vipunen/compressor.js';
import { frameTimes, phoneKind, unitFrames, vowelUnit } from '../vipunen/phones.js';
import type { Unit } from '../vipunen/phones.js';
import { LANGUAGES, lyricSounds } from '../vipunen/text.js';
import { CLOSURE, glottis, LEVEL_HARMONICS, levelOf, lookUp, shapeOf } from './glottis.js';
import type { Glottis } from './glottis.js';
import { inhale, postures, REST } from './mouth.js';
import type { Posture } from './mouth.js';
import {
  ILMATAR_AUTOMATED,
  ILMATAR_INITIAL,
  attackSeconds,
  decibelGain,
  freedom,
  glideSeconds,
  OPEN_SOUNDS,
  releaseSeconds,
  strayCents,
  tensionRd,
  vibratoCents,
  VOICE_COUNTS,
} from './params.js';
import { escape, Tract } from './tract.js';

/** A note on the audio clock, in seconds */
export interface IlmatarNote {
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** The pitch that a legato note glides from */
  readonly slideFrom?: number;
  /** What the note says. A note without words carries on the vowel before it. */
  readonly lyric?: SungLyric;
}

export type IlmatarValues = Readonly<Record<string, number>>;

/** Notes that sound at once. Each has up to four singers. */
export const MAX_LINES = 6;
const MAX_QUEUE = 4096;
/** Samples between the moments when the mouth and the pitch move */
const CHUNK = 16;
/** Notes that start within this many seconds are one onset and say one piece of the words */
const ONSET_SECONDS = 0.002;
/** A gap up to this long is sung through, and a longer one ends the phrase. In seconds. */
const LEGATO_GAP = 0.08;
/** Notes that overlap by less than this follow each other in one voice. In seconds. */
const OVERLAP = 0.06;
/** How far ahead of the sound the mouth starts to move, because it arrives late */
const AHEAD = 0.02;
/** The time constant of a knob that a lane can turn */
const SMOOTHING_SECONDS = 0.008;
/** Chunks between two looks at the level that a moving voice needs */
const BALANCE_CHUNKS = 4;
const VIBRATO_HZ = 5.3;
/** Seconds of a held note before its vibrato starts */
const VIBRATO_WAIT = 0.28;
/** The level of one voice, before the controls of the channel */
const VOICE_GAIN = 0.07;
/** The level of the instrument beside the others of the rack, after its compressor */
const OUTPUT_GAIN = 0.6;
/** The level of a sung "ah" as the vocal folds and the mouth give it. Others are led towards it. */
const USUAL_LEVEL = 0.35;
const EVENNESS = 0.8;
const BREATH_GAIN = 1.1;
/**
 * A sung voice on a record is far brighter than the folds and the mouth alone make it: singers
 * press, stand at the microphone and are equalised. The lift starts at this frequency.
 */
const LIFT_HZ = 2600;
/** The upper lift gives back what the mouth of eight formants loses above them. */
const UPPER_HZ = 5000;
const UPPER_LIFT = 38;
/**
 * The air at the edges of the folds. Nothing of the voice itself is above 8 kHz to cover it, so
 * more than a trace of it is heard as hiss.
 */
const AIR_HZ = 6500;
const AIR_GAIN = 0.25;
/** How much the treble is raised for a position of the Bright control, as a factor */
const lift = (bright: number) => 10 ** ((6 + 26 * clamp(bright, 0, 1)) / 20);

/** What sets the singers of one note apart: cents, size, seconds late, place from -1 to 1, level */
const SINGERS = [
  [0, 1, 0, 0, 1],
  [-7, 1.035, 0.012, -0.9, 0.85],
  [8, 0.97, 0.019, 0.9, 0.85],
  [-3, 0.945, 0.026, 0.45, 0.75],
] as const;

interface Piece {
  readonly unit: Unit;
  readonly mouth: readonly Posture[];
  /** Milliseconds of the sounds before the one that is held, which come before the beat */
  readonly lead: number;
  /** The sound that a note without words carries on */
  readonly held: string;
}

interface Onset {
  readonly start: number;
  readonly notes: readonly IlmatarNote[];
  readonly piece: Piece;
  /** Seconds of a breath in before the phrase, or 0 */
  readonly breath: number;
}

/** The sound that the level of a note was worked out for, and the knobs that it depends on */
interface Balance {
  readonly posture: Posture;
  readonly pitch: number;
  readonly gain: number;
  readonly size: number;
  readonly tension: number;
  readonly bright: number;
}

interface Step {
  readonly at: number;
  readonly posture: Posture;
  readonly gain: number;
}

/** The sounds after the held one, as steps from the moment they start */
interface Tail {
  readonly steps: readonly Step[];
  readonly seconds: number;
}

const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** How much two filters of `Steep` raise a frequency when they are taken away from the sound */
function raised(hz: number, corner: number, gain: number) {
  const x = (hz / corner) ** 2;
  const under = (1 + x) ** 2;
  return Math.hypot(1 + (gain * x * (1 - x)) / under, (gain * 2 * x ** 1.5) / under);
}

/** What is above a frequency, cut with 12 dB for each octave under it */
class Steep {
  private a = 0;
  private b = 0;
  next(x: number, pole: number) {
    this.a += (x - this.a) * pole;
    const y = x - this.a;
    this.b += (y - this.b) * pole;
    return y - this.b;
  }
}

/** One throat with its own pitch line, irregularities and place */
class Singer {
  active = false;
  private steps: Step[] = [];
  /** The step that is heard, and the one that the mouth moves to */
  private heard = 0;
  private aimed = 0;
  private tail: Tail | undefined;
  private gate = false;
  private env = 0;
  private level = 0;
  private levelAim = 0;
  private begun = 0;

  private pitch = 60;
  private speed = 0;
  private aim = 60;
  private nextAim = 60;
  private nextAimAt = 0;
  private vibrato = 0;
  private vibratoPhase = 0;
  private stray = 0;
  private flutter = 0;
  private wander = 0;
  private roughness = 0;
  /** The slow unrest of the jaw and of the tongue */
  private jaw = 0;
  private tongue = 0;
  /** Seconds of the note, and how its strength moves: where it is strongest and how it gets there */
  private length = 1;
  private crest = 0.5;
  private start = 0;
  private finish = 0;
  private accent = 0;
  private mood = 0;
  private bent = 0;
  /** Semitones that the note is reached from below, and how fast */
  private scoop = 0;
  private scoopSeconds = 0.06;
  /** When a long note visits a neighbour, and which one */
  private turnAt = Infinity;
  private turnBy = 0;
  private usual = 60;
  private dipAt = -1;
  private dipTo = 1;
  private dip = 1;

  private phase = 0;
  private step = 0;
  private period = 1;
  private strength = 1;
  /** Two stages of smoothing for F1 to F3 and the hollow, and for the levels */
  private readonly place = new Float64Array(8);
  private readonly levels = new Float64Array(10);
  private gain = 1;
  /** How far lanes have moved the level that the sounds need since the note was worked out */
  private balance: Balance | undefined;
  private even = 1;
  private evenRise = 0;
  private evenAt?: Pick<Balance, 'size' | 'tension' | 'bright'>;
  private evenWait = 0;
  /** The brightness of the chunk before */
  private lifted?: number;
  private posture: Posture = REST;
  private readonly tract: Tract;
  private readonly source = new Float64Array(CHUNK);
  private readonly sound = new Float64Array(CHUNK);
  private readonly edge = new Float64Array(CHUNK);
  private readonly rush = new Float64Array(CHUNK);
  private readonly hissCoefficients = new Float64Array(8);
  private readonly hissState = new Float64Array(4);
  private noiseLast = 0;
  private readonly lifts = [new Steep(), new Steep()];
  private aired = 0;
  private seed: number;

  constructor(
    private readonly rate: number,
    private readonly tables: Glottis,
    private readonly index: number,
    line: number,
  ) {
    this.tract = new Tract(rate);
    this.seed = (0x2545f491 ^ ((line * 8 + index + 1) * 0x9e3779b1)) >>> 0;
    for (let i = 0; i < 8; i++) this.random();
    this.phase = (this.random() + 1) / 2;
  }

  private random() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 0x8000_0000 - 1;
  }

  get late() {
    return SINGERS[this.index][2];
  }

  /** Sing a note. `at` is when its held sound starts; the steps before it lead to that moment. */
  sing(
    note: IlmatarNote,
    pitch: number,
    steps: readonly Step[],
    tail: Tail,
    now: number,
    connected: boolean,
    values: IlmatarValues,
    neighbour: number,
    balance: Balance,
  ) {
    const { late } = this;
    const free = freedom(values.tune);
    const at = note.start + late;
    const first = steps[0].at + late;
    const voiced = steps.find(({ posture }) => posture.voice > 0)?.at ?? steps[0].at;
    if (connected) this.close(first, now);
    this.steps = this.steps.filter((step) => step.at < first);
    // What still sounds of the note before keeps its level, and the new note starts even.
    if (this.even !== 1) {
      this.steps = this.steps.map((step) => ({ ...step, gain: step.gain * this.even }));
      this.gain *= this.even;
    }
    this.even = 1;
    this.evenRise = this.evenWait = 0;
    this.balance = this.evenAt = balance;
    if (!this.steps.length) this.heard = this.aimed = 0;
    for (const step of steps) this.steps.push({ ...step, at: step.at + late });
    this.heard = Math.min(this.heard, this.steps.length - 1);
    this.aimed = Math.min(this.aimed, this.steps.length - 1);
    this.tail = tail;
    const own = SINGERS[this.index][0] / 100;
    const aim = pitch + own;
    const glide = glideSeconds(values.tune);
    const flowing = connected || this.env > 0.05;
    if (flowing) {
      this.nextAim = aim;
      this.nextAimAt = Math.max(now, at - 0.6 * glide);
      const vowel = steps.length === 1 && steps[0].posture.hiss === 0;
      if (vowel) {
        // Nothing is said between two notes: the voice lets go for a moment instead, and does
        // so more where the pitch stays, or two notes would be one.
        const same = Math.abs(aim - this.nextAimBefore) < 0.5;
        this.dipAt = at;
        this.dipTo = same || note.lyric ? 0.35 : 0.85;
      }
    } else {
      // A free voice finds the first note of a phrase from below.
      const slide = note.slideFrom !== undefined ? note.slideFrom - note.pitch : -0.9 * free ** 1.5;
      this.pitch = aim + slide;
      this.speed = 0;
      this.aim = aim;
      this.nextAim = aim;
      this.nextAimAt = voiced + late;
      this.vibrato = 0;
      this.env = 0;
      this.level = 0;
    }
    this.plan(note.end - note.start, aim, flowing, neighbour, values);
    this.nextAimBefore = aim;
    this.begun = at;
    this.levelAim = 0.25 + 0.75 * clamp(note.velocity, 0, 1) ** 1.3;
    if (!this.active) {
      this.active = true;
      this.tract.reset();
      this.hissState.fill(0);
      this.levels.fill(0);
      this.level = 0;
    }
    if (!this.level) this.level = this.levelAim;
    this.gate = true;
    this.opens = flowing ? now : voiced + late;
  }
  private nextAimBefore = 60;

  /** What the singer makes of a note: how it is reached, where it is strongest, how it is left */
  private plan(
    seconds: number,
    aim: number,
    flowing: boolean,
    neighbour: number,
    values: IlmatarValues,
  ) {
    const chance = () => (this.random() + 1) / 2;
    this.length = Math.max(0.1, seconds);
    // A long note swells, falls or does both. A short one is only stronger or weaker.
    const way = chance();
    this.crest = way < 0.45 ? 0.35 + 0.35 * chance() : way < 0.75 ? 0.9 : 0.08;
    const reach = clamp(seconds / 0.7, 0.25, 1);
    this.start = way < 0.75 ? -reach * (0.5 + 0.6 * chance()) : reach * 0.3;
    this.finish = way < 0.45 || way >= 0.75 ? -reach * (0.7 + 0.7 * chance()) : reach * 0.4;
    // A melody that rises is sung with more strength.
    this.accent = clamp((aim - this.usual) * 0.09, -0.6, 0.6) + 0.2 * this.random();
    this.usual += (aim - this.usual) * 0.35;
    // Most notes after a rest are reached from below, and so are leaps up and long notes.
    const leap = aim - this.nextAimBefore;
    const likely = !flowing ? 0.85 : leap > 2.5 ? 0.6 : seconds > 0.6 ? 0.45 : 0.15;
    this.scoop = seconds > 0.25 && chance() < likely ? 0.7 + 0.9 * chance() : 0;
    this.scoopSeconds = Math.min(0.045 + 0.05 * chance(), seconds * 0.2);
    // Hard tune turns the way down into a visit of a whole note.
    this.turnAt = Infinity;
    if (neighbour && seconds > 0.9 && this.index === 0 && chance() < values.turns) {
      this.turnAt = seconds * (0.45 + 0.25 * chance());
      this.turnBy = neighbour;
    }
  }
  /** When the breath of a phrase starts */
  private opens = 0;

  /** Say the sounds after the held one so that they end at a moment, and no earlier than now */
  close(end: number, now: number) {
    const { tail } = this;
    if (!tail) return;
    this.tail = undefined;
    const from = Math.max(now, end - tail.seconds);
    const hurry = tail.seconds > 0 ? Math.min(1, Math.max(0, end - from) / tail.seconds) : 0;
    for (const step of tail.steps) this.steps.push({ ...step, at: from + step.at * hurry });
  }

  /** The moment when the sounds after the held one have to start, to end at `end` */
  closes(end: number) {
    return this.tail ? end - this.tail.seconds : Infinity;
  }

  /** End the phrase. What is held falls silent, and a mouth that has closed stays closed. */
  release(tune = 1) {
    // A free voice lets the pitch fall as it lets go.
    if (this.gate) this.aim -= 0.7 * freedom(tune) ** 1.5;
    this.gate = false;
  }

  private control(now: number, values: IlmatarValues, size: number) {
    const dt = CHUNK / this.rate;
    const { steps, place, levels } = this;
    while (steps[this.heard + 1]?.at <= now + 0.004) this.heard++;
    while (steps[this.aimed + 1]?.at <= now + AHEAD) this.aimed++;
    const heard = steps[this.heard]?.at <= now + 0.004 ? steps[this.heard].posture : REST;
    const aimed = steps[this.aimed]?.posture ?? REST;
    this.posture = heard;
    const quick = (seconds: number) => 1 - Math.exp(-dt / seconds);

    // The mouth. A silent one opens where the sound is.
    const silent = levels[1] + levels[3] + levels[5] < 0.004;
    const reach = silent ? 1 : quick(aimed.move / 4500);
    const goals = [aimed.f1, aimed.f2, aimed.f3];
    for (let i = 0; i < 3; i++) {
      place[i * 2] += (goals[i] - place[i * 2]) * reach;
      place[i * 2 + 1] += (place[i * 2] - place[i * 2 + 1]) * reach;
    }
    if (heard.nose > 0) {
      place[7] =
        levels[9] < 0.05 ? heard.hollow : place[7] + (heard.hollow - place[7]) * quick(0.01);
    }
    const free = freedom(values.tune);
    const openNose = heard.voice > 0.5 && heard.lips > 0.3 ? values.nose * 0.6 : 0;
    const wanted = [
      heard.voice,
      heard.breath,
      heard.hiss,
      heard.lips,
      Math.max(heard.nose, openNose),
    ];
    for (let i = 0; i < 5; i++) {
      const rising = i === 0 && wanted[0] > levels[0];
      const by = quick(rising ? 0.008 : i === 2 ? 0.006 : 0.0045);
      levels[i * 2] += (wanted[i] - levels[i * 2]) * by;
      levels[i * 2 + 1] += (levels[i * 2] - levels[i * 2 + 1]) * by;
    }
    // The gain of a quiet sound is gone before the mouth opens to a loud one.
    const gain = steps[this.heard]?.gain ?? 1;
    this.gain += (gain - this.gain) * (silent ? 1 : quick(gain < this.gain ? 0.005 : 0.02));

    // The loudness of the phrase and of the note in it
    if (this.gate && now >= this.opens) {
      this.env += (1 - this.env) * quick(attackSeconds(values.attack) / 2.5);
    } else this.env *= Math.exp((-3 * dt) / releaseSeconds(values.release));
    this.level += (this.levelAim - this.level) * quick(0.05);
    const dipping = Math.abs(now - this.dipAt) < 0.018;
    this.dip += ((dipping ? this.dipTo : 1) - this.dip) * quick(dipping ? 0.008 : 0.02);

    // The pitch: a mass on a spring that is pulled to the note, so it runs a little past it when
    // it is free, with the vibrato and the unsteadiness of a voice on top
    if (now >= this.nextAimAt) this.aim = this.nextAim;
    const glide = glideSeconds(values.tune);
    const pull = 3.4 / glide;
    const damping = 1 - 0.28 * free;
    const parts = Math.max(1, Math.ceil(pull * dt * 4));
    for (let i = 0; i < parts; i++) {
      const h = dt / parts;
      this.speed += (pull * pull * (this.aim - this.pitch) - 2 * damping * pull * this.speed) * h;
      this.pitch += this.speed * h;
    }
    const age = now - this.begun;
    // The strength of the note, from about -1 to 1. Loudness, tension, the mouth and the treble
    // follow it together, as they do when a singer gives a note more or less.
    const along = clamp(age / this.length, 0, 1);
    const ease = (x: number) => x * x * (3 - 2 * x);
    const strength =
      along < this.crest
        ? this.start + (0.8 - this.start) * ease(along / this.crest)
        : 0.8 + (this.finish - 0.8) * ease((along - this.crest) / (1 - this.crest));
    const color = clamp(values.color, 0, 1);
    this.mood += (strength + this.accent + 0.22 * this.jaw - this.mood) * quick(0.05);
    const mood = this.mood * color * 1.25;
    // The way to the note, and the visit to its neighbour. What is free bends, and Hard tune turns
    // it into steps of whole notes.
    const bend = -this.scoop * color * 1.3 * Math.exp(-Math.max(0, age) / this.scoopSeconds);
    const turning = age > this.turnAt && age < this.turnAt + 0.13 ? this.turnBy : 0;
    const wish = (age < -0.15 ? 0 : bend * free + Math.round(bend) * (1 - free)) + turning;
    this.bent += (wish - this.bent) * quick(clamp(glide / 3, 0.002, 0.022));
    const settled = age > VIBRATO_WAIT && this.gate && Math.abs(this.aim - this.pitch) < 0.4;
    this.vibrato += ((settled ? 1 : 0) - this.vibrato) * quick(settled ? 0.25 : 0.05);
    const noise = () => (this.random() + this.random()) * 1.22;
    const walk = (x: number, seconds: number) =>
      x - (x * dt) / seconds + Math.sqrt((2 * dt) / seconds) * noise();
    this.stray = walk(this.stray, 0.35);
    this.flutter = walk(this.flutter, 0.045);
    this.wander = walk(this.wander, 0.5);
    this.roughness = walk(this.roughness, 0.09);
    this.jaw = walk(this.jaw, 0.3);
    this.tongue = walk(this.tongue, 0.4);
    this.vibratoPhase =
      (this.vibratoPhase + dt * VIBRATO_HZ * (1 + 0.05 * this.wander + 0.03 * this.index)) % 1;
    const cents =
      strayCents(values.tune) * (0.85 * this.stray + 0.5 * this.flutter) +
      vibratoCents(values.vibrato, values.tune) *
        this.vibrato *
        // The vibrato widens as the note goes on.
        (0.7 + 0.6 * color * along + 0.12 * this.wander) *
        Math.sin(2 * Math.PI * this.vibratoPhase) +
      // A closed mouth holds the air back, and the pitch gives way.
      -25 * free * (1 - levels[7]) * (1 - levels[9]) * levels[1];
    const hz = clamp(hertz(this.pitch + this.bent + cents / 100), 30, 2500);

    // The folds: a loud voice is tense, and the start and the end of a phrase are soft.
    const effort = 1.18 - 0.32 * this.level + 0.5 * (1 - this.env) + 0.35 * (1 - levels[1]);
    const rd =
      tensionRd(values.tension) *
      effort *
      (1 + 0.05 * this.wander) *
      clamp(1 - 0.3 * mood, 0.6, 1.6);
    const slack = clamp((rd - 0.6) / 1.8, 0, 1);
    this.tract.shape(
      {
        f1: place[1] * (1 + 0.028 * this.jaw + 0.07 * mood),
        f2: place[3] * (1 + (0.014 + 0.02 * color) * this.tongue),
        f3: place[5] * (1 + 0.01 * this.wander),
        lips: levels[7],
        nose: levels[9],
        hollow: (place[7] || 800) * (1 + 0.2 * mood + 0.08 * color * this.tongue),
      },
      size,
      slack,
      hz,
    );
    if (heard.hiss > 0) this.color(heard, size ** 0.6);
    return { hz, rd, mood };
  }

  /**
   * The level of a note is worked out when it starts, so that every vowel and color is about as
   * loud. A lane that moves the voice after that takes the level along.
   */
  private follow(values: IlmatarValues, size: number) {
    const { balance, evenAt } = this;
    if (!balance || !evenAt) return;
    if (this.evenWait > 0) {
      this.evenWait--;
      this.even += this.evenRise;
      return;
    }
    const { tension, bright } = values;
    this.evenRise = 0;
    if (size === evenAt.size && tension === evenAt.tension && bright === evenAt.bright) return;
    const { posture, pitch, gain } = balance;
    const aim = this.loudness(posture, pitch, values, size) / gain;
    this.evenAt = { size, tension, bright };
    this.evenRise = (aim - this.even) / BALANCE_CHUNKS;
    this.evenWait = BALANCE_CHUNKS;
  }

  /** The two bands of the noise of a consonant */
  private color({ color }: Posture, size: number) {
    const { rate, hissCoefficients: to } = this;
    for (let band = 0; band < 2; band++) {
      const wide = color[band * 2 + 1] * size;
      const hz = Math.min(color[band * 2] * size, rate * 0.42);
      const w = (2 * Math.PI * hz) / rate;
      const alpha = (Math.sin(w) * Math.min(wide, hz * 1.8)) / (2 * hz);
      // White noise loses all but the band, so what is left is raised to the level it had.
      const level = 1 / (0.577 * Math.sqrt((1.57 * wide) / (rate / 2)));
      to[band * 4] = (alpha / (1 + alpha)) * level * (band ? color[4] : 1);
      to[band * 4 + 1] = (-2 * Math.cos(w)) / (1 + alpha);
      to[band * 4 + 2] = (1 - alpha) / (1 + alpha);
    }
  }

  /** Add 16 samples to both sides */
  render(
    left: Float64Array,
    right: Float64Array,
    now: number,
    values: IlmatarValues,
    size: number,
  ) {
    const own = SINGERS[this.index];
    const { rate, source, sound, levels, hissCoefficients: h, hissState: s } = this;
    const lastVoice = levels[1] * this.env;
    const { hz, rd, mood } = this.control(now, values, size * own[1]);
    const shape = shapeOf(rd);
    const low = Math.floor(shape);
    const mix = shape - low;
    const level = levelOf(hz, rate * 0.46);
    const a = this.tables.tables[low][level];
    const b = this.tables.tables[low + 1][level];
    const nextStep = hz / rate;
    if (!this.step) this.step = nextStep;
    const bend = (nextStep - this.step) / CHUNK;
    // A note leans on its start, and a long one swells a little after that.
    const age = Math.max(0, now - this.begun);
    const lean = (0.94 + 0.2 * Math.exp(-age / 0.16)) * 10 ** ((3.4 * mood) / 20);
    const loud = this.level * this.dip * lean * (1 + 0.05 * this.wander + 0.04 * this.roughness);
    // A lane moves these two far in a short time, so they have no steps between the chunks.
    const { even } = this;
    this.follow(values, size);
    const evenRise = (this.even - even) / CHUNK;
    const voice = levels[1] * this.env;
    const rise = (voice - lastVoice) / CHUNK;
    const breathy = 1.1 * values.breath ** 1.5;
    const throat = levels[3] * BREATH_GAIN;
    const hiss = levels[5] * (0.6 + 2.8 * values.sibilance);
    // The noise of V and Z comes in puffs, as the folds let the air through.
    const puffs = levels[1] > 0.2 ? 0.7 : 0;
    sound.fill(0);
    const treble = lift(values.bright + 0.25 * mood) - 1;
    const before = lift((this.lifted ?? values.bright) + 0.25 * mood) - 1;
    const trebleLeft = (before - treble) / CHUNK;
    this.lifted = values.bright;
    const pole = 1 - Math.exp((-2 * Math.PI * LIFT_HZ) / rate);
    const upperPole = 1 - Math.exp((-2 * Math.PI * UPPER_HZ) / rate);
    const airPole = 1 - Math.exp((-2 * Math.PI * AIR_HZ) / rate);
    const airy = AIR_GAIN * levels[7] * values.breath ** 2.5;
    const { edge, rush } = this;
    for (let i = 0; i < CHUNK; i++) {
      this.step += bend;
      this.phase += this.step * this.period;
      if (this.phase >= 1) {
        this.phase -= 1;
        // No two periods of a voice are alike.
        this.period = 1 + this.random() * 0.004;
        this.strength = 1 + this.random() * 0.035;
      }
      const { phase } = this;
      const flow = lookUp(a, phase) * (1 - mix) + lookUp(b, phase) * mix;
      const white = this.random();
      const air = white - 0.75 * this.noiseLast;
      this.noiseLast = white;
      // Air comes through while the folds are open, and most of it as they close.
      const near = 1 - Math.min(1, Math.abs(phase - CLOSURE + 0.08) / 0.42);
      const puff = 0.25 + 1.1 * near * near;
      const sung = lastVoice + rise * i;
      const raw = this.gain * (flow * this.strength * sung + air * throat * 0.35);
      const bright = raw - this.lifts[0].next(raw, pole) * (treble + trebleLeft * (CHUNK - i));
      // The breath in the voice is not lifted with it, or it would be heard as hiss.
      source[i] =
        bright -
        this.lifts[1].next(bright, upperPole) * UPPER_LIFT +
        this.gain * air * breathy * puff * sung;
      // The edge of the air does not pass the mouth as the voice does.
      this.aired += (white - this.aired) * airPole;
      edge[i] = (white - this.aired) * puff * sung * airy;
      rush[i] = this.random() * (1 - puffs + puffs * 1.6 * puff);
    }
    this.tract.run(source, sound, CHUNK);
    const place = own[3] * clamp(values.spread, 0, 1);
    const gainLeft = own[4] * loud * VOICE_GAIN * Math.min(1, 1 - place);
    const gainRight = own[4] * loud * VOICE_GAIN * Math.min(1, 1 + place);
    for (let i = 0; i < CHUNK; i++) {
      let out = sound[i] + edge[i];
      if (hiss > 1e-4) {
        for (let band = 0; band < 2; band++) {
          const x = rush[i];
          const y = h[band * 4] * x + s[band * 2];
          s[band * 2] = -h[band * 4 + 1] * y + s[band * 2 + 1];
          s[band * 2 + 1] = -h[band * 4] * x - h[band * 4 + 2] * y;
          out += y * hiss;
        }
      }
      out *= even + evenRise * i;
      left[i] += out * gainLeft;
      right[i] += out * gainRight;
    }
    if (this.heard > 8) {
      this.steps.splice(0, this.heard);
      this.aimed -= this.heard;
      this.heard = 0;
    }
    if (!this.gate && this.env < 1e-4 && levels[3] + levels[5] < 1e-4) this.stop();
  }

  /** What a posture needs to be as loud as others, for a pitch and a tension */
  loudness(posture: Posture, pitch: number, values: IlmatarValues, size: number) {
    const hz = hertz(pitch);
    const rd = tensionRd(values.tension);
    const amplitudes = this.tables.levels[Math.round(shapeOf(rd))];
    const treble = lift(values.bright) - 1;
    let power = 0;
    for (let k = 0; k < LEVEL_HARMONICS && (k + 1) * hz < 6000; k++) {
      const f = (k + 1) * hz;
      // The ear hears less of the lowest frequencies.
      const ear =
        ((f * f) / (f * f + 200 * 200)) *
        raised(f, LIFT_HZ, treble) *
        raised(f, UPPER_HZ, UPPER_LIFT);
      power += (amplitudes[k] * ear) ** 2 * escape(f, posture, size, 0.4, hz);
    }
    const level = Math.sqrt(power / 2);
    return (USUAL_LEVEL / Math.max(level, USUAL_LEVEL / 30)) ** EVENNESS / USUAL_LEVEL;
  }

  stop() {
    this.active = this.gate = false;
    this.env = 0;
    this.step = 0;
    this.dip = 1;
    this.bent = this.mood = 0;
    this.dipAt = -1;
    this.steps = [];
    this.heard = this.aimed = 0;
    this.tail = undefined;
    this.levels.fill(0);
  }
}

/** The notes that follow each other in one voice, and its singers */
class Line {
  readonly singers: Singer[];
  note: IlmatarNote | undefined;
  /** The notes that were taken from the queue, so that they are not taken again */
  before: IlmatarNote | undefined;
  end = 0;
  /** When the sounds of the next note of this line start, if it is sung without a break */
  next = Infinity;
  /** The note was forgotten before it started */
  forgotten = false;
  sung = 0;
  /** The last pitches of the line, which its turns visit */
  readonly recent: number[] = [];

  constructor(rate: number, tables: Glottis, index: number) {
    this.singers = SINGERS.map((_, singer) => new Singer(rate, tables, singer, index));
  }
  get active() {
    return this.singers.some(({ active }) => active);
  }
}

const same = (a: IlmatarNote | undefined, b: IlmatarNote) =>
  a !== undefined && a.pitch === b.pitch && Math.abs(a.start - b.start) < 1e-4;

export class Ilmatar {
  /** What the singers hear. The knobs with lanes are on their way to `target`. */
  private values: Record<string, number>;
  private readonly target: Record<string, number> = { ...ILMATAR_INITIAL };
  private queue: IlmatarNote[] = [];
  private onset: Onset | undefined;
  private readonly lines: Line[] = [];
  private readonly tables = glottis();
  private readonly pieces = new Map<string, Piece>();
  private held = '';
  private counted = 0;
  private cut = 0;
  private readonly cutSamples: number;
  private readonly left = new Float64Array(CHUNK);
  private readonly right = new Float64Array(CHUNK);
  /** Samples of the chunk that have been handed out */
  private used = CHUNK;
  private level: number;
  private readonly compressor: Compressor;
  private quiet = true;

  constructor(
    private readonly rate: number,
    values: IlmatarValues = {},
  ) {
    this.values = { ...ILMATAR_INITIAL };
    this.cutSamples = Math.max(1, Math.round(rate * 0.005));
    this.compressor = new Compressor(rate);
    this.set(values);
    this.move(1);
    this.level = OUTPUT_GAIN * decibelGain(this.values.level);
  }

  /** Turn the controls. Knobs move smoothly, and a switch takes effect at the next note. */
  set(values: IlmatarValues) {
    const { language, sound } = this.values;
    for (const [id, value] of Object.entries(values)) this.turn(id, value);
    if (this.values.language !== language) this.pieces.clear();
    if (this.values.language !== language || this.values.sound !== sound) this.onset = undefined;
  }

  /** Turn one knob. A lane of the track does it for every block. */
  turn(id: string, value: number) {
    if (!(id in ILMATAR_INITIAL) || !Number.isFinite(value)) return;
    this.target[id] = value;
    if (!ILMATAR_AUTOMATED.some((name) => name === id)) this.values[id] = value;
  }

  /** Take the knobs with lanes a share of the way to where they are turned. They arrive. */
  private move(share: number) {
    for (const id of ILMATAR_AUTOMATED) {
      const aim = this.target[id];
      const from = this.values[id];
      const near = share >= 1 || Math.abs(aim - from) < 1e-4;
      this.values[id] = near ? aim : from + (aim - from) * share;
    }
  }

  /** Add notes. A note that already sounds only takes its new end. */
  add(notes: readonly IlmatarNote[]) {
    next: for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      for (const line of this.lines) {
        if (same(line.note, note)) {
          line.end = note.end;
          line.forgotten = false;
          continue next;
        }
        if (same(line.before, note)) continue next;
      }
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0 && this.queue[index - 1].start > note.start) index--;
      this.queue.splice(index, 0, note);
      this.onset = undefined;
    }
  }

  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear() {
    this.queue = [];
    this.onset = undefined;
    // A singer takes a note before it starts, for the consonants that come before the beat.
    for (const line of this.lines) line.forgotten = true;
  }

  /** Forget every note and fade everything that sounds in a few milliseconds. */
  silence() {
    this.queue = [];
    this.onset = undefined;
    if (this.lines.some(({ active }) => active) && !this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return !this.queue.length && this.quiet;
  }

  /** How many notes sound, their release included */
  get sounding() {
    return this.lines.filter(({ active }) => active).length;
  }

  private pieceOf(lyric: SungLyric | undefined): Piece {
    const language = LANGUAGES[Math.round(this.values.language)] ?? 'en';
    const key = lyric ? `${lyric.part} ${lyric.word}` : '';
    const kept = lyric && this.pieces.get(key);
    if (kept) return kept;
    let unit: Unit | undefined;
    if (lyric) {
      const { phones, next } = lyricSounds(lyric, language);
      unit = unitFrames(phones, next);
    }
    if (!unit?.frames.length) {
      const name = this.held || OPEN_SOUNDS[Math.round(this.values.sound)] || 'AA';
      const nasal = unitFrames([name]);
      unit = nasal.vowel ? vowelUnit(name) : nasal;
      return { unit, mouth: postures(unit, language), lead: 0, held: name };
    }
    const breathes = language === 'en' || language === 'de';
    const frames = unit.frames.map((frame) => {
      const kind = phoneKind(frame.phone ?? '');
      // English and German breathe after P, T and K. A singer also leans on S and its kin.
      const longer =
        frame.step === 2 && breathes ? 1.9 : kind === 'fricative' && frame.hiss > 0 ? 1.25 : 1;
      return longer === 1 ? frame : { ...frame, ms: frame.ms * longer };
    });
    const { hold } = unit;
    unit = { ...unit, frames };
    const lead = frames.slice(0, Math.max(0, hold)).reduce((sum, { ms }) => sum + ms, 0);
    const held = unit.vowel ?? frames[hold]?.phone ?? '';
    const piece = { unit, mouth: postures(unit, language), lead, held };
    if (this.pieces.size >= 256) this.pieces.clear();
    this.pieces.set(key, piece);
    return piece;
  }

  /** The next onset of the queue, with its words read */
  private upcoming() {
    if (this.onset || !this.queue.length) return this.onset;
    const { start } = this.queue[0];
    const notes = this.queue.filter((note) => note.start - start <= ONSET_SECONDS);
    const lyric = notes.find((note) => note.lyric)?.lyric;
    const piece = this.pieceOf(lyric);
    // There is time for a breath where nothing was sung for a while.
    const last = this.lines.reduce((end, line) => Math.max(end, line.end), -Infinity);
    const breath = this.values.inhale > 0 && start - piece.lead / 1000 - last > 0.26 ? 0.24 : 0;
    this.onset = { start, notes, piece, breath };
    for (const line of this.lines) line.next = Infinity;
    this.deal(this.onset).forEach((line) => {
      if (line && this.connects(line, start)) line.next = start - this.lead(line, this.onset!);
    });
    return this.onset;
  }

  private connects(line: Line, start: number) {
    return line.active && line.note !== undefined && start - line.end <= LEGATO_GAP;
  }

  /** Seconds that the sounds before the beat may take from the note before them */
  private lead(line: Line | undefined, { start, piece }: Onset) {
    const wanted = piece.lead / 1000 / clamp(this.values.speed, 0.5, 2);
    if (!line?.note || !this.connects(line, start)) return wanted;
    return Math.min(wanted, 0.55 * (start - line.note.start));
  }

  /** The line that sings each note of an onset: the one that is nearest and free by then */
  private deal({ start, notes }: Onset): (Line | undefined)[] {
    const free = new Set(
      this.lines.filter((line) => !line.active || line.end <= start + OVERLAP || !line.note),
    );
    for (const { slideFrom } of notes) {
      const from = this.lines.find((line) => line.active && line.note?.pitch === slideFrom);
      if (from) free.add(from);
    }
    return notes.map((note) => {
      let best: Line | undefined;
      let least = Infinity;
      for (const line of free) {
        const far = Math.abs((line.note?.pitch ?? note.pitch) - note.pitch);
        const slide = line.active && line.note?.pitch === note.slideFrom ? -100 : 0;
        const cost = far + slide + (this.connects(line, start) ? 0 : 50);
        if (cost < least) [best, least] = [line, cost];
      }
      if (best) free.delete(best);
      return best;
    });
  }

  private begin(onset: Onset, now: number) {
    this.queue.splice(0, onset.notes.length);
    this.onset = undefined;
    const { piece, start, notes } = onset;
    if (piece.held) this.held = piece.held;
    const { values } = this;
    const speed = clamp(values.speed, 0.5, 2);
    const size = 2 ** (values.size / 12);
    const octave = 12 * Math.round(values.octave);
    const { unit, mouth } = piece;
    this.deal(onset).forEach((dealt, index) => {
      const note = notes[index];
      if (note.end <= now) return;
      let line = dealt;
      if (!line && this.lines.length < MAX_LINES) {
        line = new Line(this.rate, this.tables, this.lines.length);
        this.lines.push(line);
      }
      line ??= this.lines.reduce((oldest, next) => (next.sung < oldest.sung ? next : oldest));
      const connected = this.connects(line, start);
      const lead = this.lead(line, onset);
      const hold = unit.hold < 0 ? unit.frames.length : unit.hold;
      const seconds = note.end - start;
      const times = frameTimes(unit, seconds * 1000 + piece.lead / speed, speed).map(
        (ms) => ms / 1000,
      );
      const before = times.slice(0, hold).reduce((sum, time) => sum + time, 0);
      // The consonants end on the beat. What there is no time for is hurried.
      const room = Math.min(lead, before, Math.max(0, start - now));
      const first = Math.max(start - room, now);
      const hurry = before > 0 ? Math.max(room / before, Math.min(1, 0.4)) : 1;
      const pitch = note.pitch + octave;
      const [singer] = line.singers;
      const heldAt = mouth[unit.hold] ?? mouth.find(({ voice }) => voice > 0.8) ?? REST;
      const sounding = heldAt.voice > 0.5 ? heldAt : VOWEL;
      const usual = singer.loudness(sounding, pitch, values, size);
      const { tension, bright } = values;
      const balance = { posture: sounding, pitch, gain: usual, size, tension, bright };
      const gainOf = (posture: Posture) =>
        posture.voice > 0.8 && posture !== heldAt
          ? Math.min(1.6 * usual, singer.loudness(posture, pitch, values, size))
          : usual;
      const steps: Step[] = [];
      let at = first;
      if (onset.breath > 0 && first - onset.breath >= now - 0.03) {
        // Most of a breath is in its middle, and it is over before the voice starts.
        const ready = mouth[Math.max(0, unit.hold)] ?? REST;
        const air = 0.32 * values.inhale;
        const from = first - onset.breath;
        [0.25, 0.7, 1, 0.45, 0].forEach((level, index) => {
          steps.push({ at: from + index * 0.044, posture: inhale(ready, level * air), gain: 1 });
        });
      }
      for (let i = 0; i < hold; i++) {
        steps.push({ at, posture: mouth[i], gain: gainOf(mouth[i]) });
        at += times[i] * hurry;
      }
      const tail: Step[] = [];
      let rest = 0;
      if (unit.hold >= 0) {
        steps.push({ at, posture: mouth[hold], gain: usual });
        for (let i = hold + 1; i < mouth.length; i++) {
          tail.push({ at: rest, posture: mouth[i], gain: gainOf(mouth[i]) });
          rest += times[i];
        }
      }
      // A sound that cannot last ends with its own length.
      const last = mouth.at(-1)!;
      const shut = { ...REST, ...last, voice: 0, breath: 0, hiss: 0 };
      if (last.voice < 0.8) {
        if (tail.length) tail.push({ at: rest, posture: shut, gain: usual });
        else if (unit.hold < 0) steps.push({ at, posture: shut, gain: usual });
      }
      let neighbour = 0;
      for (const other of line.recent) {
        const by = other - note.pitch;
        const near = Math.abs(by);
        if (near >= 1 && near <= 3 && (!neighbour || near < Math.abs(neighbour))) neighbour = by;
      }
      line.recent.push(note.pitch);
      if (line.recent.length > 12) line.recent.shift();
      line.before = line.note;
      line.note = note;
      line.end = note.end;
      line.next = Infinity;
      line.forgotten = false;
      line.sung = this.counted++;
      const count = VOICE_COUNTS[Math.round(values.voices)] ?? 1;
      line.singers.forEach((each, number) => {
        if (number < count) {
          each.sing(
            { ...note, start: Math.max(start, at) },
            pitch,
            steps,
            { steps: tail, seconds: rest },
            now,
            connected && each.active,
            values,
            neighbour,
            balance,
          );
        } else if (each.active) each.release();
      });
    });
  }

  private chunk(now: number) {
    const { values, left, right } = this;
    left.fill(0);
    right.fill(0);
    this.move(this.quiet ? 1 : 1 - Math.exp(-CHUNK / (SMOOTHING_SECONDS * this.rate)));
    for (;;) {
      const onset = this.upcoming();
      if (!onset) break;
      const early =
        onset.breath + Math.max(this.lead(undefined, onset), 0.6 * glideSeconds(values.tune));
      if (onset.start - early - AHEAD - 0.004 > now) break;
      this.begin(onset, now);
    }
    const size = 2 ** (values.size / 12);
    this.quiet = true;
    for (const line of this.lines) {
      if (!line.active) continue;
      const cancelled = line.forgotten && line.note !== undefined && line.note.start > now;
      const end = cancelled ? now : line.end;
      const until = line.next < Infinity ? line.next : end;
      for (const singer of line.singers) {
        if (!singer.active) continue;
        if (now + AHEAD >= singer.closes(until + singer.late))
          singer.close(until + singer.late, now);
        if (line.next === Infinity && now >= end + singer.late) singer.release(values.tune);
        singer.render(left, right, now, values, size);
        if (singer.active) this.quiet = false;
      }
    }
    if (this.quiet) this.compressor.reset();
    this.finish(left, right);
  }

  /** The color, the compressor and the level that all singers share */
  private finish(left: Float64Array, right: Float64Array) {
    const { rate, values } = this;
    const count = VOICE_COUNTS[Math.round(values.voices)] ?? 1;
    const aim = (OUTPUT_GAIN * decibelGain(clamp(values.level, -24, 6))) / count ** 0.4;
    const move = (aim - this.level) * (1 - Math.exp(-1 / (0.01 * rate)));
    const compress = clamp(values.compress, 0, 1);
    for (let i = 0; i < CHUNK; i++) {
      this.level += move;
      const l = left[i];
      const r = right[i];
      const gain = this.level * (compress > 0 ? this.compressor.next(l, r, compress) : 1);
      left[i] = Math.tanh(l * gain);
      right[i] = Math.tanh(r * gain);
    }
  }

  /** Render into both sides. The first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number) {
    // Counted in whole samples, so that the size of the blocks changes nothing
    const origin = Math.round(time * this.rate);
    for (let i = 0; i < left.length; i++) {
      if (this.used === CHUNK) {
        this.chunk((origin + i) / this.rate);
        this.used = 0;
      }
      let gain = 1;
      if (this.cut > 0) {
        gain = --this.cut / this.cutSamples;
        if (!this.cut) {
          for (const line of this.lines) for (const singer of line.singers) singer.stop();
          this.left.fill(0);
          this.right.fill(0);
          this.quiet = true;
        }
      }
      left[i] = this.left[this.used] * gain;
      right[i] = this.right[this.used] * gain;
      this.used++;
    }
  }
}

/** An open vowel, whose level the consonants of a piece without a vowel take */
const VOWEL: Posture = { ...REST, f1: 730, f2: 1090, f3: 2440, voice: 1 };
