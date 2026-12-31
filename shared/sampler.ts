import type { AudioAsset, Pattern, Project, ProjectNote, ProjectTrack } from './project.js';

/**
 * The loop of a slice sampler: a recording that is cut into slices. Each slice plays from a key
 * of its own, and the notes of a pattern put the slices in time, so the loop follows the tempo
 * of the project without a change of its pitch. A track can have several loops, and each pattern
 * plays one of them. See docs/adr/0026-several-loops-in-one-sampler.md.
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
/** The loops of one track */
export const MAX_LOOPS = 32;
/** What stands for the first loop of a track, which has no ID, where loops are listed by ID */
export const FIRST_LOOP = '';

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
  /** The name that the user gave it. A loop without one is called by its recording. */
  readonly name?: string;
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

/** A loop of a track beside its first one. Patterns name it by its ID. */
export interface FurtherLoop extends SamplerLoop {
  readonly id: string;
}

type LoopTrack = Pick<ProjectTrack, 'sampler' | 'moreLoops'>;

/** The loops of a track by their ID, with the first one under FIRST_LOOP */
export function trackLoops({ sampler, moreLoops = [] }: LoopTrack): Map<string, SamplerLoop> {
  return new Map([
    ...(sampler ? [[FIRST_LOOP, sampler] as const] : []),
    ...moreLoops.map((loop) => [loop.id, loop] as const),
  ]);
}

/**
 * The ID of the loop that a pattern plays on a track. A pattern that names none of the track, such
 * as one that came from another track, plays the first one.
 */
export const patternLoop = ({ moreLoops }: LoopTrack, { loopId }: Pick<Pattern, 'loopId'>) =>
  (loopId !== undefined && moreLoops?.find(({ id }) => id === loopId)?.id) || FIRST_LOOP;

/** What a loop is called in the studio */
export const loopName = (loop: SamplerLoop, audio: readonly AudioAsset[] = []) =>
  loop.name ?? audio.find(({ id }) => id === loop.audioId)?.name ?? 'Loop';

/** The name of the loop that a pattern plays, where the track has more than one to tell apart */
export function patternLoopName(
  { audio }: Pick<Project, 'audio'>,
  track: LoopTrack,
  pattern: Pick<Pattern, 'loopId'>,
) {
  if (!track.moreLoops?.length) return undefined;
  return loopName(trackLoops(track).get(patternLoop(track, pattern))!, audio);
}

/** The loops of a track with one of them replaced, or added where no loop has the ID */
export function withLoop(track: LoopTrack, loopId: string, loop: SamplerLoop): LoopTrack {
  const { sampler, moreLoops = [] } = track;
  if (loopId === FIRST_LOOP) return { sampler: loop, moreLoops };
  const next = { ...loop, id: loopId };
  return {
    sampler,
    moreLoops: moreLoops.some(({ id }) => id === loopId)
      ? moreLoops.map((item) => (item.id === loopId ? next : item))
      : [...moreLoops, next],
  };
}

/** The loops of a track without one of them. The next one takes the place of the first. */
export function withoutLoop({ sampler, moreLoops = [] }: LoopTrack, loopId: string): LoopTrack {
  if (loopId !== FIRST_LOOP)
    return { sampler, moreLoops: moreLoops.filter(({ id }) => id !== loopId) };
  const [first, ...rest] = moreLoops;
  return { sampler: first, moreLoops: rest };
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
  /** The ID of the loop on its track, for a loop beside the first one */
  loopId: string = FIRST_LOOP,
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
    ...(loopId !== FIRST_LOOP && { loopId }),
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
