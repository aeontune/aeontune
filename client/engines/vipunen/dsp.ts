/**
 * Signal model of Vipunen, a machine voice that speaks and sings through a channel vocoder.
 *
 * The file has no Web Audio or DOM types, so the same model runs in an audio worklet in the
 * browser and in Node for tests and measurements. README.md describes the signal path.
 */
import type { SungLyric } from '../../../shared/lyrics.js';
import { Compressor } from './compressor.js';
import { LowCut } from './lowcut.js';
import {
  attackSeconds,
  BAND_COUNTS,
  brightSlope,
  decibelGain,
  deessDecibels,
  detuneCents,
  lowCutHz,
  releaseSeconds,
  responseSeconds,
  vibratoCents,
  VIPUNEN_INITIAL,
} from './params.js';
import { frameTimes, unitFrames, vowelUnit } from './phones.js';
import type { Frame, Unit } from './phones.js';
import { PinkNoise } from './pink.js';
import { LANGUAGES, lyricSounds } from './text.js';

/** A note on the audio clock, in seconds */
export interface VipunenNote {
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** What the note says. A note without words carries on the vowel before it. */
  readonly lyric?: SungLyric;
}

export type VipunenValues = Readonly<Record<string, number>>;

export const MAX_VOICES = 8;
const MAX_QUEUE = 4096;
/** Samples between the moments when the mouth moves and the controls are read */
const CHUNK = 16;
const MAX_BANDS = BAND_COUNTS[BAND_COUNTS.length - 1];
/** The lowest and the highest band of the vocoder, in hertz */
const BAND_LOW = 140;
const BAND_HIGH = 8600;
/** Notes that start within this many seconds are one onset and say one piece of the words */
const ONSET_SECONDS = 0.002;
/** Seconds that a band takes to rise when the voice enters it */
const BAND_ATTACK = 0.002;
/** The widths of the three moving formants and the fixed fourth one, in hertz */
const FORMANT_WIDTHS = [70, 100, 150, 250];
const FOURTH_FORMANT = 3400;
/** The range that the pitch of the inner voice is folded to: an octave from E2 */
const VOICE_LOW = 82.41;
const VIBRATO_HZ = 5.5;
const PULSE_WIDTH = 0.2;
/** Brings the pulse to the loudness of the saw */
const PULSE_GAIN = 0.5;
/** Seconds of silence after the last note before the model rests */
const REST_SECONDS = 0.3;
const SOURCE_GAIN = 0.05;
const HISS_GAIN = 0.04;
/** Trims the vocoder so that one note at full velocity peaks near -12 dBFS */
const VOCODER_GAIN = 9;
const DRY_GAIN = 0.8;
/** The level of the noise that takes the place of the notes in a hiss, and of the Noise control */
const NOISE_GAIN = 0.25;
const WHISPER_GAIN = 1;
/** Seconds over which De-ess listens to the carrier, and the part of its knob that brings it in */
const DEESS_SECONDS = 0.01;
const DEESS_ONSET = 0.1;
/** The notes have higher peaks than noise of the same power, so they get less of it in a hiss */
const DEESS_MATCH = 0.6;
/**
 * Brings the mean level of a band to the level that the follower finds without Smooth. A narrow
 * band hears one harmonic of the inner voice, and a wide one hears its pulses, which have high
 * peaks over their mean.
 */
const smoothGain = (width: number) => 1.5 + Math.min(1, Math.max(0, Math.log2(width / 75) / 1.7));
/** How much of the sample before is taken from a sample of the carrier */
const CARRIER_TILT = 0.85;
const BUZZ_GAIN = 4;
/** What a track without any words sings */
const OPEN_VOWEL = { en: 'AA', fi: 'a', fr: 'fa', de: 'ga:' } as const;
/**
 * A triangle at full. It is nearly all fundamental, which fills the lowest bands in every vowel
 * and covers the rest of the speech, so it stays 8 dB under a saw in a held AA at A3.
 */
const TRIANGLE_GAIN = 0.7;
/** Brings pink noise at full to the loudness of a saw, in a held AA at A3 */
const PINK_GAIN = 1.19;

