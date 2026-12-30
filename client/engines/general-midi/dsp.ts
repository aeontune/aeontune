/**
 * Signal model of the General MIDI instrument: one small voice that every program plays with
 * other numbers. It is plain arithmetic on numbers, so the audio worklet and the offline tests
 * run the same code.
 *
 * A voice is two oscillators, a sine that modulates the phase of the first one, white noise, a
 * two-pole low-pass filter with an envelope, a level envelope, one LFO for vibrato and tremolo
 * and a bend of the pitch at the start of the note.
 */
import { GM_LEVELS } from './levels.js';
import { BRIGHT_OCTAVES, decibelGain, GM_INITIAL, timeFactor, VIBRATO_CENTS } from './params.js';
import { GM_TONES, SAW, SINE, TRIANGLE } from './tones.js';
import type { Tone } from './tones.js';

export interface GmNote {
  /** Seconds on the clock of the caller */
  start: number;
  end: number;
  pitch: number;
  /** From 0 to 1 */
  velocity: number;
}

export type GmValues = Readonly<Record<string, number>>;

/** Notes that sound at once before one of them gives way */
export const MAX_VOICES = 16;
/** A voice that gave way fades in a slot of its own, so the note that took its place can start. */
const SLOTS = MAX_VOICES + 4;
/** Samples between updates of pitch, cutoff, modulation and the LFO */
const CHUNK = 16;
const MAX_QUEUE = 4096;
const TAU = 2 * Math.PI;
const CENT = Math.LN2 / 1200;
/** An envelope has fallen by 60 dB after this many time constants. */
const T60 = Math.log(1000);
const STEAL_SECONDS = 0.004;
const CUT_SECONDS = 0.003;
const SMOOTHING_SECONDS = 0.008;
/** A release leaves its curve this far below the top of the envelope and ends at zero. */
const RELEASE_FLOOR = 1e-4;
/** The sum of many notes bends into full scale above this level. */
const CLIP_KNEE = 0.7;
/** Amplitude follows the velocity to this power, between linear and the square of loud players. */
const VELOCITY_CURVE = 1.7;
/** The sample rate at which white noise has the level that the tones are written for */
const NOISE_RATE = 48_000;
/** The highest frequency of an oscillator, as a share of the sample rate */
const MAX_STEP = 0.45;

const ATTACK = 0;
const DECAY = 1;
const RELEASE = 2;

// Copies of the wave numbers for the code that runs for every sample. Some runtimes look an
// imported value up through its module on each use.
const SINE_WAVE = SINE;
const TRIANGLE_WAVE = TRIANGLE;
const SAW_WAVE = SAW;

const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The correction that takes the aliases out of a step of a wave, around the phase of the step */
function blep(p: number, d: number) {
  if (p < d) {
    const x = p / d;
    return x + x - x * x - 1;
  }
  if (p > 1 - d) {
    const x = (p - 1) / d;
    return x * x + x + x + 1;
  }
  return 0;
}

/** One sample of a wave at phase `p` from 0 to 1, which advances by `d` a sample */
function wave(kind: number, p: number, d: number, width: number) {
  if (kind === SINE_WAVE) return Math.sin(TAU * p);
  if (kind === TRIANGLE_WAVE) {
    const q = p + 0.25;
    return 1 - 4 * Math.abs(q - Math.floor(q) - 0.5);
  }
  if (kind === SAW_WAVE) return 2 * p - 1 - blep(p, d);
  let fall = p + 1 - width;
  if (fall >= 1) fall -= 1;
  // The last term takes out the direct current of an uneven pulse.
  return (p < width ? 1 : -1) + blep(p, d) - blep(fall, d) - (2 * width - 1);
}

function clip(x: number) {
  const size = Math.abs(x);
  if (size <= CLIP_KNEE) return x;
  const room = 1 - CLIP_KNEE;
  return Math.sign(x) * (CLIP_KNEE + room * Math.tanh((size - CLIP_KNEE) / room));
}

class Voice {
  /** It renders */
  active = false;
  /** Its note has not ended. A note that faded while held keeps it, so it is not played again. */
  gate = false;
  /** It gave its place to a newer note and fades out */
  fading = false;
  fade = 1;
  born = 0;
  start = 0;
  end = 0;
  key = 0;
  tone: Tone = GM_TONES[0];
  velocity = 1;
  /** Gain of the program and the velocity */
  level = 0;
  /** Hz of the note at rest */
  hz = 440;
  /** Samples since the note started */
  age = 0;

  p1 = 0;
  p2 = 0;
  pm = 0;
  lfo = 0;
  noise = 1;

