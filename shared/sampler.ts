import type { Pattern, Project, ProjectNote } from './project.js';

/**
 * The loop of a slice sampler: a recording that is cut into slices. Each slice plays from a key
 * of its own, and the notes of a pattern put the slices in time, so the loop follows the tempo
 * of the project without a change of its pitch.
 */

/** The preset ID of a track whose instrument is the slice sampler */
export const SAMPLER_ID = 'sampo';
/** The key of the first slice, C1. The next slices follow on the next keys. */
export const FIRST_SLICE_PITCH = 36;
/** The keys from C1 to the top of the MIDI range */
export const MAX_SLICES = 128 - FIRST_SLICE_PITCH;
/** Ticks of a quarter note in a loop. Both resolutions of a project divide it. */
export const LOOP_PPQ = 15_360;
/** Sixteen bars of 4/4 */
export const MAX_LOOP_BEATS = 64;
export const MAX_LOOP_SECONDS = 120;
export const SLICE_PITCH_RANGE = 24;
export const MAX_SLICE_LEVEL = 2;

export interface SamplerSlice {
  /** The first frame of the slice in the recording */
  readonly start: number;
  readonly frames: number;
  /** Where the slice plays in the loop, in ticks of LOOP_PPQ */
  readonly tick: number;
  /** Semitones on top of the transposition of the loop. 0 without it. */
  readonly pitch?: number;
  /** Gain from 0 to MAX_SLICE_LEVEL. 1 without it. */
  readonly level?: number;
  /** From -1 to 1. The middle without it. */
  readonly pan?: number;
}

/** What put the slices where they are: the file, the transients, or an even grid */
export const SLICE_SOURCES = ['file', 'transients', '1/4', '1/8', '1/16'] as const;
export type SliceSource = (typeof SLICE_SOURCES)[number];

export interface SamplerLoop {
  /** The recording of the project that the slices are cut from */
  readonly audioId: string;
  /** The part of the recording that the loop takes: its first frame and its length */
  readonly start: number;
  readonly frames: number;
  /** The musical length of the loop, in ticks of LOOP_PPQ */
  readonly lengthTicks: number;
  readonly source: SliceSource;
  /** How weak a transient still starts a slice, from 0 to 1 */
  readonly sensitivity: number;
  /** In the order of their keys, at least one and at most MAX_SLICES */
  readonly slices: readonly SamplerSlice[];
}

/** Finds the slices that ReCycle finds in its own drum loops */
export const DEFAULT_SENSITIVITY = 0.7;

export const slicePitch = (index: number) => FIRST_SLICE_PITCH + index;

/** The slice that a key plays, or undefined for a key without one */
export function sliceOfPitch<T>(slices: readonly T[], pitch: number): T | undefined {
  return slices[pitch - FIRST_SLICE_PITCH];
}

/** The tempo that the loop was made at, from its length in beats and in seconds */
export function loopBpm(loop: Pick<SamplerLoop, 'lengthTicks' | 'frames'>, sampleRate: number) {
  return ((loop.lengthTicks / LOOP_PPQ) * 60 * sampleRate) / loop.frames;
}

/**
 * The beats of a loop of unknown tempo: a power of two that puts its tempo closest to the tempo
 * of the project, counted in octaves.
 */
export function guessBeats(seconds: number, bpm: number) {
  const octaves = Math.round(Math.log2((seconds * bpm) / 60));
  return 2 ** Math.min(Math.log2(MAX_LOOP_BEATS), Math.max(0, octaves));
}

/** Slices from the frames where they start. A slice ends where the next one starts. */
export function slicesAt(
  starts: readonly number[],
  frames: number,
  lengthTicks: number,
): SamplerSlice[] {
  const sorted = [...new Set([0, ...starts.map(Math.round)])]
    .filter((start) => start >= 0 && start < frames)
    .sort((a, b) => a - b)
    .slice(0, MAX_SLICES);
  return sorted.map((start, index) => ({
    start,
    frames: (sorted[index + 1] ?? frames) - start,
    tick: Math.min(lengthTicks - 1, Math.round((start / frames) * lengthTicks)),
  }));
}