class Tone {
  active = false;
  gate = false;
  key = 0;
  start = 0;
  end = 0;
  level = 0;
  hz = 0;
  env = 0;
  age = 0;
  born = 0;
  readonly phase = new Float64Array(2);
}

/** The step that keeps a saw or a pulse free of aliasing where it jumps */
function blep(phase: number, step: number) {
  if (phase < step) {
    const t = phase / step;
    return t + t - t * t - 1;
  }
  if (phase > 1 - step) {
    const t = (phase - 1) / step;
    return t * t + t + t + 1;
  }
  return 0;
}

const saw = (phase: number, step: number) => 2 * phase - 1 - blep(phase, step);

/** How much of the corner of a triangle falls on a sample at this distance from it, in phase */
function corner(distance: number, step: number) {
  const t = 1 - Math.abs(distance) / step;
  return t > 0 ? t * t * t : 0;
}

/**
 * A triangle from -1 to 1 with its top at phase 0. Its corners are rounded over the two samples
 * around them, which holds its aliasing down as `blep` does for a jump.
 */
export function triangle(phase: number, step: number) {
  const top = corner(phase, step) + corner(phase - 1, step);
  return 4 * Math.abs(phase - 0.5) - 1 + (corner(phase - 0.5, step) - top) * step * (4 / 3);
}

export class Vipunen {
  private values: Record<string, number>;
  private queue: VipunenNote[] = [];
  private readonly voices = Array.from({ length: MAX_VOICES }, () => new Tone());
  private born = 0;
  private seed = 0x1f3a5c7;
  private clock = 0;
  private asleep = true;
  private quiet = 0;
  /** Samples left of the fade that `silence` started */
  private cut = 0;
  private readonly cutSamples: number;

  // The mouth: the frames of the piece that is said, and where the formants and levels are.
  private frames: readonly Frame[] = [];
  private times: number[] = [];
  private frame = -1;
  private frameLeft = 0;
  private speaking = false;
  private onset = -Infinity;
  /** When the note of the piece that is said ends, and which frame of the piece it holds */
  private onsetEnd = 0;
  private hold = -1;
  /** The vowel that a note without words carries on */
  private vowel = '';
  private readonly units = new Map<string, Unit>();
  private readonly formants = new Float64Array([500, 1500, 2500]);
  private readonly aims = new Float64Array([500, 1500, 2500]);
  private glide = 0.045;
  private voice = 0;
  private breath = 0;
  private hiss = 0;
  private voiceAim = 0;
  private breathAim = 0;
  private hissAim = 0;
  private hissHz = 4000;
  /** The pitch and the phase of the inner voice */
  private voiceHz = 110;
  private voicePhase = 0;
  /** Two numbers of state for each formant, and its three coefficients */
  private readonly formantState = new Float64Array(8);
  private readonly formantGain = new Float64Array(4);
  private readonly formantB = new Float64Array(4);
  private readonly formantC = new Float64Array(4);
  private readonly hissState = new Float64Array(2);

  // The vocoder
  private bands = 0;
  private shift = 0;
  private formantShift = NaN;
  private bright = 0;
  private brightSet = 0;
  private readonly analysis = new Float64Array(MAX_BANDS * 3);
  private readonly synthesis = new Float64Array(MAX_BANDS * 3);
  private readonly analysisState = new Float64Array(MAX_BANDS * 4);
  private readonly synthesisState = new Float64Array(MAX_BANDS * 4);
  private readonly envelope = new Float64Array(MAX_BANDS);
  private readonly weight = new Float64Array(MAX_BANDS);
  private readonly side = new Float64Array(MAX_BANDS);
  /** Running sums of what the bands hear, from which Smooth takes means over a period */
  private readonly sums: Float64Array;
  private readonly sumSize: number;
  private readonly total = new Float64Array(MAX_BANDS);
  private readonly lift = new Float64Array(MAX_BANDS);
  private sumAt = 0;

