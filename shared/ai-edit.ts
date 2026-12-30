import { TRIADS } from './chords.js';
import { patternBank } from './pattern-workflow.js';
import type { ProjectChange } from './project-edits.js';
import { collides, isProtected, playsMono, rangeChords, rangeNotes } from './range-edits.js';
import type { BarRange, ChordFields, RangeNoteFields } from './range-edits.js';
import type { Project } from './project.js';
import { SAMPLER_ID } from './sampler.js';

export const AI_EDIT_VERSION = 2;
export const MAX_EDIT_BARS = 16;
export const MAX_PROMPT_LENGTH = 500;
const MAX_TRACKS = 16;
const MAX_CHORDS = 256;
/** In all tracks together. A request with so many notes still fits in the size limit of the API. */
const MAX_NOTES = 2048;

const PARTS = ['drums', 'mono', 'poly'] as const;
/** How a track can play: drum sounds, one note at a time or several */
export type EditPart = (typeof PARTS)[number];

const ROLES = ['drums', 'bass', 'chords', 'lead', 'unknown'] as const;
/** What a track does in the song, judged from all of its notes */
export type EditRole = (typeof ROLES)[number];

/** What the user lets a proposal change */
export interface EditScope extends BarRange {
  readonly trackIds: readonly string[];
  /** Whether the chords can change too */
  readonly chords: boolean;
}

/** Start, duration, pitch and velocity. Times are ticks from the start of the range. */
export type NoteRow = readonly [number, number, number, number];

export interface EditTrack {
  readonly part: EditPart;
  readonly role: EditRole;
  /** Notes that stay as they are */
  readonly kept: readonly NoteRow[];
  /** Generated notes that the proposal can replace */
  readonly replaced: readonly NoteRow[];
}

/**
 * What a provider gets to know. It has no project ID, titles, names or tracks that the user did not
 * choose, and a provider cannot refer to anything outside the chosen bars.
 */
export interface EditRequest {
  readonly version: typeof AI_EDIT_VERSION;
  readonly revisionId: number;
  readonly prompt: string;
  /** Counts from 0 when the user asks for another version of the same prompt */
  readonly variation: number;
  readonly bpm: number;
  readonly ppq: number;
  readonly bars: number;
  readonly key: { readonly root: number; readonly mode: 'major' | 'minor' };
  readonly chords: readonly ChordFields[];
  readonly canChangeChords: boolean;
  readonly tracks: readonly EditTrack[];
}

