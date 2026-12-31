/**
 * Signal model of Sampo, a sampler that plays the slices of a loop. It is plain arithmetic on
 * numbers, so the audio worklet and the offline tests run the same code.
 *
 * A note plays the slice of its key from the start. Where the note is longer than the slice, a
 * tail goes on: the last part of the slice runs back and forth and fades, so that a loop that
 * plays slower than it was made, or higher, has no holes. The turns are at local peaks, where the
 * wave stands still. The filter is the state variable filter of Vadim Zavalishin, "The Art of VA
 * Filter Design" (rev. 2.1.2, 2020), in its trapezoidal form.
 */
import { FIRST_LOOP, sliceOfPitch } from '../../../shared/sampler.js';
import type { SamplerSlice } from '../../../shared/sampler.js';
import {
  attackSeconds,
  cutoffHz,
  decaySeconds,
  decibelGain,
  ENV_OCTAVES,
  SAMPO_INITIAL,
  tailSeconds,
} from './params.js';

export interface SampoNote {
  /** Seconds on the clock of the caller */
  start: number;
  end: number;
  pitch: number;
  /** From 0 to 1 */
  velocity: number;
  /** The loop whose slice it plays. The first one of the track without it. */
  loop?: string;
}
export type SampoValues = Readonly<Record<string, number>>;

export interface SampoSound {
  readonly channels: readonly Float32Array[];
  readonly sampleRate: number;
}

/** Slices that sound at once before the oldest one gives way */
export const MAX_VOICES = 24;
const MAX_QUEUE = 4096;
/** Samples between updates of pitch and cutoff */
const CHUNK = 16;
/** A loop at full scale leaves room for the other tracks. */
const OUTPUT_LEVEL = 0.7;
/** The end of a slice without a tail fades, because the wave may stop anywhere. */
const END_FADE_SECONDS = 0.001;
/** Fade of a voice that gives way or is cut */
const CUT_SECONDS = 0.003;
/** Where the turns of a tail are looked for, and the longest part that it repeats */
const TURN_SECONDS = 0.009;
const TAIL_PART_SECONDS = 0.45;
const SILENCE = 0.0001;
/** Time constants in the time that the panel shows: 95% of the way */
const CONSTANTS = 3;

interface Loop {
  sound: SampoSound;
  slices: readonly SamplerSlice[];
}

interface Voice {
  loop: string;
  sound: SampoSound;
  slice: SamplerSlice;
  order: number;
  end: number;
  velocity: number;
  /** Frames of the slice from its start, in the direction that it plays */
  position: number;
  /** 1 on the way through the slice, then the direction in the tail */
  heading: 1 | -1;
  tail?: { from: number; to: number };
  tailLevel: number;
  tailing: boolean;
  level: number;
  attacking: boolean;
  released: boolean;
  cut: boolean;
  filterEnv: number;
  /** Two states of the filter for each side */
  state: Float64Array;
}

export class Sampo {
  private values: SampoValues;
  private queue: SampoNote[] = [];
  private voices: Voice[] = [];
  private readonly loops = new Map<string, Loop>();
  private count = 0;
  private cutoff: number;

  constructor(
    private readonly rate: number,
    values: SampoValues = {},
  ) {
    this.values = { ...SAMPO_INITIAL, ...values };
    this.cutoff = this.values.cutoff;
  }

  set(values: SampoValues) {
    this.values = { ...this.values, ...values };
  }

  /**
   * A loop with another recording, or none. What sounds of it is cut, because it reads the old one.
   * The other loops play on.
   */
  load(sound: SampoSound | undefined, slices: readonly SamplerSlice[], loop = FIRST_LOOP) {
    this.voices = this.voices.filter((voice) => voice.loop !== loop);
    if (sound) this.loops.set(loop, { sound, slices });
    else this.loops.delete(loop);
  }

  /** Other slices of the same recording. Sounding slices take their new pitch, level and pan. */
  cut(slices: readonly SamplerSlice[], loop = FIRST_LOOP) {
    const loaded = this.loops.get(loop);
    if (!loaded) return;
    for (const voice of this.voices) {
      if (voice.loop !== loop) continue;
      const index = loaded.slices.indexOf(voice.slice);
      const next = slices[index];
      if (next?.start === voice.slice.start && next.frames === voice.slice.frames)
        voice.slice = next;
    }
    loaded.slices = slices;
  }