  private vibratoPhase = 0;
  private carrierLast = 0;
  private level = 1;
  /** Where the controls of the carrier mixer, the low cut and the compressor are on their way */
  private triangle = 0;
  private pink = 0;
  private noise = 0;
  private lowCut = 0;
  private compress = 0;
  private deess = 0;
  private smooth = 0;
  /** What De-ess hears: the last sample of the buzz and the power of its treble */
  private buzzLast = 0;
  private treble = 0;
  private readonly pinkNoise: PinkNoise;
  private readonly lowCutFilter: LowCut;
  private readonly compressor: Compressor;
  private readonly soft = new Float64Array(CHUNK);
  private readonly carrier = new Float64Array(CHUNK);
  private readonly modulator = new Float64Array(CHUNK);
  private readonly gates = new Float64Array(CHUNK);
  private readonly sumLeft = new Float64Array(CHUNK);
  private readonly sumRight = new Float64Array(CHUNK);

  /** Vipunen has nothing that follows the tempo, so the model does not take it. */
  constructor(
    private readonly rate: number,
    values: VipunenValues = {},
  ) {
    this.values = { ...VIPUNEN_INITIAL };
    this.cutSamples = Math.max(1, Math.round(rate * 0.004));
    for (let index = 0; index < 4; index++) {
      this.formantC[index] = -Math.exp((-2 * Math.PI * FORMANT_WIDTHS[index]) / rate);
    }
    this.sumSize = 2 ** Math.ceil(Math.log2(rate / VOICE_LOW + 2));
    this.sums = new Float64Array(this.sumSize * MAX_BANDS);
    this.pinkNoise = new PinkNoise(rate);
    this.lowCutFilter = new LowCut(rate);
    this.compressor = new Compressor(rate);
    this.set(values);
    this.level = decibelGain(this.values.level);
    this.settle();
    this.lowCut = this.approach(0, 'lowcut', 1);
    this.compress = this.approach(0, 'compress', 1);
  }

  /** Turn the controls. Knobs move smoothly; the switches take effect at the next chunk. */
  set(values: VipunenValues) {
    const language = this.values.language;
    for (const [id, value] of Object.entries(values)) {
      if (id in VIPUNEN_INITIAL && Number.isFinite(value)) this.values[id] = value;
    }
    // A word sounds different in another language.
    if (this.values.language !== language) this.units.clear();
  }

  /** Turn one knob. A lane of the track does it for every block. */
  turn(id: string, value: number) {
    if (id in VIPUNEN_INITIAL && Number.isFinite(value)) this.values[id] = value;
  }

  /** Put the carrier mixer, De-ess and Smooth where they are turned to, while nothing sounds. */
  private settle() {
    this.triangle = this.approach(0, 'triangle', 1);
    this.pink = this.approach(0, 'pink', 1);
    this.noise = this.approach(0, 'noise', 1);
    this.deess = this.approach(0, 'deess', 1);
    this.smooth = this.approach(0, 'smooth', 1);
  }