  env = 0;
  stage = ATTACK;
  attackStep = 0;
  decayFactor = 1;
  releaseFactor = 1;
  releaseDrop = 0;

  filterEnv = 0;
  filterRising = false;
  filterAttackStep = 0;
  filterRate = 0;
  modulation = 1;
  modulationRate = 0;
  noiseEnv = 1;
  noiseRate = 0;
  bend = 0;
  bendRate = 0;

  /** Where the ramps inside a block stand */
  index = 0;
  tremolo = 1;

  /** State of the filter */
  s1 = 0;
  s2 = 0;
  damping = Math.SQRT2;
}

export class GeneralMidiSynth {
  private values: Record<string, number>;
  private queue: GmNote[] = [];
  private readonly voices = Array.from({ length: SLOTS }, () => new Voice());
  private born = 0;
  private seed = 0x1f123bb5;
  /** Samples rendered. Blocks end on a grid of it, whatever sizes the caller asks for. */
  private clock = 0;
  private asleep = true;
  /** Samples left of the fade that `silence` started */
  private cut = 0;
  private readonly cutSamples: number;
  private readonly stealStep: number;
  private readonly smoothing: number;
  private readonly blockSmoothing: number;
  private readonly bus = new Float64Array(CHUNK);
  /** Keeps the level of filtered noise the same at every sample rate */
  private readonly noiseGain: number;

  // The controls as they sound
  private gain = 1;
  private bright = 0;
  private vibrato = 0;

  constructor(
    private readonly rate: number,
    values: GmValues = {},
    /** Gain of each program. The measurement of the levels passes ones. */
    private readonly levels: readonly number[] = GM_LEVELS,
  ) {
    this.values = { ...GM_INITIAL };
    this.set(values);
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.noiseGain = Math.sqrt(rate / NOISE_RATE);
    this.stealStep = 1 / (STEAL_SECONDS * rate);
    this.smoothing = 1 - Math.exp(-1 / (SMOOTHING_SECONDS * rate));
    this.blockSmoothing = 1 - Math.exp(-CHUNK / (SMOOTHING_SECONDS * rate));
  }

  /**
   * Turn the controls. The knobs move smoothly. A new program plays the notes that start after
   * it, and the notes that sound keep theirs.
   */
  set(values: GmValues) {
    for (const [id, value] of Object.entries(values)) {
      if (id in GM_INITIAL && Number.isFinite(value)) this.values[id] = value;
    }
  }

