import type { ProjectChange } from './project-edits.js';
import { collides, isProtected, playsMono, rangeNotes } from './range-edits.js';
import type { RangeNoteFields, TrackRange } from './range-edits.js';
import type { Project } from './project.js';

export const AI_EDIT_VERSION = 1;
export const MAX_EDIT_BARS = 16;
export const MAX_PROMPT_LENGTH = 500;
const MAX_NOTES = 1024;

const PARTS = ['drums', 'mono', 'poly'] as const;
export type EditPart = (typeof PARTS)[number];

/** Start, duration, pitch and velocity. Times are ticks from the start of the range. */
export type NoteRow = readonly [number, number, number, number];

/**
 * What a provider gets to know. It has no project ID, titles, names or other tracks, and a
 * provider cannot refer to anything outside the bars that the user chose.
 */
export interface EditRequest {
  readonly version: typeof AI_EDIT_VERSION;
  readonly revisionId: number;
  readonly prompt: string;
  /** Counts from 0 when the user asks for another version of the same prompt */
  readonly variation: number;
  readonly part: EditPart;
  readonly bpm: number;
  readonly ppq: number;
  readonly bars: number;
  readonly key: { readonly root: number; readonly mode: 'major' | 'minor' };
  readonly chords: readonly {
    readonly startTick: number;
    readonly durationTicks: number;
    readonly root: number;
    readonly quality: string;
  }[];
  /** Notes that stay as they are */
  readonly kept: readonly NoteRow[];
  /** Generated notes that the proposal replaces */
  readonly replaced: readonly NoteRow[];
}

export interface EditProposal {
  readonly version: typeof AI_EDIT_VERSION;
  readonly revisionId: number;
  readonly summary: string;
  readonly notes: readonly RangeNoteFields[];
}

function fail(what: string): never {
  throw new Error(`Invalid ${what}`);
}

function record(value: unknown, what: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(what);
  return value as Record<string, unknown>;
}

function int(value: unknown, min: number, max: number, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    fail(what);
  return value;
}

function text(value: unknown, max: number, what: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(what);
  return value.trim();
}

function list(value: unknown, max: number, what: string): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail(what);
  return value;
}

export function trackPart(project: Project, trackId: string): EditPart {
  const track = project.tracks.find(({ id }) => id === trackId);
  if (!track) throw new Error('Unknown track');
  return track.channel === 9 ? 'drums' : playsMono(project, track) ? 'mono' : 'poly';
}

export function createEditRequest(
  project: Project,
  range: TrackRange,
  prompt: string,
  variation = 0,
): EditRequest {
  if (project.tracks.find(({ id }) => id === range.trackId)?.locked)
    throw new Error('The track is locked');
  const notes = rangeNotes(project, range);
  const row = (note: RangeNoteFields): NoteRow => [
    note.startTick,
    note.durationTicks,
    note.pitch,
    note.velocity,
  ];
  const end = range.startTick + range.durationTicks;
  return parseEditRequest({
    version: AI_EDIT_VERSION,
    revisionId: project.revisionId,
    prompt,
    variation,
    part: trackPart(project, range.trackId),
    bpm: project.tempoMap[0].bpm,
    ppq: project.ppq,
    bars: range.durationTicks / (project.ppq * 4),
    key: project.key,
    chords: project.harmony
      .filter((chord) => chord.startTick < end)
      .filter((chord) => chord.startTick + chord.durationTicks > range.startTick)
      .map(({ startTick, durationTicks, root, quality }) => {
        const start = Math.max(0, startTick - range.startTick);
        return {
          startTick: start,
          durationTicks: Math.min(end, startTick + durationTicks) - range.startTick - start,
          root,
          quality,
        };
      }),
    kept: notes.filter(isProtected).map(row),
    replaced: notes.filter((note) => !isProtected(note)).map(row),
  });
}

