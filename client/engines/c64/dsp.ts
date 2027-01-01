/**
 * The player of Ahjo Kantele. It stands where the music routine of a C-64 program stands:
 * it takes notes and the positions of the panel and writes the registers of the chip, most of
 * them on a frame clock of 50 Hz or a multiple of it. Wave tables, pulse-width sweeps, vibrato,
 * filter sweeps and fast chord arpeggios are all made of such writes, which is why they sound in
 * steps. The sound itself comes from the chip model in `chip.ts`.
 */
import {
  ATTACK_DECAY,
  CONTROL,
  CUTOFF_HI,
  CUTOFF_LO,
  FREQ_HI,
  FREQ_LO,
  frequencyRegister,
  GATE,
  MODE_VOL,
  MOS6581,
  MOS8580,
  PAL_CLOCK,
  PAL_FRAME,
  PW_HI,
  PW_LO,
  RES_FILT,
  RING,
  SidChip,
  SUSTAIN_RELEASE,
  SYNC,
  TEST,
} from './chip.js';
import {
  C64_INITIAL,
  decibelGain,
  FILTER_BITS,
  filterAttackSeconds,
  filterDecaySeconds,
  glideSeconds,
  KEY_TRACK_STEPS,
  LFO_BEATS,
  LFO_CUTOFF_STEPS,
  lfoHz,
  lfoPitchSemitones,
  MAX_CUTOFF,
  MODE_ARP_UP,
  MODE_LEGATO,
  MODE_POLY,
  pitchSeconds,
  PWM_WIDTH,
  vibratoCents,
  vibratoDelaySeconds,
  vibratoHz,
  WAVE_BITS,
} from './params.js';
import { tableStep, WAVE_TABLES } from './tables.js';

export interface C64Note {
  /** Seconds on the clock of the caller */
  start: number;
  end: number;
  pitch: number;
  /** From 0 to 1 */
  velocity: number;
  /** The pitch that the note glides from */
  slideFrom?: number;
}

export type C64Values = Readonly<Record<string, number>>;

/** The chip has three voices, so three notes sound at once in Poly. */
export const MAX_VOICES = 3;
const MAX_QUEUE = 4096;
/**
 * How long before a note its voice is cut for a hard restart: two frames, as music routines do.
 * The envelope reaches zero and its rate counter a known place, so the attack starts on time.
 */
export const HARD_RESTART_SECONDS = (2 * PAL_FRAME) / PAL_CLOCK;
const CUT_SECONDS = 0.003;
/** Silence of the chip for this long ends the tail: the filter and the resampler have run out. */
const QUIET_SECONDS = 0.25;
const GAIN_SECONDS = 0.003;
const CLIP_KNEE = 0.7;
/** A note of the first program at full velocity peaks near -12 dBFS with this. */
const OUTPUT_LEVEL = 0.82;
const SPEEDS = [1, 2, 4, 8];

/** The names of the controls of each oscillator */
const OSCILLATORS = [1, 2, 3].map((n) => ({
  wave: `o${n}Wave`,
  tune: `o${n}Tune`,
  fine: `o${n}Fine`,
  pw: `o${n}Pw`,
  sync: `o${n}Sync`,
  ring: `o${n}Ring`,
  filter: `o${n}Filter`,
  attack: `o${n}Attack`,
  decay: `o${n}Decay`,
  sustain: `o${n}Sustain`,
  release: `o${n}Release`,
  delay: `o${n}Delay`,
}));

const nibble = (value: number) => Math.min(15, Math.max(0, Math.round(value)));
/** A triangle from -1 to 1 that starts at zero and rises */
const triangle = (phase: number) => {
  const p = phase - Math.floor(phase);
  return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
};

interface HeldNote {
  pitch: number;
  start: number;
  end: number;
}

interface Pending {
  note: C64Note;
  part: Part;
  /** The first note of its chord, which starts the envelopes again */
  first: boolean;
}

/**
 * What plays one line of notes. In the stacked modes one part drives all three voices of the
 * chip, one for each oscillator of the panel; in Poly three parts drive a voice each.
 */