/** Slices of one length, such as eighth notes. The last one is shorter where the loop is. */
export function evenSlices(frames: number, lengthTicks: number, division: 4 | 8 | 16) {
  const step = (LOOP_PPQ * 4) / division;
  const starts: number[] = [];
  for (let tick = 0; tick < lengthTicks; tick += step) starts.push((tick / lengthTicks) * frames);
  return slicesAt(starts, frames, lengthTicks);
}

/**
 * Cut the loop anew, at frames counted from its start. A slice that starts where one started
 * before keeps the pitch, level and pan of that one.
 */
export function recutLoop(
  loop: SamplerLoop,
  source: Exclude<SliceSource, 'file'>,
  sensitivity: number,
  hits: readonly number[],
): SamplerLoop {
  const slices =
    source === 'transients'
      ? slicesAt(hits, loop.frames, loop.lengthTicks)
      : evenSlices(loop.frames, loop.lengthTicks, source === '1/4' ? 4 : source === '1/8' ? 8 : 16);
  const before = new Map(loop.slices.map((slice) => [slice.start, slice]));
  return {
    ...loop,
    source,
    sensitivity,
    slices: slices.map((slice) => {
      const start = loop.start + slice.start;
      const { pitch, level, pan } = before.get(start) ?? {};
      return {
        ...slice,
        start,
        ...(pitch !== undefined && { pitch }),
        ...(level !== undefined && { level }),
        ...(pan !== undefined && { pan }),
      };
    }),
  };
}

/** Give the loop another musical length. The slices keep their share of it. */
export function resizedLoop(loop: SamplerLoop, lengthTicks: number): SamplerLoop {
  return {
    ...loop,
    lengthTicks,
    slices: loop.slices.map((slice) => ({
      ...slice,
      tick: Math.min(lengthTicks - 1, Math.round((slice.tick / loop.lengthTicks) * lengthTicks)),
    })),
  };
}

/** A pattern that plays the loop: one note for each slice, until the next slice starts */
export function loopPattern(
  loop: SamplerLoop,
  { ppq }: Pick<Project, 'ppq'>,
  trackId: string,
  newId: (kind: 'pattern' | 'note') => string,
): Pattern {
  const ticks = (tick: number) => Math.round((tick * ppq) / LOOP_PPQ);
  const lengthTicks = Math.max(1, ticks(loop.lengthTicks));
  // Slices sound in the order of their time, which a file may give another order than their keys.
  const order = loop.slices
    .map((slice, index) => ({ index, at: Math.min(lengthTicks - 1, ticks(slice.tick)) }))
    .sort((a, b) => a.at - b.at || a.index - b.index);
  return {
    id: newId('pattern'),
    trackId,
    type: 'piano',
    lengthTicks,
    notes: order.map(({ index, at }, place): ProjectNote => {
      const next = order.slice(place + 1).find((other) => other.at > at)?.at ?? lengthTicks;
      return {
        id: newId('note'),
        pitch: slicePitch(index),
        velocity: 100,
        startTick: at,
        durationTicks: next - at,
        // The loop is the choice of the user, so a generator leaves its notes alone.
        origin: 'user',
        locked: false,
      };
    }),
  };
}

/** Whether a pattern still plays a loop as it was written, with no note moved, added or removed */
export function playsLoop(pattern: Pattern, loop: SamplerLoop, project: Pick<Project, 'ppq'>) {
  const written = loopPattern(loop, project, '', () => '');
  const row = ({ pitch, startTick, durationTicks }: ProjectNote) =>
    `${startTick}/${pitch}/${durationTicks}`;
  const rows = new Set(pattern.notes.map(row));
  return (
    pattern.lengthTicks === written.lengthTicks &&
    pattern.notes.length === written.notes.length &&
    written.notes.every((note) => rows.has(row(note)))
  );
}