  /** Add notes. A note that already sounds only takes its new end. */
  add(notes: readonly VipunenNote[]) {
    next: for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      for (const voice of this.voices) {
        if (voice.gate && voice.key === note.pitch && Math.abs(voice.start - note.start) < 1e-4) {
          voice.end = note.end;
          this.stretch(note);
          continue next;
        }
      }
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0 && this.queue[index - 1].start > note.start) index--;
      this.queue.splice(index, 0, note);
    }
  }

  /** The held sound of the piece that is said ends with the new end of its note. */
  private stretch(note: VipunenNote) {
    if (Math.abs(note.start - this.onset) > ONSET_SECONDS || note.end === this.onsetEnd) return;
    const longer = (note.end - this.onsetEnd) * this.rate;
    this.onsetEnd = note.end;
    if (!this.speaking || this.hold < 0 || this.frame > this.hold) return;
    if (this.frame === this.hold) this.frameLeft = Math.max(0, this.frameLeft + longer);
    else this.times[this.hold] = Math.max(0, this.times[this.hold] + longer);
  }

  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear() {
    this.queue = [];
  }

  /** Forget every note and fade everything that sounds in a few milliseconds. */
  silence() {
    this.queue = [];
    if (!this.asleep && !this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.asleep && !this.queue.length;
  }

  /** How many notes sound, their release included */
  get sounding() {
    return this.voices.filter(({ active }) => active).length;
  }

  /** A control from 0 to 1 on its way to where it was turned. It arrives, so 0 is really off. */
  private approach(from: number, id: string, share: number) {
    const aim = Math.min(1, Math.max(0, this.values[id]));
    return Math.abs(aim - from) < 1e-4 ? aim : from + (aim - from) * share;
  }

  private random() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 0x8000_0000 - 1;
  }

  private rest() {
    this.asleep = true;
    this.quiet = 0;
    this.cut = 0;
    this.speaking = false;
    this.voice = this.breath = this.hiss = 0;
    this.voiceAim = this.breathAim = this.hissAim = 0;
    this.onset = -Infinity;
    this.formantState.fill(0);
    this.hissState.fill(0);
    this.carrierLast = this.buzzLast = this.treble = 0;
    this.sums.fill(0);
    this.total.fill(0);
    this.pinkNoise.reset();
    this.lowCutFilter.reset();
    this.compressor.reset();
    this.analysisState.fill(0);
    this.synthesisState.fill(0);
    this.envelope.fill(0);
    for (const voice of this.voices) voice.active = voice.gate = false;
  }

  /** The frames of what a note says: its piece of the words, or the vowel that is carried on */
  private unitOf(lyric: SungLyric | undefined): Unit {
    const language = LANGUAGES[Math.round(this.values.language)] ?? 'en';
    const carried = vowelUnit(this.vowel || OPEN_VOWEL[language]);
    if (!lyric) return carried;
    const key = `${lyric.part} ${lyric.word}`;
    let unit = this.units.get(key);
    if (!unit) {
      const { phones, next } = lyricSounds(lyric, language);
      unit = unitFrames(phones, next);
      if (this.units.size >= 256) this.units.clear();
      this.units.set(key, unit);
    }
    return unit.frames.length ? unit : carried;
  }

  private speak(note: VipunenNote) {
    const unit = this.unitOf(note.lyric);
    if (unit.vowel) this.vowel = unit.vowel;
    const scale = this.rate / 1000;
    const speed = Math.min(2, Math.max(0.5, this.values.speed));
    this.frames = unit.frames;
    this.hold = unit.hold;
    this.onsetEnd = note.end;
    this.times = frameTimes(unit, (note.end - note.start) * 1000, speed).map((ms) => ms * scale);
    this.frame = -1;
    this.frameLeft = 0;
    this.speaking = true;
    let hz = 440 * 2 ** ((note.pitch - 69) / 12);
    while (hz >= VOICE_LOW * 2) hz /= 2;
    while (hz < VOICE_LOW) hz *= 2;
    this.voiceHz = hz;
  }

  private strike(note: VipunenNote, now: number) {
    if (note.end <= now) return;
    if (this.asleep) {
      this.asleep = false;
      this.quiet = 0;
      this.settle();
    }
    if (Math.abs(note.start - this.onset) > ONSET_SECONDS) {
      this.onset = note.start;
      this.speak(note);
    }
    let voice = this.voices.find(({ active }) => !active);
    if (!voice) {
      // Every voice sounds: the note takes the one that has sounded longest.
      voice = this.voices.reduce((oldest, next) => (next.born < oldest.born ? next : oldest));
    } else {
      voice.env = 0;
      voice.phase[0] = (this.random() + 1) / 2;
      voice.phase[1] = (this.random() + 1) / 2;
    }
    voice.active = voice.gate = true;
    voice.key = note.pitch;
    voice.start = note.start;
    voice.end = note.end;
    voice.level = Math.min(1, Math.max(0, note.velocity)) ** 1.5;
    voice.hz = 440 * 2 ** ((note.pitch - 69) / 12);
    voice.age = 0;
    voice.born = this.born++;
  }

  /** Render into both sides. The first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number) {
    const { rate, queue, voices } = this;
    const frames = left.length;
    // An event is due at the first sample whose middle is at or after it.
    const origin = time * rate + 0.5;
    let position = 0;
    while (position < frames) {
      let length = Math.min(CHUNK - (this.clock % CHUNK), frames - position);
      if (this.cut > 0) {
        length = Math.min(length, this.cut);
      } else {
        while (queue.length && Math.ceil(queue[0].start * rate - origin) <= position) {
          this.strike(queue.shift()!, time + position / rate);
        }
        let next = queue.length ? Math.ceil(queue[0].start * rate - origin) : Infinity;
        for (const voice of voices) {
          if (!voice.gate) continue;
          const end = Math.ceil(voice.end * rate - origin);
          if (end <= position) voice.gate = false;
          else if (end < next) next = end;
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

  /** Move the mouth: step through the frames and glide the formants and levels to them. */
  private mouth(length: number) {
    const { rate, formants, aims } = this;
    if (this.speaking) {
      this.frameLeft -= length;
      while (this.frameLeft <= 0) {
        const next = this.frames[++this.frame];
        if (!next) {
          this.speaking = false;
          this.voiceAim = this.breathAim = this.hissAim = 0;
          break;
        }
        aims[0] = next.f1;
        aims[1] = next.f2;
        aims[2] = next.f3;
        this.voiceAim = next.voice;
        this.breathAim = next.breath;
        this.hissAim = next.hiss;
        if (next.hiss > 0) this.hissHz = next.hissHz;
        this.glide = Math.max(0.003, next.glide / 1000);
        // A mouth that was silent opens where the sound is.
        if (this.voice + this.breath + this.hiss < 0.01) formants.set(aims);
        this.frameLeft += this.times[this.frame];
      }
    }
    const level = 1 - Math.exp(-length / (0.004 * rate));
    this.voice += (this.voiceAim - this.voice) * level;
    this.breath += (this.breathAim - this.breath) * level;
    this.hiss += (this.hissAim - this.hiss) * level;
    const move = 1 - Math.exp((-3 * length) / (this.glide * rate));
    for (let index = 0; index < 4; index++) {
      const hz =
        index < 3 ? (formants[index] += (aims[index] - formants[index]) * move) : FOURTH_FORMANT;
      const c = this.formantC[index];
      const b = 2 * Math.sqrt(-c) * Math.cos((2 * Math.PI * hz) / rate);
      this.formantB[index] = b;
      this.formantGain[index] = 1 - b - c;
    }
  }

  /** Set the bands of the vocoder: where they listen and, moved by Formant, where they sound */
  private tune(length: number) {
    const { rate, values } = this;
    const bands = BAND_COUNTS[Math.round(values.bands)] ?? 16;
    this.shift += (values.formant - this.shift) * (1 - Math.exp(-length / (0.002 * rate)));
    if (Math.abs(values.formant - this.shift) < 0.01) this.shift = values.formant;
    this.bright += (values.bright - this.bright) * (1 - Math.exp(-length / (0.005 * rate)));
    if (Math.abs(values.bright - this.bright) < 1e-3) this.bright = values.bright;
    const { bright } = this;
    if (bands === this.bands && this.shift === this.formantShift && bright === this.brightSet) {
      return;
    }
    if (bands !== this.bands) {
      this.analysisState.fill(0);
      this.synthesisState.fill(0);
      this.envelope.fill(0);
    }
    this.bands = bands;
    this.formantShift = this.shift;
    this.brightSet = bright;
    const ratio = (BAND_HIGH / BAND_LOW) ** (1 / (bands - 1));
    // Two filters in a row narrow a band, so each is a little wider than the band.
    const q = (0.75 * Math.sqrt(ratio)) / (ratio - 1);
    const moved = 2 ** (this.shift / 12);
    const coefficients = (to: Float64Array, band: number, hz: number) => {
      const w = (2 * Math.PI * hz) / rate;
      const alpha = Math.sin(w) / (2 * q);
      to[band * 3] = alpha / (1 + alpha);
      to[band * 3 + 1] = (-2 * Math.cos(w)) / (1 + alpha);
      to[band * 3 + 2] = (1 - alpha) / (1 + alpha);
    };
    for (let band = 0; band < bands; band++) {
      const hz = BAND_LOW * ratio ** band;
      coefficients(this.analysis, band, hz);
      const sounds = hz * moved;
      const audible = sounds > 40 && sounds < rate * 0.45;
      coefficients(this.synthesis, band, audible ? sounds : hz);
      // Speech and a saw both fall towards the treble, so the upper bands are lifted.
      this.weight[band] = audible ? Math.min(8, Math.max(0.7, (hz / 500) ** 0.9)) : 0;
      this.weight[band] *= decibelGain(brightSlope(bright) * Math.log2(hz / 1000));
      this.lift[band] = smoothGain(hz * (ratio - 1));
      this.side[band] = band % 2 ? 0.6 : -0.6;
    }
  }

  private block(left: Float32Array, right: Float32Array, position: number, length: number) {
    const { rate, values, voices, carrier, soft, modulator, gates, sumLeft, sumRight } = this;
    // The mouth and the bands move on a grid of the clock, whatever blocks the caller asks for.
    if (this.clock % CHUNK === 0) {
      this.mouth(CHUNK);
      this.tune(CHUNK);
    }

    const glide = 1 - Math.exp(-length / (0.005 * rate));
    this.triangle = this.approach(this.triangle, 'triangle', glide);
    this.pink = this.approach(this.pink, 'pink', glide);
    this.noise = this.approach(this.noise, 'noise', glide);
    // A filter that is turned on starts from rest and not from where it was left.
    if (this.lowCut === 0) this.lowCutFilter.reset();
    this.lowCut = this.approach(this.lowCut, 'lowcut', glide);
    this.compress = this.approach(this.compress, 'compress', glide);
    this.deess = this.approach(this.deess, 'deess', glide);
    // Smooth starts from rest too, and not from sums that stopped when it was turned off.
    if (this.smooth === 0 && this.values.smooth > 0) {
      this.sums.fill(0);
      this.total.fill(0);
    }
    this.smooth = this.approach(this.smooth, 'smooth', glide);

    // The carrier: the notes as saws or pulses, and noise where the voice hisses. The triangles
    // are kept apart, because they do not pass the tilt.
    const attack = 1 / (attackSeconds(values.attack) * rate);
    const release = Math.exp(-3 / (releaseSeconds(values.release) * rate));
    const pulse = Math.round(values.wave) === 1;
    const octave = 2 ** Math.round(values.octave);
    const detune = 2 ** (detuneCents(values.detune) / 1200);
    const vibrato = vibratoCents(values.vibrato) / 1200;
    this.vibratoPhase = (this.vibratoPhase + (VIBRATO_HZ * length) / rate) % 1;
    const wobble = Math.sin(2 * Math.PI * this.vibratoPhase) * vibrato;
    const triangles = this.triangle > 0;
    // Where a triangle has its top, so that it adds to the wave beside it and does not cancel it
    const top = pulse ? PULSE_WIDTH / 2 : 0.5;
    carrier.fill(0, 0, length);
    soft.fill(0, 0, length);
    gates.fill(0, 0, length);
    let active = 0;
    for (const voice of voices) {
      if (!voice.active) continue;
      active++;
      // Vibrato comes in after the start of a note, as a singer brings it in.
      const depth = Math.min(1, Math.max(0, (voice.age / rate - 0.2) / 0.3));
      const step = (voice.hz * octave * 2 ** (wobble * depth)) / rate;
      const steps = [Math.min(0.45, step / detune), Math.min(0.45, step * detune)];
      voice.age += length;
      let { env } = voice;
      for (let i = 0; i < length; i++) {
        if (voice.gate) env = Math.min(1, env + attack);
        else env *= release;
        let sample = 0;
        let round = 0;
        for (let osc = 0; osc < 2; osc++) {
          const by = steps[osc];
          let phase = voice.phase[osc] + by;
          if (phase >= 1) phase -= 1;
          voice.phase[osc] = phase;
          sample += pulse
            ? (saw(phase, by) - saw((phase + PULSE_WIDTH) % 1, by)) * PULSE_GAIN
            : saw(phase, by);
          if (triangles) round += triangle((phase + top) % 1, by);
        }
        const gain = env * voice.level;
        carrier[i] += sample * gain * 0.5;
        soft[i] += round * gain * 0.5;
        gates[i] += gain;
      }
      voice.env = env;
      if (!voice.gate && env < 1e-4) voice.active = false;
    }

    // The inner voice, which the vocoder listens to: a buzz and breath through the formants,
    // and hiss through a band of its own.
    const unvoiced = Math.min(1, 1.2 * (this.breath + this.hiss));
    const { noise } = this;
    const sibilance = Math.min(1, Math.max(0, values.sibilance)) * unvoiced;
    const tone = (1 - noise) * (1 - 0.85 * sibilance);
    const air = noise * WHISPER_GAIN + sibilance * (1 - noise) * NOISE_GAIN;
    // Without De-ess the notes are louder in the treble than the noise that takes their place, so
    // a hiss gets louder where Sibilance is turned down. De-ess lets no more of the notes into a
    // hiss than the noise would be, and then lowers the hiss.
    const even = Math.min(1, this.deess / DEESS_ONSET);
    const listen = 1 - Math.exp(-1 / (DEESS_SECONDS * rate));
    const kept = (1 - noise) * (1 - unvoiced);
    const share = Math.sqrt(1 - Math.min(1, Math.max(0, values.sibilance)) ** 2);
    const hissing = (1 - noise) * unvoiced * share;
    const hissGain =
      this.deess > 0 ? HISS_GAIN * decibelGain(-deessDecibels(this.deess)) : HISS_GAIN;
    // The triangle is a sound of the notes and gives way to noise as they do. Pink noise is
    // added to whatever the carrier is.
    const body = this.triangle * TRIANGLE_GAIN * tone;
    const haze = this.pink * PINK_GAIN;
    const voiceStep = this.voiceHz / rate;
    const { formantState: state, formantGain, formantB, formantC, hissState } = this;
    const w = (2 * Math.PI * Math.min(this.hissHz, rate * 0.45)) / rate;
    const alpha = Math.sin(w) / 2.4;
    const hissB = alpha / (1 + alpha);
    const hissA1 = (-2 * Math.cos(w)) / (1 + alpha);
    const hissA2 = (1 - alpha) / (1 + alpha);
    for (let i = 0; i < length; i++) {
      const gate = Math.min(1, gates[i]);
      gates[i] = gate;
      // A saw falls by half for each octave. Taking the difference of its samples makes it a
      // buzz that is as strong in the treble as in the bass, which is what a vocoder plays best.
      const raw = carrier[i];
      const buzz = (raw - CARRIER_TILT * this.carrierLast) * BUZZ_GAIN;
      this.carrierLast = raw;
      // The steps from sample to sample are mostly treble, in the notes and in the noise alike.
      // De-ess hears them while it is off too, so that it knows the level when a lane turns it on.
      const step = buzz - this.buzzLast;
      this.buzzLast = buzz;
      this.treble += (step * step - this.treble) * listen;
      let played = tone;
      if (even > 0) {
        const limit = (NOISE_GAIN * DEESS_MATCH * gate) ** 2 * (2 / 3);
        const match = this.treble > limit ? Math.sqrt(limit / this.treble) : 1;
        played += (kept + hissing * match - tone) * even;
      }
      carrier[i] = buzz * played + this.random() * gate * air;
      // The sources of the mixer join after the tilt, which would brighten both.
      if (triangles) carrier[i] += soft[i] * body;
      if (haze > 0) carrier[i] += this.pinkNoise.next() * gate * haze;
      this.voicePhase += voiceStep;
      if (this.voicePhase >= 1) this.voicePhase -= 1;
      let sample =
        (saw(this.voicePhase, voiceStep) * this.voice + this.random() * this.breath * 0.6) *
        SOURCE_GAIN;
      for (let index = 0; index < 4; index++) {
        const out =
          formantGain[index] * sample +
          formantB[index] * state[index * 2] +
          formantC[index] * state[index * 2 + 1];
        state[index * 2 + 1] = state[index * 2];
        state[index * 2] = out;
        sample = out;
      }
      const rush = this.random() * this.hiss * hissGain;
      const hissed = hissB * rush + hissState[0];
      hissState[0] = -hissA1 * hissed + hissState[1];
      hissState[1] = -hissB * rush - hissA2 * hissed;
      modulator[i] = sample + hissed;
    }

    // The vocoder: each band follows the level of the inner voice and plays the carrier at it.
    const rise = 1 - Math.exp(-1 / (BAND_ATTACK * rate));
    const fall = 1 - Math.exp(-1 / (responseSeconds(values.response) * rate));
    const spread = Math.min(1, Math.max(0, values.spread));
    const { analysis, synthesis, analysisState, synthesisState, envelope } = this;
    sumLeft.fill(0, 0, length);
    sumRight.fill(0, 0, length);
    // A band hears the pulses of the inner voice, and a fast Response follows each of them, which
    // is heard as an undertone between the notes. The mean over one period has no pulses left.
    const { smooth, sums, total, sumSize, sumAt } = this;
    const mask = sumSize - 1;
    const period = Math.min(mask, Math.round(rate / this.voiceHz));
    for (let band = 0; band < this.bands; band++) {
      const c = band * 3;
      const s = band * 4;
      const aB = analysis[c];
      const aA1 = analysis[c + 1];
      const aA2 = analysis[c + 2];
      const sB = synthesis[c];
      const sA1 = synthesis[c + 1];
      const sA2 = synthesis[c + 2];
      let a1 = analysisState[s];
      let a2 = analysisState[s + 1];
      let a3 = analysisState[s + 2];
      let a4 = analysisState[s + 3];
      let s1 = synthesisState[s];
      let s2 = synthesisState[s + 1];
      let s3 = synthesisState[s + 2];
      let s4 = synthesisState[s + 3];
      let level = envelope[band];
      const row = band * sumSize;
      const lift = this.lift[band];
      let sum = total[band];
      const gain = this.weight[band];
      const gainLeft = gain * (1 - spread * this.side[band]);
      const gainRight = gain * (1 + spread * this.side[band]);
      for (let i = 0; i < length; i++) {
        let x = modulator[i];
        let y = aB * x + a1;
        a1 = -aA1 * y + a2;
        a2 = -aB * x - aA2 * y;
        x = y;
        y = aB * x + a3;
        a3 = -aA1 * y + a4;
        a4 = -aB * x - aA2 * y;
        let heard = y < 0 ? -y : y;
        if (smooth > 0) {
          const now = sumAt + i;
          sum += heard;
          sums[row + (now & mask)] = sum;
          const before = sums[row + ((now - period) & mask)];
          heard += (((sum - before) / period) * lift - heard) * smooth;
        }
        level += (heard - level) * (heard > level ? rise : fall);
        x = carrier[i];
        y = sB * x + s1;
        s1 = -sA1 * y + s2;
        s2 = -sB * x - sA2 * y;
        x = y;
        y = sB * x + s3;
        s3 = -sA1 * y + s4;
        s4 = -sB * x - sA2 * y;
        const out = y * level;
        sumLeft[i] += out * gainLeft;
        sumRight[i] += out * gainRight;
      }
      analysisState[s] = a1;
      analysisState[s + 1] = a2;
      analysisState[s + 2] = a3;
      analysisState[s + 3] = a4;
      synthesisState[s] = s1;
      synthesisState[s + 1] = s2;
      synthesisState[s + 2] = s3;
      synthesisState[s + 3] = s4;
      envelope[band] = level < 1e-12 ? 0 : level;
      total[band] = sum;
    }
    this.sumAt = (sumAt + length) % sumSize;

    const dry = Math.min(1, Math.max(0, values.speech)) * DRY_GAIN;
    const aim = decibelGain(Math.min(6, Math.max(-24, values.level)));
    this.level += (aim - this.level) * glide;
    for (let i = 0; i < length; i++) {
      const voice = modulator[i] * gates[i] * dry;
      sumLeft[i] = sumLeft[i] * VOCODER_GAIN + voice;
      sumRight[i] = sumRight[i] * VOCODER_GAIN + voice;
    }
    if (this.lowCut > 0) {
      this.lowCutFilter.tune(lowCutHz(this.lowCut));
      this.lowCutFilter.run(sumLeft, sumRight, length);
    }
    for (let i = 0; i < length; i++) {
      let gain = this.level;
      if (this.cut > 0) gain *= (this.cut - i) / this.cutSamples;
      const outLeft = sumLeft[i];
      const outRight = sumRight[i];
      if (this.compress > 0) gain *= this.compressor.next(outLeft, outRight, this.compress);
      left[position + i] = Math.tanh(outLeft * gain);
      right[position + i] = Math.tanh(outRight * gain);
    }

    if (this.cut > 0) {
      this.cut -= length;
      if (this.cut <= 0) this.rest();
      return;
    }
    // The model rests once the last note and the ringing of the bands are over.
    this.quiet = active ? 0 : this.quiet + length;
    if (this.quiet > REST_SECONDS * rate) this.rest();
  }
}