class Part {
  gate = false;
  /** Silenced for a hard restart until its note starts */
  cutting = false;
  /** Chosen for a note that has not started */
  reserved = false;
  key = 60;
  start = -1;
  end = 0;
  /** Where the glide is, and where it goes, in semitones */
  pitch = 60;
  target = 60;
  /** Semitones a second */
  glideRate = 0;
  /** Frames and seconds since the note started */
  frame = 0;
  seconds = 0;
  /** The sample of the next frame */
  nextTick = 0;
  vibratoPhase = 0;
  filterEnv = 0;
  filterRising = false;
  /** The notes of the chord that an arpeggio runs through */
  readonly held: HeldNote[] = [];
  /** When the newest chord of an arpeggio starts, in seconds */
  onset = -1;
  born = 0;

  constructor(readonly index: number) {}

  reset() {
    this.gate = this.cutting = this.reserved = false;
    this.held.length = 0;
    this.onset = -1;
    this.start = -1;
  }
}

export class C64 {
  private values: Record<string, number>;
  private readonly chip: SidChip;
  private queue: C64Note[] = [];
  private pending: Pending[] = [];
  private readonly parts = [new Part(0), new Part(1), new Part(2)];
  /** The part whose note the filter follows: the newest one */
  private owner = this.parts[0];
  private born = 0;
  /** Samples rendered */
  private clock = 0;
  private asleep = true;
  /** Whether the chip had run out on the last frame. The tail then fades and ends. */
  private silent = false;
  private quiet = 0;
  private readonly quietSamples: number;
  /** Samples left of the fade that `silence` started */
  private cut = 0;
  private readonly cutSamples: number;

  private lfoPhase = 0;
  private lfoHold = 0;
  private pwmPhase = 0;
  private seed = 0x1d872b41;
  private gain = 0;
  private velocity = 1;
  private readonly gainSlew: number;
  private readonly bpm: number;

  constructor(
    private readonly rate: number,
    bpm = 120,
    values: C64Values = {},
  ) {
    this.bpm = bpm > 0 && Number.isFinite(bpm) ? bpm : 120;
    this.values = { ...C64_INITIAL };
    this.chip = new SidChip(rate, MOS6581);
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.quietSamples = Math.round(QUIET_SECONDS * rate);
    this.gainSlew = 1 - Math.exp(-1 / (GAIN_SECONDS * rate));
    this.set(values);
  }

  /** Turn the controls. The chip hears them on the next frame, as it would from a program. */
  set(values: C64Values) {
    const before = this.layout();
    for (const [id, value] of Object.entries(values)) {
      if (id in C64_INITIAL && Number.isFinite(value)) this.values[id] = value;
    }
    this.chip.setModel(Math.round(this.values.model) === 1 ? MOS8580 : MOS6581);
    // Nothing sounds, so the level can jump to where it was turned.
    if (this.asleep) this.gain = this.gainTarget();
    if (this.layout() === before) return;
    // Another way of sharing the three voices: let what sounds fade and start from clean parts.
    for (const part of this.parts) {
      const sounding = part.gate || part.cutting;
      part.reset();
      if (sounding && !this.asleep) this.mute(part.index);
    }
    if (!this.asleep) for (let voice = 0; voice < 3; voice++) this.mute(voice);
    this.pending = [];
  }

  turn(id: string, value: number) {
    this.set({ [id]: value });
  }