  add(notes: readonly SampoNote[]) {
    for (const note of notes) {
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0 && this.queue[index - 1].start > note.start) index--;
      this.queue.splice(index, 0, note);
    }
  }

  clear() {
    this.queue = [];
  }

  silence() {
    this.queue = [];
    for (const voice of this.voices) voice.cut = true;
  }

  get finished() {
    return !this.queue.length && !this.voices.length;
  }

  /** Render a block that starts at a time of the clock. */
  render(left: Float32Array, right: Float32Array, time: number) {
    left.fill(0);
    right.fill(0);
    const { rate } = this;
    for (let from = 0; from < left.length;) {
      const now = time + from / rate;
      while (this.queue.length && this.queue[0].start < now + 0.5 / rate)
        this.start(this.queue.shift()!);
      // The chunk ends where the next note starts, so a slice starts on its own sample.
      const next = this.queue[0]?.start ?? Infinity;
      const until = Math.max(1, Math.round((next - now) * rate));
      const to = Math.min(left.length, from + CHUNK, from + until);
      this.smooth(to - from);
      for (const voice of this.voices) this.play(voice, left, right, from, to, now);
      this.voices = this.voices.filter(({ level }) => level > 0);
      from = to;
    }
  }

  private smooth(frames: number) {
    const share = 1 - Math.exp(-frames / (0.005 * this.rate));
    this.cutoff += (this.values.cutoff - this.cutoff) * share;
  }

  private start({ end, pitch, velocity, loop = FIRST_LOOP }: SampoNote) {
    const { sound, slices = [] } = this.loops.get(loop) ?? {};
    const slice = sliceOfPitch(slices, pitch);
    if (!slice || !sound) return;
    const sounding = this.voices.filter(({ cut }) => !cut);
    if (sounding.length >= MAX_VOICES)
      sounding.reduce((a, b) => (a.order < b.order ? a : b)).cut = true;
    const attacks = attackSeconds(this.values.attack) > 0;
    this.voices.push({
      loop,
      sound,
      slice,
      order: this.count++,
      end,
      velocity,
      position: 0,
      heading: 1,
      tail: this.tailOf(sound, slice),
      tailLevel: 1,
      tailing: false,
      // A voice of level 0 is over, so an attack starts just above it.
      level: attacks ? SILENCE / 10 : 1,
      attacking: attacks,
      released: false,
      cut: false,
      filterEnv: 1,
      state: new Float64Array(4),
    });
  }

  /** The part at the end of a slice that its tail repeats, between two peaks of the wave */
  private tailOf({ channels, sampleRate }: SampoSound, slice: SamplerSlice): Voice['tail'] {
    const window = Math.round(TURN_SECONDS * sampleRate);
    if (this.values.tail <= 0 || slice.frames < window * 3) return undefined;
    const peak = (last: number) => {
      let best = last;
      let level = -1;
      for (let frame = last; frame > last - window; frame--) {
        const here = Math.abs(this.frame(channels[0], slice, frame));
        if (here > level) {
          level = here;
          best = frame;
        }
      }
      return best;
    };
    const to = peak(slice.frames - 2);
    const length = Math.min(to / 2, TAIL_PART_SECONDS * sampleRate);
    const from = peak(Math.max(window, Math.round(to - length)));
    return to - from > 8 ? { from, to } : undefined;
  }

  /** A sample of a slice, counted from the end that plays first. Silent outside the slice. */
  private frame(channel: Float32Array, { start, frames }: SamplerSlice, index: number) {
    if (index < 0 || index >= frames) return 0;
    return channel[start + (this.values.direction >= 0.5 ? frames - 1 - index : index)] ?? 0;
  }

  /** The wave between two samples, on a cubic through the four around it */
  private read(channel: Float32Array, slice: SamplerSlice, position: number) {
    const index = Math.floor(position);
    const x = position - index;
    // The first sample stands for the one before it, so a slice begins without a bend.
    const b = this.frame(channel, slice, index);
    if (!x) return b;
    const a = this.frame(channel, slice, Math.max(0, index - 1));
    const c = this.frame(channel, slice, index + 1);
    const d = this.frame(channel, slice, index + 2);
    const slope = (c - a) / 2;
    const bend = a - 2.5 * b + 2 * c - d / 2;
    const twist = (d - a) / 2 + 1.5 * (b - c);
    return ((twist * x + bend) * x + slope) * x + b;
  }

  /** Whether the note ends before its slice does, or within a few milliseconds after */
  private endsFirst({ slice, position, end, released }: Voice, now: number, step: number) {
    if (this.values.mode >= 0.5) return false;
    return released || end - now <= (slice.frames - position) / step / this.rate + 0.004;
  }

  private play(
    voice: Voice,
    left: Float32Array,
    right: Float32Array,
    from: number,
    to: number,
    now: number,
  ) {
    const { rate, values } = this;
    const { slice, state } = voice;
    const { channels, sampleRate } = voice.sound;
    const semitones = Math.round(values.transpose) + values.fine / 100 + (slice.pitch ?? 0);
    const step = (sampleRate / rate) * 2 ** (semitones / 12);
    const mono = channels.length < 2;
    const pan = slice.pan ?? 0;
    // A turn of the pan lowers the far side and leaves the near one, as a balance does.
    const gain =
      OUTPUT_LEVEL *
      decibelGain(values.level) *
      (slice.level ?? 1) *
      (1 - values.velocity + values.velocity * voice.velocity);
    const gainLeft = gain * Math.min(1, 1 - pan);
    const gainRight = gain * Math.min(1, 1 + pan);
    const slope = (seconds: number) => Math.exp(-CONSTANTS / Math.max(1, seconds * rate));
    const attack = 1 / Math.max(1, attackSeconds(values.attack) * rate);
    const decay = slope(decaySeconds(values.decay));
    const release = slope(decaySeconds(values.release));
    const tailFade = slope(tailSeconds(values.tail));
    const filterFade = slope(decaySeconds(values.fDecay));
    const cutStep = 1 / (CUT_SECONDS * rate);
    const endFade = END_FADE_SECONDS * sampleRate;
    const type = Math.round(values.filterType);
    const octaves = values.envDepth * ENV_OCTAVES * voice.filterEnv;
    const hz = Math.min(rate * 0.45, Math.max(16, cutoffHz(this.cutoff) * 2 ** octaves));
    const g = Math.tan((Math.PI * hz) / rate);
    const k = 2 * (1 - 0.96 * values.resonance);
    const a1 = 1 / (1 + g * (g + k));
    const filter = (input: number, side: 0 | 2) => {
      const v3 = input - state[side + 1];
      const v1 = a1 * (state[side] + g * v3);
      const v2 = state[side + 1] + g * v1;
      state[side] = 2 * v1 - state[side];
      state[side + 1] = 2 * v2 - state[side + 1];
      // The band passes with a peak of 1 at every resonance.
      return type === 1 ? v2 : type === 2 ? k * v1 : input - k * v1 - v2;
    };

    for (let index = from; index < to; index++) {
      if (!voice.released && values.mode < 0.5 && now + (index - from) / rate >= voice.end - 1e-9)
        voice.released = true;
      if (voice.cut) voice.level = Math.max(0, voice.level - cutStep);
      else if (voice.released) voice.level *= release;
      else if (voice.attacking) {
        voice.level = Math.min(1, voice.level + attack);
        if (voice.level >= 1) voice.attacking = false;
      } else voice.level = values.sustain + (voice.level - values.sustain) * decay;
      voice.filterEnv *= filterFade;
      if (voice.tailing) voice.tailLevel *= tailFade;
      if (voice.level * voice.tailLevel < SILENCE && !voice.attacking) {
        voice.level = 0;
        return;
      }

      const { position, tail } = voice;
      let level = voice.level * voice.tailLevel;
      if (!tail) level *= Math.min(1, Math.max(0, slice.frames - 1 - position) / endFade);
      let l = this.read(channels[0], slice, position) * level;
      let r = mono ? l : this.read(channels[1], slice, position) * level;
      if (type > 0) {
        l = filter(l, 0);
        r = mono ? l : filter(r, 2);
      }
      left[index] += l * gainLeft;
      right[index] += r * gainRight;

      voice.position += step * voice.heading;
      if (tail) {
        if (voice.position > tail.to && !voice.tailing && this.endsFirst(voice, now, step)) {
          // The note is over with its slice, as at the tempo of the loop, so it needs no tail.
          voice.tail = undefined;
        } else if (voice.position > tail.to && voice.heading > 0) {
          voice.tailing = true;
          voice.heading = -1;
          voice.position = Math.max(tail.from, 2 * tail.to - voice.position);
        } else if (voice.tailing && voice.position < tail.from) {
          voice.heading = 1;
          voice.position = Math.min(tail.to, 2 * tail.from - voice.position);
        }
      } else if (voice.position >= slice.frames - 1) {
        voice.level = 0;
        return;
      }
    }
  }
}