/** Check a request from a browser and return only its known fields. */
export function parseEditRequest(value: unknown): EditRequest {
  const input = record(value, 'edit request');
  if (input.version !== AI_EDIT_VERSION) fail('edit request version');
  const part = PARTS.find((item) => item === input.part) ?? fail('track part');
  const ppq = input.ppq === 480 || input.ppq === 960 ? input.ppq : fail('PPQ');
  const bars = int(input.bars, 1, MAX_EDIT_BARS, 'number of bars');
  const length = bars * ppq * 4;
  const key = record(input.key, 'key');
  const mode = key.mode === 'major' || key.mode === 'minor' ? key.mode : fail('key mode');
  const rows = (value: unknown) =>
    list(value, MAX_NOTES, 'notes').map((item): NoteRow => {
      const [start, duration, pitch, velocity] = list(item, 4, 'note');
      const startTick = int(start, 0, length - 1, 'note start');
      return [
        startTick,
        int(duration, 1, 0x0fffffff, 'note duration'),
        int(pitch, 0, 127, 'note pitch'),
        int(velocity, 1, 127, 'note velocity'),
      ];
    });
  if (typeof input.bpm !== 'number' || !(input.bpm >= 20 && input.bpm <= 300)) fail('tempo');
  return {
    version: AI_EDIT_VERSION,
    revisionId: int(input.revisionId, 0, Number.MAX_SAFE_INTEGER, 'revision'),
    prompt: text(input.prompt, MAX_PROMPT_LENGTH, 'prompt'),
    variation: int(input.variation, 0, 1000, 'variation'),
    part,
    bpm: input.bpm,
    ppq,
    bars,
    key: { root: int(key.root, 0, 11, 'key root'), mode },
    chords: list(input.chords, 256, 'chords').map((value) => {
      const chord = record(value, 'chord');
      const startTick = int(chord.startTick, 0, length - 1, 'chord start');
      return {
        startTick,
        durationTicks: int(chord.durationTicks, 1, length - startTick, 'chord duration'),
        root: int(chord.root, 0, 11, 'chord root'),
        quality: text(chord.quality, 100, 'chord quality'),
      };
    }),
    kept: rows(input.kept),
    replaced: rows(input.replaced),
  };
}

/** Check the answer of a provider. A bad note refuses the whole proposal. */
export function parseEditProposal(value: unknown, request: EditRequest): EditProposal {
  const input = record(value, 'proposal');
  if (input.version !== AI_EDIT_VERSION) fail('proposal version');
  if (input.revisionId !== request.revisionId) fail('proposal revision');
  const length = request.bars * request.ppq * 4;
  const flag = (value: unknown) =>
    value === undefined || typeof value === 'boolean' ? value : fail('note option');
  return {
    version: AI_EDIT_VERSION,
    revisionId: request.revisionId,
    summary: text(input.summary, 300, 'proposal summary'),
    notes: list(input.notes, MAX_NOTES, 'proposal notes').map((value) => {
      const note = record(value, 'proposal note');
      const startTick = int(note.startTick, 0, length - 1, 'note start');
      const slide = flag(note.slide);
      const accent = flag(note.accent);
      return {
        startTick,
        durationTicks: int(note.durationTicks, 1, length - startTick, 'note duration'),
        pitch: int(note.pitch, 0, 127, 'note pitch'),
        velocity: int(note.velocity, 1, 127, 'note velocity'),
        ...(slide === undefined ? {} : { slide }),
        ...(accent === undefined ? {} : { accent }),
      };
    }),
  };
}

export interface PlannedEdit {
  readonly change: ProjectChange & { type: 'replace-range' };
  readonly expectedRevision: number;
  readonly summary: string;
  readonly added: number;
  readonly removed: number;
  readonly kept: number;
  /** Proposed notes left out because they would cover a protected or another proposed note */
  readonly skipped: number;
}

/** Turn a checked proposal into one project edit that leaves protected notes alone. */
export function planEdit(project: Project, range: TrackRange, proposal: EditProposal): PlannedEdit {
  if (project.revisionId !== proposal.revisionId) throw new Error('Project revision conflict');
  const track = project.tracks.find(({ id }) => id === range.trackId);
  if (!track) throw new Error('Unknown track');
  const mono = playsMono(project, track);
  const current = rangeNotes(project, range);
  const kept = current.filter(isProtected);
  const notes: RangeNoteFields[] = [];
  for (const note of [...proposal.notes].sort((a, b) => a.startTick - b.startTick)) {
    if (![...kept, ...notes].some((other) => collides(mono, note, other))) notes.push(note);
  }
  return {
    change: {
      type: 'replace-range',
      trackId: range.trackId,
      startTick: range.startTick,
      durationTicks: range.durationTicks,
      notes,
    },
    expectedRevision: proposal.revisionId,
    summary: proposal.summary,
    added: notes.length,
    removed: current.length - kept.length,
    kept: kept.length,
    skipped: proposal.notes.length - notes.length,
  };
}