  /** Add notes. A note that already sounds only takes its new end. */
  add(notes: readonly C64Note[]) {
    next: for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      const same = (pitch: number, start: number) =>
        pitch === note.pitch && Math.abs(start - note.start) < 1e-4;
      for (const part of this.parts) {
        if (part.gate && same(part.key, part.start)) {
          part.end = note.end;
          continue next;
        }
        for (const held of part.held) {
          if (same(held.pitch, held.start)) {
            held.end = note.end;
            continue next;
          }
        }
      }
      for (const waiting of this.pending) {
        if (same(waiting.note.pitch, waiting.note.start)) {
          waiting.note = { ...waiting.note, end: note.end };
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
    this.pending = [];
    for (const part of this.parts) part.cutting = part.reserved = false;
  }

  /** Forget every note and fade everything that sounds in a few milliseconds. */
  silence() {
    this.clear();
    if (!this.asleep && !this.cut) this.cut = this.cutSamples;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.asleep && !this.queue.length && !this.pending.length;
  }

  /** Parts that hold a note */
  get sounding() {
    return this.parts.filter(({ gate }) => gate).length;
  }

  /** Seconds between a note and its sound: the resampling filter of the chip */
  get latency() {
    return this.chip.latency;
  }

  /** How the parts share the voices: 0 stacked, 1 as an arpeggio of a chord, 2 one voice each */
  private layout() {
    const mode = Math.round(this.values.mode);
    return mode === MODE_POLY ? 2 : mode >= MODE_ARP_UP ? 1 : 0;
  }

  private tickSamples() {
    const speed = SPEEDS[Math.round(this.values.speed)] ?? 1;
    return (this.rate * PAL_FRAME) / PAL_CLOCK / speed;
  }

  private gainTarget() {
    const amount = Math.min(1, Math.max(0, this.values.velocity));
    return (
      OUTPUT_LEVEL *
      decibelGain(this.values.level) *
      (1 - amount + amount * this.velocity * this.velocity)
    );
  }

  private random() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 0x100000000;
  }

  private lfo() {
    const wave = Math.round(this.values.lfoWave);
    const phase = this.lfoPhase;
    if (wave === 0) return triangle(phase);
    if (wave === 1) return 1 - 2 * phase;
    if (wave === 2) return phase < 0.5 ? 1 : -1;
    return this.lfoHold;
  }

  /** Close the gate of a voice and take its waveform away. */
  private mute(voice: number) {
    this.chip.write(voice * 7 + CONTROL, 0);
  }

  /** Silence the voices of a part ahead of its next note, so that the note starts cleanly. */
  private hardCut(part: Part) {
    const stacked = this.layout() < 2;
    for (let i = 0; i < (stacked ? 3 : 1); i++) {
      const base = (stacked ? i : part.index) * 7;
      this.chip.write(base + ATTACK_DECAY, 0);
      this.chip.write(base + SUSTAIN_RELEASE, 0);
      // The test bit holds the oscillator at its start, so every note begins at the same phase.
      this.chip.write(base + CONTROL, TEST);
    }
    part.gate = false;
    part.cutting = true;
    part.held.length = 0;
  }

  /**
   * Close the gates of a part whose note is struck again, so that its envelopes start anew. A
   * voice at the top of its envelope keeps its gate: there is nothing to rise to, and the chip
   * would wrap such an attack around to silence.
   */
  private regate(part: Part) {
    const { chip } = this;
    const stacked = this.layout() < 2;
    for (let i = 0; i < (stacked ? 3 : 1); i++) {
      const voice = stacked ? i : part.index;
      if (chip.gated(voice) && chip.envelopeOf(voice) !== 0xff) {
        chip.write(voice * 7 + CONTROL, 0);
      }
    }
  }

  /** The part of a new note in Poly: a free one, or else the one that has played longest */
  private choose() {
    const order = [...this.parts].sort((a, b) => a.born - b.born);
    return (
      order.find((part) => !part.gate && !part.reserved) ??
      order.find((part) => !part.reserved) ??
      order[0]
    );
  }

  /** Give a note its part, and cut the part ahead of the note where a hard restart is on. */
  private prepare(note: C64Note, later: boolean) {
    const mode = Math.round(this.values.mode);
    const part = mode === MODE_POLY ? this.choose() : this.parts[0];
    const arpeggio = mode >= MODE_ARP_UP;
    const slides = mode === MODE_LEGATO && note.slideFrom !== undefined && part.gate;
    const first = !arpeggio || Math.abs(part.onset - note.start) >= 1e-4;
    if (Math.round(this.values.hardRestart) && later && !slides && first) this.hardCut(part);
    if (arpeggio) part.onset = note.start;
    part.reserved = true;
    let index = this.pending.length;
    while (index > 0 && this.pending[index - 1].note.start > note.start) index--;
    this.pending.splice(index, 0, { note, part, first });
  }

  private strike({ note, part: chosen, first }: Pending) {
    const { values } = this;
    const mode = Math.round(values.mode);
    const part = mode === MODE_POLY ? chosen : this.parts[0];
    chosen.reserved = false;
    const arpeggio = mode >= MODE_ARP_UP;
    this.silent = false;
    this.quiet = 0;
    if (this.asleep) {
      this.asleep = false;
      for (const other of this.parts) other.nextTick = this.clock + this.tickSamples();
    }
    this.velocity = Math.min(1, Math.max(0, note.velocity));
    if (arpeggio) {
      const held = part.held.find(({ pitch }) => pitch === note.pitch);
      if (held) Object.assign(held, { start: note.start, end: note.end });
      else part.held.push({ pitch: note.pitch, start: note.start, end: note.end });
      // The other notes of a chord join the arpeggio that its first note started.
      if (!first && part.gate) {
        this.apply(part);
        return;
      }
    } else {
      const glide = glideSeconds(values.glide);
      const from = note.slideFrom;
      part.target = note.pitch;
      if (from !== undefined && glide > 0) {
        part.glideRate = Math.abs(note.pitch - from) / glide;
        if (!(mode === MODE_LEGATO && part.gate)) part.pitch = from;
      } else {
        part.pitch = note.pitch;
      }
      part.key = note.pitch;
      part.start = note.start;
      part.end = note.end;
      if (mode === MODE_LEGATO && from !== undefined && part.gate && !part.cutting) {
        // A legato note only moves the pitch: envelopes, tables and sweeps run on.
        this.apply(part);
        return;
      }
    }
    if (part.gate) this.regate(part);
    part.gate = true;
    part.cutting = false;
    part.frame = 0;
    part.seconds = 0;
    part.vibratoPhase = 0;
    part.filterRising = filterAttackSeconds(values.fAttack) > 0;
    part.filterEnv = part.filterRising ? 0 : 1;
    part.born = ++this.born;
    // A tempo-synced LFO starts again with a phrase, which keeps it on the grid.
    if (Math.round(values.lfoSync) > 0 && this.sounding === 1) this.lfoPhase = 0;
    this.owner = part;
    this.apply(part);
    part.nextTick = this.clock + this.tickSamples();
  }

  /** One frame of what the parts share: the LFO, the pulse-width sweep and the end of the tail */
  private frame() {
    const { values } = this;
    const seconds = this.tickSamples() / this.rate;
    const sync = Math.round(values.lfoSync);
    this.lfoPhase +=
      (sync > 0 ? this.bpm / (60 * LFO_BEATS[sync]) : lfoHz(values.lfoRate)) * seconds;
    if (this.lfoPhase >= 1) {
      this.lfoPhase -= Math.floor(this.lfoPhase);
      this.lfoHold = 2 * this.random() - 1;
    }
    this.pwmPhase += lfoHz(values.pwmRate) * seconds;
    this.pwmPhase -= Math.floor(this.pwmPhase);
    this.silent = this.chip.quiet && !this.sounding && !this.pending.length;
  }

  /** One frame of a part: move what moves between frames, then write the registers. */
  private tick(part: Part) {
    const { values } = this;
    const seconds = this.tickSamples() / this.rate;
    part.frame++;
    part.seconds += seconds;
    if (part.pitch !== part.target) {
      const step = part.glideRate * seconds;
      const distance = part.target - part.pitch;
      part.pitch =
        Math.abs(distance) <= step ? part.target : part.pitch + Math.sign(distance) * step;
    }
    if (part.seconds >= vibratoDelaySeconds(values.vibDelay)) {
      part.vibratoPhase += vibratoHz(values.vibRate) * seconds;
    }
    if (part.filterRising) {
      part.filterEnv += seconds / filterAttackSeconds(values.fAttack);
      if (!(part.filterEnv < 1)) {
        part.filterEnv = 1;
        part.filterRising = false;
      }
    } else {
      const goal = part.gate ? Math.min(1, Math.max(0, values.fSustain)) : 0;
      const keep = Math.exp((-3 * seconds) / filterDecaySeconds(values.fDecay));
      part.filterEnv = goal + (part.filterEnv - goal) * keep;
    }
    this.apply(part);
  }

  /** The note of a part on this frame: its own, or the note of its chord whose turn it is */
  private noteOf(part: Part) {
    const mode = Math.round(this.values.mode);
    if (mode < MODE_ARP_UP || !part.held.length) return part.pitch;
    const octaves = Math.min(3, Math.max(1, Math.round(this.values.arpOctaves)));
    const pitches = part.held.map(({ pitch }) => pitch).sort((a, b) => a - b);
    const count = pitches.length * octaves;
    const step = Math.floor(part.frame / Math.max(1, Math.round(this.values.arpSpeed)));
    let index = step % count;
    if (mode === MODE_ARP_UP + 1) index = count - 1 - index;
    else if (mode === MODE_ARP_UP + 2 && count > 1) {
      const phase = step % (2 * count - 2);
      index = Math.min(phase, 2 * count - 2 - phase);
    }
    part.pitch = pitches[index % pitches.length] + 12 * Math.floor(index / pitches.length);
    return part.pitch;
  }

  /** Write the registers of the voices of a part, and those of the filter if it follows the part. */
  private apply(part: Part) {
    const { values, chip } = this;
    const stacked = this.layout() < 2;
    const note = this.noteOf(part) + 12 * Math.round(values.octave);
    const table = WAVE_TABLES[Math.round(values.table)] ?? WAVE_TABLES[0];
    const step = tableStep(
      table,
      Math.floor(part.frame / Math.max(1, Math.round(values.tableSpeed))),
    );
    const lfo = this.lfo();
    const vibrato =
      part.seconds >= vibratoDelaySeconds(values.vibDelay)
        ? (triangle(part.vibratoPhase) * vibratoCents(values.vibDepth)) / 100
        : 0;
    const bend =
      values.pitchEnv * Math.exp((-4.6 * part.seconds) / pitchSeconds(values.pitchTime)) +
      lfo * lfoPitchSemitones(values.lfoPitch);
    const target = Math.round(values.pitchTarget);
    const pwm = values.pwmDepth * PWM_WIDTH;

    for (let i = 0; i < (stacked ? 3 : 1); i++) {
      const voice = stacked ? i : part.index;
      const ids = OSCILLATORS[stacked ? i : 0];
      const base = voice * 7;
      const selected = Math.round(values[ids.wave]);
      if (part.cutting) continue;
      const pitch =
        (selected ? step.fixed : undefined) ??
        note +
          Math.round(values[ids.tune]) +
          values[ids.fine] / 100 +
          (step.semi ?? 0) +
          vibrato +
          (target === 0 || target === i + 1 ? bend : 0);
      const frequency = frequencyRegister(440 * 2 ** ((pitch - 69) / 12));
      const width = Math.min(
        4095,
        Math.max(0, Math.round((values[ids.pw] + pwm * triangle(this.pwmPhase + i / 3)) * 4095)),
      );
      chip.write(base + FREQ_LO, frequency & 0xff);
      chip.write(base + FREQ_HI, frequency >> 8);
      if (!selected) {
        // An oscillator that is off gives no sound but runs on at its pitch, so that it can
        // still sync or ring modulate its neighbour.
        chip.write(base + CONTROL, 0);
        continue;
      }
      // A voice that was released at the top of its envelope waits for the first step down:
      // an attack from the top would wrap around to silence.
      const stuck = !chip.gated(voice) && chip.envelopeOf(voice) === 0xff;
      const gate = part.gate && !stuck && part.frame >= Math.round(values[ids.delay]) ? GATE : 0;
      chip.write(base + PW_LO, width & 0xff);
      chip.write(base + PW_HI, width >> 8);
      chip.write(
        base + ATTACK_DECAY,
        (nibble(values[ids.attack]) << 4) | nibble(values[ids.decay]),
      );
      chip.write(
        base + SUSTAIN_RELEASE,
        (nibble(values[ids.sustain]) << 4) | nibble(values[ids.release]),
      );
      chip.write(
        base + CONTROL,
        (step.wave ?? WAVE_BITS[selected] ?? 0) |
          (Math.round(values[ids.ring]) ? RING : 0) |
          (Math.round(values[ids.sync]) ? SYNC : 0) |
          gate,
      );
    }

    if (part !== this.owner) return;
    const mode = Math.round(values.filterMode);
    const cutoff = Math.min(
      MAX_CUTOFF,
      Math.max(
        0,
        Math.round(
          values.cutoff +
            values.fEnv * MAX_CUTOFF * part.filterEnv +
            values.keyTrack * KEY_TRACK_STEPS * (note - 60) +
            lfo * values.lfoCutoff * LFO_CUTOFF_STEPS,
        ),
      ),
    );
    let routed = 0;
    if (mode) {
      for (let voice = 0; voice < 3; voice++) {
        if (Math.round(values[OSCILLATORS[stacked ? voice : 0].filter])) routed |= 1 << voice;
      }
    }
    chip.write(CUTOFF_LO, cutoff & 7);
    chip.write(CUTOFF_HI, cutoff >> 3);
    chip.write(RES_FILT, (nibble(values.resonance) << 4) | routed);
    chip.write(MODE_VOL, (FILTER_BITS[mode] ?? 0) | 15);
  }

  /** Start and end the notes that are due, run the frames, and count the samples to the next. */
  private events(origin: number, position: number) {
    const { rate, queue, pending } = this;
    const at = (seconds: number) => Math.ceil(seconds * rate - origin);
    const lead = Math.round(this.values.hardRestart) ? HARD_RESTART_SECONDS : 0;
    let next = Infinity;

    while (queue.length && at(queue[0].start - lead) <= position) {
      const note = queue.shift()!;
      this.prepare(note, at(note.start) > position);
    }
    if (queue.length) next = at(queue[0].start - lead);
    while (pending.length && at(pending[0].note.start) <= position) this.strike(pending.shift()!);
    if (pending.length) next = Math.min(next, at(pending[0].note.start));
    if (this.asleep) return next - position;

    const parts = this.layout() === 2 ? 3 : 1;
    for (let i = 0; i < parts; i++) {
      const part = this.parts[i];
      if (part.held.length) {
        // An arpeggio holds its gate while a note of its chord is held.
        for (let held = part.held.length - 1; held >= 0; held--) {
          const end = at(part.held[held].end);
          if (end <= position) part.held.splice(held, 1);
          else if (end < next) next = end;
        }
        if (!part.held.length && part.gate) {
          part.gate = false;
          this.apply(part);
        }
      } else if (part.gate && this.layout() !== 1) {
        const end = at(part.end);
        if (end <= position) {
          part.gate = false;
          this.apply(part);
        } else if (end < next) next = end;
      }
      while (part.nextTick <= this.clock) {
        // The first part keeps the time of what all parts share. Its frames fall on the same
        // samples whatever blocks the caller asks for, so a render repeats exactly.
        if (i === 0) this.frame();
        this.tick(part);
        part.nextTick += this.tickSamples();
      }
      next = Math.min(next, position + Math.ceil(part.nextTick - this.clock));
    }
    return Math.max(1, next - position);
  }

  /** Render into both sides. The first sample is at `time` seconds. */
  render(left: Float32Array, right: Float32Array, time: number) {
    const frames = left.length;
    // An event is due at the first sample whose middle is at or after it. Half a sample of
    // tolerance keeps rounding from moving an onset.
    const origin = time * this.rate + 0.5;
    let position = 0;
    while (position < frames) {
      let length = frames - position;
      // Notes that came after a cut wait the few milliseconds until it is over.
      if (this.cut > 0) length = Math.min(length, this.cut);
      else length = Math.min(length, this.events(origin, position));
      if (this.asleep) left.fill(0, position, position + length);
      else this.block(left, position, length);
      position += length;
      this.clock += length;
    }
    right.set(left);
  }

  private block(out: Float32Array, position: number, length: number) {
    const { gainSlew, cutSamples, silent } = this;
    out.fill(0, position, position + length);
    this.chip.render(out, position, length);

    const cutting = this.cut > 0;
    const target = this.gainTarget();
    let { gain } = this;
    for (let i = position; i < position + length; i++) {
      gain += (target - gain) * gainSlew;
      let fade = 1;
      if (this.cut > 0) fade = --this.cut / cutSamples;
      else if (silent) fade = Math.max(0, 1 - ++this.quiet / this.quietSamples);
      const x = out[i] * gain * fade;
      const size = Math.abs(x);
      // Everything below the knee passes as it is; what is above bends under full scale.
      out[i] =
        size <= CLIP_KNEE
          ? x
          : Math.sign(x) *
            (CLIP_KNEE + (1 - CLIP_KNEE) * Math.tanh((size - CLIP_KNEE) / (1 - CLIP_KNEE)));
    }
    this.gain = gain;
    if (!silent) this.quiet = 0;
    if (cutting ? this.cut === 0 : silent && this.quiet >= this.quietSamples) this.sleep();
  }

  private sleep() {
    this.asleep = true;
    this.silent = false;
    this.quiet = 0;
    this.cut = 0;
    this.chip.reset();
    for (const part of this.parts) part.reset();
  }
}