export interface EditProposal {
  readonly version: typeof AI_EDIT_VERSION;
  readonly revisionId: number;
  readonly summary: string;
  /** In the order of the request. A track that stays as it is has null. */
  readonly tracks: readonly ({ readonly notes: readonly RangeNoteFields[] } | null)[];
  /** All chords of the bars. Left out when they stay as they are. */
  readonly chords?: readonly ChordFields[];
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

function chordList(value: unknown, length: number): ChordFields[] {
  return list(value, MAX_CHORDS, 'chords').map((item) => {
    const chord = record(item, 'chord');
    const startTick = int(chord.startTick, 0, length - 1, 'chord start');
    return {
      startTick,
      durationTicks: int(chord.durationTicks, 1, length - startTick, 'chord duration'),
      root: int(chord.root, 0, 11, 'chord root'),
      quality: text(chord.quality, 100, 'chord quality'),
    };
  });
}

function trackPart(project: Project, trackId: string): EditPart {
  const track = project.tracks.find(({ id }) => id === trackId);
  if (!track) throw new Error('Unknown track');
  return track.channel === 9 ? 'drums' : playsMono(project, track) ? 'mono' : 'poly';
}

/** The notes of the whole song tell what a track does, even where it is silent. */
export function trackRole(project: Project, trackId: string): EditRole {
  if (trackPart(project, trackId) === 'drums') return 'drums';
  const patterns = patternBank(project, trackId);
  const notes = patterns.flatMap((pattern) => pattern.notes);
  if (!notes.length) return 'unknown';
  if (notes.reduce((sum, { pitch }) => sum + pitch, 0) / notes.length < 50) return 'bass';
  const starts = patterns.reduce(
    (sum, pattern) => sum + new Set(pattern.notes.map(({ startTick }) => startTick)).size,
    0,
  );
  return notes.length >= starts * 2 ? 'chords' : 'lead';
}

export function createEditRequest(
  project: Project,
  scope: EditScope,
  prompt: string,
  variation = 0,
): EditRequest {
  const { startTick, durationTicks } = scope;
  const row = (note: RangeNoteFields): NoteRow => [
    note.startTick,
    note.durationTicks,
    note.pitch,
    note.velocity,
  ];
  const tracks = scope.trackIds.map((trackId): EditTrack => {
    const source = project.tracks.find(({ id }) => id === trackId);
    if (source?.locked) throw new Error('The track is locked');
    if (source?.presetId === SAMPLER_ID)
      throw new Error('The notes of a slice sampler are slices of its loop and not pitches');
    const notes = rangeNotes(project, { trackId, startTick, durationTicks });
    return {
      part: trackPart(project, trackId),
      role: trackRole(project, trackId),
      kept: notes.filter(isProtected).map(row),
      replaced: notes.filter((note) => !isProtected(note)).map(row),
    };
  });
  if (
    tracks.reduce((sum, { kept, replaced }) => sum + kept.length + replaced.length, 0) > MAX_NOTES
  )
    throw new Error('These bars have too many notes. Choose fewer bars or tracks.');
  return parseEditRequest({
    version: AI_EDIT_VERSION,
    revisionId: project.revisionId,
    prompt,
    variation,
    bpm: project.tempoMap[0].bpm,
    ppq: project.ppq,
    bars: durationTicks / (project.ppq * 4),
    key: project.key,
    chords: rangeChords(project, scope),
    canChangeChords: scope.chords,
    tracks,
  });
}

/** Check a request from a browser and return only its known fields. */
export function parseEditRequest(value: unknown): EditRequest {
  const input = record(value, 'edit request');
  if (input.version !== AI_EDIT_VERSION) fail('edit request version');
  const ppq = input.ppq === 480 || input.ppq === 960 ? input.ppq : fail('PPQ');
  const bars = int(input.bars, 1, MAX_EDIT_BARS, 'number of bars');
  const length = bars * ppq * 4;
  const key = record(input.key, 'key');
  const mode = key.mode === 'major' || key.mode === 'minor' ? key.mode : fail('key mode');
  let room = MAX_NOTES;
  const rows = (value: unknown) => {
    const items = list(value, room, 'notes');
    room -= items.length;
    return items.map((item): NoteRow => {
      const [start, duration, pitch, velocity] = list(item, 4, 'note');
      return [
        int(start, 0, length - 1, 'note start'),
        int(duration, 1, 0x0fffffff, 'note duration'),
        int(pitch, 0, 127, 'note pitch'),
        int(velocity, 1, 127, 'note velocity'),
      ];
    });
  };
  if (typeof input.bpm !== 'number' || !(input.bpm >= 20 && input.bpm <= 300)) fail('tempo');
  if (typeof input.canChangeChords !== 'boolean') fail('chord option');
  const tracks = list(input.tracks, MAX_TRACKS, 'tracks').map((value): EditTrack => {
    const track = record(value, 'track');
    return {
      part: PARTS.find((item) => item === track.part) ?? fail('track part'),
      role: ROLES.find((item) => item === track.role) ?? fail('track role'),
      kept: rows(track.kept),
      replaced: rows(track.replaced),
    };
  });
  if (!tracks.length && !input.canChangeChords) fail('tracks');
  return {
    version: AI_EDIT_VERSION,
    revisionId: int(input.revisionId, 0, Number.MAX_SAFE_INTEGER, 'revision'),
    prompt: text(input.prompt, MAX_PROMPT_LENGTH, 'prompt'),
    variation: int(input.variation, 0, 1000, 'variation'),
    bpm: input.bpm,
    ppq,
    bars,
    key: { root: int(key.root, 0, 11, 'key root'), mode },
    chords: chordList(input.chords, length),
    canChangeChords: input.canChangeChords,
    tracks,
  };
}

/** Check the answer of a provider. A bad note or chord refuses the whole proposal. */
export function parseEditProposal(value: unknown, request: EditRequest): EditProposal {
  const input = record(value, 'proposal');
  if (input.version !== AI_EDIT_VERSION) fail('proposal version');
  if (input.revisionId !== request.revisionId) fail('proposal revision');
  const length = request.bars * request.ppq * 4;
  const flag = (value: unknown) =>
    value === undefined || typeof value === 'boolean' ? value : fail('note option');
  let room = MAX_NOTES;
  const notes = (value: unknown) => {
    const items = list(value, room, 'proposal notes');
    room -= items.length;
    return items.map((item): RangeNoteFields => {
      const note = record(item, 'proposal note');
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
    });
  };
  const tracks = list(input.tracks, request.tracks.length, 'proposal tracks').map((track) =>
    track === null ? null : { notes: notes(record(track, 'proposal track').notes) },
  );
  if (tracks.length !== request.tracks.length) fail('proposal tracks');
  if (input.chords !== undefined && !request.canChangeChords) fail('proposal chords');
  const chords = input.chords === undefined ? undefined : chordList(input.chords, length);
  if (chords) {
    chords.sort((a, b) => a.startTick - b.startTick);
    if (
      chords.some(
        (chord, index) =>
          !TRIADS.has(chord.quality) ||
          (index > 0 &&
            chords[index - 1].startTick + chords[index - 1].durationTicks > chord.startTick),
      )
    )
      fail('proposal chords');
  }
  return {
    version: AI_EDIT_VERSION,
    revisionId: request.revisionId,
    summary: text(input.summary, 300, 'proposal summary'),
    tracks,
    ...(chords && { chords }),
  };
}

export interface PlannedTrack {
  readonly trackId: string;
  readonly added: number;
  readonly removed: number;
  readonly kept: number;
  /** Proposed notes left out because they would cover a protected or another proposed note */
  readonly skipped: number;
}

export interface PlannedEdit {
  readonly change: ProjectChange & { type: 'replace-range' };
  readonly expectedRevision: number;
  readonly summary: string;
  /** Only the tracks that change */
  readonly tracks: readonly PlannedTrack[];
}

/** Turn a checked proposal into one project edit that leaves protected notes alone. */
export function planEdit(project: Project, scope: EditScope, proposal: EditProposal): PlannedEdit {
  if (project.revisionId !== proposal.revisionId) throw new Error('Project revision conflict');
  const { startTick, durationTicks } = scope;
  const planned = proposal.tracks.flatMap((proposed, index) => {
    if (!proposed) return [];
    const track = project.tracks.find(({ id }) => id === scope.trackIds[index]);
    if (!track) throw new Error('Unknown track');
    const mono = playsMono(project, track);
    const current = rangeNotes(project, { trackId: track.id, startTick, durationTicks });
    const kept = current.filter(isProtected);
    const notes: RangeNoteFields[] = [];
    for (const note of [...proposed.notes].sort((a, b) => a.startTick - b.startTick)) {
      if (![...kept, ...notes].some((other) => collides(mono, note, other))) notes.push(note);
    }
    return [
      {
        trackId: track.id,
        notes,
        added: notes.length,
        removed: current.length - kept.length,
        kept: kept.length,
        skipped: proposed.notes.length - notes.length,
      },
    ];
  });
  const { chords } = proposal;
  if (!planned.length && !chords)
    throw new Error('The proposal changes nothing. Describe the change in another way.');
  return {
    change: {
      type: 'replace-range',
      startTick,
      durationTicks,
      tracks: planned.map(({ trackId, notes }) => ({ trackId, notes })),
      ...(chords && { chords }),
    },
    expectedRevision: proposal.revisionId,
    summary: proposal.summary,
    tracks: planned.map(({ trackId, added, removed, kept, skipped }) => ({
      trackId,
      added,
      removed,
      kept,
      skipped,
    })),
  };
}