  /** Add notes. A note that already sounds only takes its new end. */
  add(notes: readonly GmNote[]) {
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
      this.queue.splice(index, 0, { ...note });
    }
  }

  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear() {
    this.queue = [];
  }

  /** Forget every note and fade everything that sounds in a few milliseconds. */
  silence() {
    this.queue = [];
    if (this.asleep) for (const voice of this.voices) voice.gate = false;
    else if (!this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.asleep && !this.queue.length;
  }

  /** How many notes sound, without the ones that fade after giving way */
  get sounding() {
    let count = 0;
    for (const voice of this.voices) if (voice.active && !voice.fading) count++;
    return count;
  }

  private program() {
    return limit(Math.round(this.values.program), 0, GM_TONES.length - 1);
  }

  private random() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x | 0 || 1;
    return this.seed;
  }

  private strike(note: GmNote) {
    const { values, voices, rate } = this;
    if (this.asleep) {
      // Nothing sounds, so the controls can jump to where they were turned.
      this.asleep = false;
      this.gain = decibelGain(values.volume);
      this.bright = values.bright * BRIGHT_OCTAVES;
      this.vibrato = values.vibrato * VIBRATO_CENTS;
    }
    let sounding = 0;
    let free: Voice | undefined;
    let faintest: Voice | undefined;
    let released: Voice | undefined;
    let oldest: Voice | undefined;
    for (const candidate of voices) {
      if (!candidate.active) free ??= candidate;
      else if (candidate.fading) {
        if (!faintest || candidate.fade < faintest.fade) faintest = candidate;
      } else {
        sounding++;
        if (candidate.stage === RELEASE) {
          if (!released || candidate.env < released.env) released = candidate;
        } else if (!oldest || candidate.born < oldest.born) oldest = candidate;
      }
    }
    // The quietest tail gives way first, and the oldest held note where there is no tail.
    const victim = released ?? oldest;
    if (sounding >= MAX_VOICES && victim) {
      victim.fading = true;
      victim.gate = false;
    }
    const voice = free ?? faintest ?? voices[0];

    const program = this.program();
    const tone = GM_TONES[program];
    const pitch = limit(note.pitch, 0, 127);
    const velocity = limit(note.velocity, 0, 1);
    voice.active = voice.gate = true;
    voice.fading = false;
    voice.fade = 1;
    voice.born = ++this.born;
    voice.start = note.start;
    voice.end = note.end;
    voice.key = note.pitch;
    voice.tone = tone;
    voice.velocity = velocity;
    voice.level = (this.levels[program] ?? 1) * velocity ** VELOCITY_CURVE;
    voice.hz = 440 * 2 ** ((pitch - 69) / 12);
    voice.age = 0;
    voice.p1 = voice.p2 = voice.pm = voice.lfo = 0;
    voice.noise = this.random();

    const stretch = timeFactor(values.attack);
    voice.env = 0;
    voice.stage = ATTACK;
    voice.attackStep = 1 / (limit(tone.attack * stretch, 0.0005, 8) * rate);
    // A struck or plucked sound rings longer in the bass and shorter in the treble.
    const scale = tone.sustain > 0 ? 1 : limit(2 ** ((60 - pitch) / 24), 0.35, 2.5);
    voice.decayFactor = Math.exp(-T60 / (tone.decay * scale * rate));
    voice.filterEnv = tone.envAttack > 0 ? 0 : 1;
    voice.filterRising = tone.envAttack > 0;
    voice.filterAttackStep = 1 / (limit(tone.envAttack * stretch, 0.0005, 8) * rate);
    voice.filterRate = T60 / (tone.envDecay * rate);
    voice.modulation = 1;
    voice.modulationRate = tone.fmDecay > 0 ? T60 / (tone.fmDecay * rate) : 0;
    voice.noiseEnv = 1;
    voice.noiseRate = tone.noiseDecay > 0 ? T60 / (tone.noiseDecay * rate) : 0;
    voice.bend = tone.bend;
    voice.bendRate = Math.log(100) / (tone.bendTime * rate);
    voice.index = 0;
    voice.tremolo = 1;
    voice.s1 = voice.s2 = 0;
    // From a quality of 0.7, which has no peak, to one of 14
    voice.damping = Math.SQRT2 / 10 ** (1.3 * limit(tone.resonance, 0, 1));
  }

  private release(voice: Voice) {
    voice.gate = false;
    if (!voice.active || voice.stage === RELEASE) return;
    const seconds = limit(voice.tone.release * timeFactor(this.values.release), 0.005, 12);
    voice.stage = RELEASE;
    voice.releaseFactor = Math.exp(-T60 / (seconds * this.rate));
    // The curve of a release never reaches zero. This small step takes it there.
    voice.releaseDrop = (RELEASE_FLOOR * T60) / (seconds * this.rate);
  }

  /** Render one channel. The first sample is at `time` seconds. */
  render(output: Float32Array, time: number) {
    const { rate, queue, voices } = this;
    const frames = output.length;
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
          if (end <= position) this.release(voice);
          else if (end < next) next = end;
        }
        if (next - position < length) length = next - position;
      }
      if (this.asleep) output.fill(0, position, position + length);
      else this.block(output, position, length);
      position += length;
      this.clock += length;
    }
  }

  private block(output: Float32Array, position: number, length: number) {
    const { values, voices, bus } = this;
    bus.fill(0, 0, length);
    this.bright += (values.bright * BRIGHT_OCTAVES - this.bright) * this.blockSmoothing;
    this.vibrato += (values.vibrato * VIBRATO_CENTS - this.vibrato) * this.blockSmoothing;
    let active = false;
    for (let i = 0; i < SLOTS; i++) {
      const voice = voices[i];
      if (!voice.active) continue;
      this.voice(voice, length);
      active ||= voice.active;
    }
    const target = decibelGain(values.volume);
    let { gain, cut } = this;
    for (let i = 0; i < length; i++) {
      gain += (target - gain) * this.smoothing;
      let sample = clip(bus[i] * gain);
      if (cut > 0) sample *= --cut / this.cutSamples;
      output[position + i] = sample;
    }
    this.gain = gain;
    if (this.cut > 0 && cut === 0) {
      for (const voice of voices) voice.active = voice.gate = voice.fading = false;
      active = false;
    }
    this.cut = cut;
    if (!active) this.asleep = true;
  }

  /** Add `length` samples of a voice to the bus. */
  private voice(v: Voice, length: number) {
    const { rate, bus } = this;
    const t = v.tone;

    // The LFO starts with the note and grows in after its delay.
    const seconds = v.age / rate;
    const grown = t.delay > 0 ? limit((seconds - t.delay) / t.delay, 0, 1) : 1;
    const lfoStep = t.rate / rate;
    const swing = Math.sin(TAU * v.lfo);
    v.lfo += lfoStep * length;
    v.lfo -= Math.floor(v.lfo);
    const cents = (t.vibrato * grown + this.vibrato) * swing + 100 * v.bend;
    v.bend *= Math.exp(-v.bendRate * length);
    const hz = v.hz * Math.exp(cents * CENT);
    const d1 = Math.min(MAX_STEP, hz / rate);
    const d2 = (hz * t.ratio * Math.exp(t.detune * CENT)) / rate;
    const dm = (hz * t.fmRatio) / rate;
    const tremoloStep =
      (1 - t.tremolo * grown * (0.5 - 0.5 * Math.cos(TAU * v.lfo)) - v.tremolo) / length;

    // Modulation that would reach past the top of the band is held back.
    const modulated = t.wave === SINE_WAVE && t.fm > 0 && dm < MAX_STEP;
    let indexStep = 0;
    if (modulated) {
      if (v.modulationRate > 0) v.modulation *= Math.exp(-v.modulationRate * length);
      const depth = t.fm * (t.fmSustain + (1 - t.fmSustain) * v.modulation);
      const room = Math.max(0, (MAX_STEP - d1) / dm - 1);
      const index = Math.min(depth * (0.5 + 0.5 * v.velocity), room);
      if (v.age === 0) v.index = index;
      indexStep = (index - v.index) / length;
    }

    if (v.filterRising) {
      v.filterEnv += v.filterAttackStep * length;
      if (v.filterEnv >= 1) {
        v.filterEnv = 1;
        v.filterRising = false;
      }
    } else {
      v.filterEnv = t.envSustain + (v.filterEnv - t.envSustain) * Math.exp(-v.filterRate * length);
    }
    const octaves =
      (t.key * (v.key - 60)) / 12 +
      t.env * v.filterEnv +
      this.bright -
      t.velocity * (1 - v.velocity);
    const g = Math.tan((Math.PI * limit(t.cutoff * 2 ** octaves, 30, MAX_STEP * rate)) / rate);
    const k = v.damping;
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;

    const tones = t.tone > 0;
    const first = t.tone * (1 - t.mix);
    const second = d2 < MAX_STEP ? t.tone * t.mix : 0;
    const noise = t.noise * v.noiseEnv * this.noiseGain;
    if (v.noiseRate > 0) v.noiseEnv *= Math.exp(-v.noiseRate * length);
    const { wave: wave1, wave2, width } = t;
    const fadeStep = v.fading ? this.stealStep : 0;

    let { p1, p2, pm, env, stage, index, tremolo, s1, s2, fade } = v;
    let random = v.noise;
    for (let i = 0; i < length; i++) {
      if (stage === ATTACK) {
        env += v.attackStep;
        if (env >= 1) {
          env = 1;
          stage = DECAY;
        }
      } else if (stage === DECAY) {
        env = t.sustain + (env - t.sustain) * v.decayFactor;
      } else {
        env = env * v.releaseFactor - v.releaseDrop;
        if (env <= 0) {
          v.active = false;
          break;
        }
      }

      let x = 0;
      if (tones) {
        if (modulated) {
          index += indexStep;
          x = first * Math.sin(TAU * p1 + index * Math.sin(TAU * pm));
          pm += dm;
          if (pm >= 1) pm -= 1;
        } else {
          x = first * wave(wave1, p1, d1, width);
        }
        p1 += d1;
        if (p1 >= 1) p1 -= 1;
        if (second > 0) {
          x += second * wave(wave2, p2, d2, width);
          p2 += d2;
          if (p2 >= 1) p2 -= 1;
        }
      }
      if (noise > 0) {
        random ^= random << 13;
        random ^= random >>> 17;
        random ^= random << 5;
        x += (noise * (random | 0)) / 2147483648;
      }

      const v3 = x - s2;
      const v1 = a1 * s1 + a2 * v3;
      const v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;

      tremolo += tremoloStep;
      if (fadeStep > 0) {
        fade -= fadeStep;
        if (fade <= 0) {
          v.active = false;
          break;
        }
      }
      bus[i] += v2 * env * tremolo * fade * v.level;
    }
    // A struck sound that was held until it faded leaves its place to other notes.
    if (stage === DECAY && t.sustain <= 0 && env < RELEASE_FLOOR) v.active = false;

    v.p1 = p1;
    v.p2 = p2;
    v.pm = pm;
    v.env = env;
    v.stage = stage;
    v.index = index;
    v.tremolo = tremolo;
    v.s1 = s1;
    v.s2 = s2;
    v.fade = fade;
    v.noise = random;
    v.age += length;
  }
}
