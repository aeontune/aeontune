import { writeMidiRecordingPass, writePatternPass } from './midi-recording.js';
import type { MidiRecordingPass, PatternRecordingPass } from './midi-recording.js';
import {
  loopPatterns,
  patternBank,
  placePattern,
  removePattern,
  repeatPattern,
  resizePattern,
} from './pattern-workflow.js';
import { playsInSteps, validateProject } from './project.js';
import { canJoin, movedTrack, regrouped, withOwnColors } from './track-groups.js';
import { withFittingFades } from './clip-level.js';
import type { AudioClipLevel } from './clip-level.js';
import { replaceChords, replaceRange } from './range-edits.js';
import type { BarRange, ChordFields, RangeNoteFields } from './range-edits.js';
import { sidechainSources, withoutSidechain } from './channel-effects.js';
import type { ChannelEffect } from './channel-effects.js';
import type { ChannelTone } from './channel-tone.js';
import type { DrumShapes } from './drum-shapes.js';
import type { Tb303Settings } from './tb303-settings.js';
import type { InstrumentPatch } from './instrument-patch.js';
import {
  FIRST_LOOP,
  loopPattern,
  patternLoop,
  playsLoop,
  trackLoops,
  withLoop,
  withoutLoop,
} from './sampler.js';
import type { SamplerLoop } from './sampler.js';
import { changeLyrics } from './song-lyrics.js';
import type { LyricsChange, NamedSection } from './song-lyrics.js';
import type {
  TrackAutomation,
  Workflow,
  TrackEditor,
  DrumLevels,
  TrackFilter,
  ProjectSection,
  AudioAsset,
  AudioClip,
  Clip,
  HarmonyEvent,
  Pattern,
  Project,
  ProjectGroup,
  ProjectNote,
  ProjectTrack,
} from './project.js';

export type NoteFields = Pick<
  ProjectNote,
  'pitch' | 'velocity' | 'startTick' | 'durationTicks' | 'slide' | 'accent' | 'lyric'
>;

export type NoteChange =
  | { type: 'add'; id: string; fields: NoteFields }
  | { type: 'update'; noteId: string; fields: Partial<NoteFields> }
  | { type: 'delete'; noteId: string }
  | { type: 'set-note-lock'; noteId: string; locked: boolean };

export type ClipPlacement = Pick<
  Clip,
  'trackId' | 'startTick' | 'durationTicks' | 'repeat' | 'transpose'
>;

export type TrackMix = Pick<ProjectTrack, 'gain' | 'trimDb' | 'pan' | 'muted' | 'solo'>;

export type AudioClipPlacement = Pick<
  AudioClip,
  'trackId' | 'startTick' | 'durationTicks' | 'offsetFrames'
>;

/** A recording that gets an audio track of its own, with the clip that plays it there */
export interface AudioTrackImport {
  readonly audio: AudioAsset;
  readonly clip: AudioClip;
  /** A new track, or an empty audio track of the project, which takes the name */
  readonly track: ProjectTrack;
}

/** What a track plays: a drum machine, an instrument with notes, or recordings */
export type TrackKind = 'drums' | 'notes' | 'audio';
export const trackKindOf = (track: Pick<ProjectTrack, 'kind' | 'channel'>): TrackKind =>
  track.kind === 'audio' ? 'audio' : track.channel === 9 ? 'drums' : 'notes';

/** Notes of one clip, or of a pattern everywhere it plays */
export type NoteTarget =
  { clipId: string; patternId?: undefined } | { patternId: string; clipId?: undefined };

export type ProjectChange =
  | ({ type: 'record-midi-pass' } & MidiRecordingPass)
  /** Write a pass over a looping pattern, which changes everywhere it plays */
  | ({ type: 'record-pattern-pass' } & PatternRecordingPass)
  | { type: 'add-track'; track: ProjectTrack }
  /**
   * Give a track a new place, counted from 0, in the order that every view shows. The tracks of a
   * group stay side by side: one that moves beyond its group takes the group along.
   */
  | { type: 'move-track'; trackId: string; index: number }
  /**
   * Take a track away with its clips and the patterns that no other track plays. A compressor that
   * listens to it loses its sidechain and is bypassed.
   */
  | { type: 'delete-track'; trackId: string }
  | { type: 'rename-track'; trackId: string; name: string }
  /** Add a group and let tracks play through it, those of another group too */
  | { type: 'add-group'; group: ProjectGroup; trackIds: readonly string[] }
  /** Change the name or the channel of a group. What is not named stays. */
  | { type: 'set-group'; groupId: string; changes: Partial<Omit<ProjectGroup, 'id'>> }
  /**
   * Take a group away. Its tracks play into the master again as they are, and a compressor that
   * listens to the group loses its sidechain and is bypassed.
   */
  | { type: 'delete-group'; groupId: string }
  /** Let a track join a group, or leave its group without `groupId`. It moves next to the others. */
  | { type: 'set-track-group'; trackId: string; groupId?: string }
  | { type: 'set-track-editor'; trackId: string; editor: TrackEditor }
  | { type: 'set-song-end'; tick: number }
  | {
      type: 'set-section-marker';
      id: string;
      label: string;
      tick: number;
      role?: ProjectSection['role'];
    }
  | { type: 'remove-section-marker'; id: string }
  | { type: 'resize-section'; id: string; durationTicks: number }
  | { type: 'resize-clip'; clipId: string; durationTicks: number }
  | { type: 'duplicate-clip'; clipId: string; startTick: number }
  /**
   * `kind` says what the sound is. A track changes between drums, notes and audio only while it
   * has no patterns and no recordings, and it then takes the channel and the editor of its new
   * kind. An audio track names AUDIO_PRESET_ID in place of an instrument.
   */
  | { type: 'set-track-sound'; trackId: string; presetId: string; kind?: TrackKind }
  /** With a recording, add it to the project in the same step */
  | { type: 'add-audio-clip'; clip: AudioClip; audio?: AudioAsset; selectTake?: boolean }
  | { type: 'set-audio-takes'; trackId: string; takeGroupId: string; enabledClipIds: string[] }
  | { type: 'update-audio-clip'; clipId: string; placement: AudioClipPlacement }
  | { type: 'delete-audio-clip'; clipId: string }
  /** Change the gain or the fades of a clip. What is not named stays. */
  | { type: 'set-audio-clip-level'; clipId: string; level: AudioClipLevel }
  /** Put recordings on audio tracks of their own, as one step */
  | { type: 'import-audio-tracks'; imports: readonly AudioTrackImport[] }
  /** Change the lyrics of the song, and add the sections that a text names in the same step */
  | { type: 'edit-lyrics'; change: LyricsChange; sections?: readonly NamedSection[] }
  | {
      type: 'set-track-automation';
      trackId: string;
      automation: TrackAutomation;
      /** Set with the lanes, as one edit */
      filter?: TrackFilter;
    }
  | { type: 'set-track-filter'; trackId: string; filter: TrackFilter }
  | { type: 'set-track-tone'; trackId: string; tone: ChannelTone }
  | { type: 'set-drum-levels'; trackId: string; levels: DrumLevels }
  | { type: 'set-drum-shapes'; trackId: string; shapes: DrumShapes }
  | { type: 'set-track-effects'; trackId: string; effects: readonly ChannelEffect[] }
  | { type: 'set-track-tb303'; trackId: string; tb303: Tb303Settings }
  | { type: 'set-track-patch'; trackId: string; patch: InstrumentPatch }
  /**
   * Give a slice sampler a loop, or change its name or its slices. `loopId` is for a loop beside
   * the first one, and adds it where the track has none of that ID. In the same step, add the
   * recording of a new loop and place a pattern that plays it at a bar. A pattern that still plays
   * the loop as it was written follows it to its new slices and length.
   */
  | {
      type: 'set-track-sampler';
      trackId: string;
      sampler: SamplerLoop;
      loopId?: string;
      audio?: AudioAsset;
      place?: { readonly pattern: Pattern; readonly startTick: number };
    }
  /**
   * Take a loop away from a slice sampler, the first one without `loopId`. While patterns with
   * notes play it, it stays unless `withPatterns` says that they leave with it.
   */
  | { type: 'remove-track-loop'; trackId: string; loopId?: string; withPatterns?: boolean }
  /**
   * Choose the loop that a clip or a pattern plays, the first one without `loopId`. A pattern that
   * plays its loop as it was written plays the new one so. Others keep their notes.
   */
  | (NoteTarget & { type: 'set-pattern-loop'; loopId?: string })
  | { type: 'set-track-mix'; trackId: string; mix: Partial<TrackMix> }
  | { type: 'set-track-workflow'; trackId: string; workflow: Workflow }
  | { type: 'set-track-color'; trackId: string; color: number }
  | { type: 'add-pattern'; pattern: Pattern }
  | { type: 'delete-pattern'; patternId: string }
  | {
      type: 'set-pattern-length';
      patternId: string;
      lengthTicks: number;
      /** Notes that an earlier cut removed. Those that fit come back. */
      restored?: readonly ProjectNote[];
    }
  /** With a pattern, add it and place it in one step */
  | {
      type: 'place-pattern';
      trackId: string;
      startTick: number;
      patternId: string | null;
      pattern?: Pattern;
    }
  | { type: 'repeat-pattern'; clipId: string; repeats: number }
  /** New generated notes, and chords if given, for the same bars of one or more tracks */
  | ({
      type: 'replace-range';
      tracks: readonly { readonly trackId: string; readonly notes: readonly RangeNoteFields[] }[];
      chords?: readonly ChordFields[];
    } & BarRange)
  | { type: 'set-master-gain'; gain: number }
  | { type: 'add-clip'; clip: Clip; pattern?: Pattern }
  | { type: 'update-clip'; clipId: string; placement: ClipPlacement }
  | { type: 'delete-clip'; clipId: string }
  | { type: 'add-chord'; chord: HarmonyEvent; sectionId?: string }
  | { type: 'update-chord'; chord: HarmonyEvent }
  | { type: 'delete-chord'; chordId: string }
  | { type: 'set-track-lock'; trackId: string; locked: boolean }
  | (NoteTarget & {
      type: 'edit-notes';
      source: 'user' | 'generator';
      patternMode?: 'unique' | 'shared';
      changes: readonly NoteChange[];
    });

export type ProjectEdit = { expectedRevision: number } & ProjectChange;

function nextRevision(project: Project, expected: number): number {
  if (project.revisionId !== expected) throw new Error('Project revision conflict');
  if (expected >= Number.MAX_SAFE_INTEGER) throw new Error('Project revision exhausted');
  return expected + 1;
}

function collectIds(project: Project): Set<string> {
  return new Set([
    project.projectId,
    ...project.tracks.flatMap(({ id, moreLoops = [] }) => [id, ...moreLoops.map(({ id }) => id)]),
    ...(project.groups ?? []).map(({ id }) => id),
    ...project.clips.map(({ id }) => id),
    ...(project.audio ?? []).map(({ id }) => id),
    ...(project.audioClips ?? []).map(({ id }) => id),
    ...(project.lyrics ?? []).map(({ id }) => id),
    ...project.sections.map(({ id }) => id),
    ...project.harmony.map(({ id }) => id),
    ...project.patterns.flatMap((pattern) => [pattern.id, ...pattern.notes.map(({ id }) => id)]),
  ]);
}

function idAllocator(prefix: string, used: Set<string>): () => string {
  let sequence = 1;
  return () => {
    let id: string;
    do {
      id = `${prefix}-${sequence++}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };
}

function requireEditableTrack(project: Project, trackId: string) {
  const track = project.tracks.find(({ id }) => id === trackId);
  if (!track) throw new Error('Unknown track');
  if (track.locked) throw new Error('Edit would affect a locked track');
}

/**
 * The recordings that a clip or a sampler still plays. The browser keeps the sound of the others,
 * so undo brings them back.
 */
function playedAudio({
  audio,
  audioClips,
  tracks,
}: Pick<Project, 'audio' | 'audioClips' | 'tracks'>): Project['audio'] {
  const played = new Set([
    ...(audioClips ?? []).map(({ audioId }) => audioId),
    ...tracks.flatMap((track) => [...trackLoops(track).values()].map(({ audioId }) => audioId)),
  ]);
  return audio?.filter(({ id }) => played.has(id));
}

/** Patterns forget the loops that no track has any more. */
function withKnownLoops(
  patterns: readonly Pattern[],
  tracks: readonly ProjectTrack[],
): readonly Pattern[] {
  const known = new Set(tracks.flatMap(({ moreLoops = [] }) => moreLoops.map(({ id }) => id)));
  return patterns.map((pattern) =>
    pattern.loopId === undefined || known.has(pattern.loopId)
      ? pattern
      : { ...pattern, loopId: undefined },
  );
}

/**
 * The channels after a track or a group that compressors listen to is gone. They lose their
 * sidechain and are bypassed.
 */
function withoutSource(
  { tracks, groups }: Pick<Project, 'tracks' | 'groups'>,
  sourceId: string,
  what: 'track' | 'group',
): Pick<Project, 'tracks' | 'groups'> {
  const listens = ({ effects }: Pick<ProjectTrack, 'effects'>) =>
    sidechainSources(effects).includes(sourceId);
  if (tracks.some((track) => track.locked && track.id !== sourceId && listens(track)))
    throw new Error(`A compressor of a locked track listens to this ${what}`);
  const deaf = <T extends Pick<ProjectTrack, 'effects'>>(channel: T): T =>
    listens(channel)
      ? { ...channel, effects: withoutSidechain(channel.effects!, sourceId) }
      : channel;
  return { tracks: tracks.map(deaf), groups: groups?.map(deaf) };
}

function requireGroup(project: Project, groupId: string) {
  const group = project.groups?.find(({ id }) => id === groupId);
  if (!group) throw new Error('Unknown group');
  return group;
}

/** Let tracks join a group of the project, or leave theirs */
function regroup(project: Project, trackIds: readonly string[], groupId: string | undefined) {
  for (const trackId of trackIds) {
    requireEditableTrack(project, trackId);
    if (groupId !== undefined && !canJoin(project, trackId, groupId))
      throw new Error('A compressor of this track would listen to its own group');
  }
  return regrouped(project.tracks, trackIds, groupId);
}

/**
 * A track leaves with its clips and recordings, and with the patterns that nothing else plays.
 * A pattern of its bank that another track plays stays with that track.
 */
function removeTrack(
  project: Project,
  trackId: string,
): Pick<Project, 'tracks' | 'groups' | 'clips' | 'patterns' | 'audio' | 'audioClips'> {
  requireEditableTrack(project, trackId);
  const clips = project.clips.filter((clip) => clip.trackId !== trackId);
  const stillPlayed = new Set(clips.map(({ patternId }) => patternId));
  const played = new Set(
    project.clips.filter((clip) => clip.trackId === trackId).map(({ patternId }) => patternId),
  );
  const leaves = ({ id, trackId: owner }: Pattern) =>
    !stillPlayed.has(id) && (owner === trackId || (owner === undefined && played.has(id)));
  if (project.patterns.some((pattern) => leaves(pattern) && pattern.notes.some((n) => n.locked)))
    throw new Error('The track contains locked notes');
  const audioClips = project.audioClips?.filter((clip) => clip.trackId !== trackId);
  const left = withoutSource(project, trackId, 'track');
  // A track without a color of its own takes one from its place, which the others keep.
  const tracks = withOwnColors(left.tracks).filter(({ id }) => id !== trackId);
  return {
    tracks,
    groups: left.groups,
    clips,
    patterns: withKnownLoops(
      project.patterns
        .filter((pattern) => !leaves(pattern))
        .map((pattern) =>
          pattern.trackId === trackId ? { ...pattern, trackId: undefined } : pattern,
        ),
      tracks,
    ),
    audio: playedAudio({ audio: project.audio, audioClips, tracks }),
    audioClips,
  };
}

/** The first melodic channel that no track uses, or the first one when all are taken */
export function freeChannel(project: Pick<Project, 'tracks'>) {
  for (let channel = 0; channel < 16; channel++)
    if (channel !== 9 && !project.tracks.some((track) => track.channel === channel)) return channel;
  return 0;
}

/** Whether a track has no patterns and no recordings, so that it can still change its kind */
export const emptyTrack = (project: Project, track: Pick<ProjectTrack, 'id'>) =>
  !project.clips.some(({ trackId }) => trackId === track.id) &&
  !project.patterns.some(({ trackId }) => trackId === track.id) &&
  !(project.audioClips ?? []).some(({ trackId }) => trackId === track.id);

/** What changes on a track whose new sound is of another kind: drums, notes or audio */
function trackKind(
  project: Project,
  edit: Extract<ProjectChange, { type: 'set-track-sound' }>,
): Partial<ProjectTrack> {
  const track = project.tracks.find(({ id }) => id === edit.trackId)!;
  if (edit.kind === undefined || edit.kind === trackKindOf(track)) {
    // An empty track of notes takes the step sequencer with a bass that is written in steps and gives it back.
    if (trackKindOf(track) !== 'notes' || !emptyTrack(project, track)) return {};
    if (playsInSteps(edit.presetId)) return { editor: 'mono' };
    return playsInSteps(track.presetId) && track.editor === 'mono' ? { editor: 'piano' } : {};
  }
  if (!emptyTrack(project, track))
    throw new Error('A track with patterns or recordings keeps its kind of instrument');
  // A melodic channel of its own, unless the track already has one.
  const channel = track.channel === 9 ? freeChannel(project) : track.channel;
  if (edit.kind === 'audio')
    return {
      kind: 'audio',
      channel,
      role: 'audio',
      editor: undefined,
      workflow: undefined,
      tb303: undefined,
      drumLevels: undefined,
      drumShapes: undefined,
    };
  return edit.kind === 'drums'
    ? { kind: 'midi', channel: 9, role: 'drums', editor: 'drums', tb303: undefined }
    : {
        kind: 'midi',
        channel,
        role: 'instrument',
        editor: playsInSteps(edit.presetId) ? 'mono' : 'piano',
        drumLevels: undefined,
        drumShapes: undefined,
      };
}

/** Add recordings, each with its clip, to new audio tracks or to an empty one that takes a name */
function addAudioTracks(
  project: Project,
  imports: readonly AudioTrackImport[],
): Pick<Project, 'tracks' | 'audio' | 'audioClips'> {
  if (!imports.length) throw new Error('No recordings to import');
  if (new Set(imports.map(({ track }) => track.id)).size !== imports.length)
    throw new Error('Every recording needs a track of its own');
  let { tracks } = project;
  for (const { track, audio, clip } of imports) {
    if (clip.trackId !== track.id || clip.audioId !== audio.id)
      throw new Error('The new clip must play the new recording on its track');
    const taken = project.tracks.find(({ id }) => id === track.id);
    if (!taken) {
      tracks = [...tracks, track];
      continue;
    }
    requireEditableTrack(project, taken.id);
    if (taken.kind !== 'audio' || !emptyTrack(project, taken))
      throw new Error('Recordings can only be imported to an empty audio track');
    tracks = tracks.map((item) => (item.id === taken.id ? { ...taken, name: track.name } : item));
  }
  return {
    tracks,
    audio: [...(project.audio ?? []), ...imports.map(({ audio }) => audio)],
    audioClips: [...(project.audioClips ?? []), ...imports.map(({ clip }) => clip)],
  };
}

function editAudioClips(
  project: Project,
  edit: Extract<
    ProjectChange,
    {
      type:
        | 'add-audio-clip'
        | 'set-audio-takes'
        | 'update-audio-clip'
        | 'delete-audio-clip'
        | 'set-audio-clip-level';
    }
  >,
): Pick<Project, 'audio' | 'audioClips'> {
  const audio = project.audio ?? [];
  const clips = project.audioClips ?? [];
  if (edit.type === 'set-audio-takes') {
    requireEditableTrack(project, edit.trackId);
    const group = clips.filter(
      (clip) => clip.trackId === edit.trackId && clip.takeGroupId === edit.takeGroupId,
    );
    const enabled = new Set(edit.enabledClipIds);
    const members = new Set(group.map(({ id }) => id));
    if (!group.length || [...enabled].some((id) => !members.has(id)))
      throw new Error('Unknown audio take');
    return {
      audio,
      audioClips: clips.map((clip) =>
        members.has(clip.id) ? { ...clip, takeEnabled: enabled.has(clip.id) } : clip,
      ),
    };
  }
  if (edit.type === 'add-audio-clip') {
    requireEditableTrack(project, edit.clip.trackId);
    const known = audio.some(({ id }) => id === edit.clip.audioId);
    if (edit.audio && edit.audio.id !== edit.clip.audioId)
      throw new Error('The new clip must play the new recording');
    return {
      audio: edit.audio && !known ? [...audio, edit.audio] : audio,
      audioClips: [
        ...clips.map((clip) =>
          edit.selectTake &&
          edit.clip.takeGroupId &&
          clip.trackId === edit.clip.trackId &&
          clip.takeGroupId === edit.clip.takeGroupId
            ? { ...clip, takeEnabled: false }
            : clip,
        ),
        edit.selectTake ? { ...edit.clip, takeEnabled: true } : edit.clip,
      ],
    };
  }
  const clip = clips.find(({ id }) => id === edit.clipId);
  if (!clip) throw new Error('Unknown audio clip');
  requireEditableTrack(project, clip.trackId);
  if (edit.type === 'delete-audio-clip') {
    const audioClips = clips.filter(({ id }) => id !== clip.id);
    // A recording that nothing plays leaves the project. The browser keeps its sound for undo.
    return { audio: playedAudio({ audio, audioClips, tracks: project.tracks }), audioClips };
  }
  if (edit.type === 'set-audio-clip-level') {
    const { gainDb, fadeInTicks, fadeOutTicks } = { ...clip, ...edit.level };
    const changed = { ...clip, gainDb, fadeInTicks, fadeOutTicks };
    return { audio, audioClips: clips.map((item) => (item.id === clip.id ? changed : item)) };
  }
  const { trackId, startTick, durationTicks, offsetFrames } = edit.placement;
  requireEditableTrack(project, trackId);
  return {
    audio,
    audioClips: clips.map((item) =>
      item.id === clip.id
        ? // The fades belong to the edges and go with them. A shorter clip may need shorter ones.
          withFittingFades({ ...clip, trackId, startTick, durationTicks, offsetFrames })
        : item,
    ),
  };
}

/** Write a pattern again as one that plays a loop, everywhere it is placed. */
function rewritePattern(
  project: Project,
  pattern: Pattern,
  loop: SamplerLoop,
  newId: () => string,
): Project {
  const { notes, lengthTicks } = loopPattern(loop, project, '', newId);
  const resized = resizePattern(project, pattern, lengthTicks);
  return {
    ...project,
    clips: resized.clips,
    patterns: resized.patterns.map((item) => (item.id === pattern.id ? { ...item, notes } : item)),
  };
}

/**
 * Write the patterns that play a loop as it was again for its new slices. A pattern that the user
 * changed or locked stays, and so does one that another track plays too.
 */
function followLoop(
  project: Project,
  track: ProjectTrack,
  loopId: string,
  before: SamplerLoop,
  after: SamplerLoop,
) {
  // A new name, or the pitch or level of a slice, leaves every note where it is.
  if (
    playsLoop(
      loopPattern(after, project, '', () => ''),
      before,
      project,
    )
  )
    return project;
  const newId = idAllocator(`note-${project.revisionId}`, collectIds(project));
  let next = project;
  for (const pattern of loopPatterns(project, track, loopId)) {
    if (
      pattern.notes.some(({ locked }) => locked) ||
      patternTracks(project, pattern).size > 1 ||
      !playsLoop(pattern, before, project)
    )
      continue;
    next = rewritePattern(next, pattern, after, newId);
  }
  return next;
}

/**
 * Take a loop away with the patterns that play it. A pattern that another track plays too stays
 * there and leaves this track alone.
 */
function removeLoop(
  project: Project,
  edit: Extract<ProjectChange, { type: 'remove-track-loop' }>,
): Project {
  const { trackId, loopId = FIRST_LOOP } = edit;
  requireEditableTrack(project, trackId);
  const track = project.tracks.find(({ id }) => id === trackId)!;
  if (!trackLoops(track).has(loopId)) throw new Error('Unknown loop');
  const playing = loopPatterns(project, track, loopId);
  if (playing.length && !edit.withPatterns) throw new Error('Patterns still play this loop');
  if (playing.some(({ notes }) => notes.some(({ locked }) => locked)))
    throw new Error('A pattern of this loop contains locked notes');
  let next = project;
  for (const { id } of playing) {
    const pattern = next.patterns.find((item) => item.id === id)!;
    next =
      patternTracks(next, pattern).size > 1
        ? {
            ...next,
            clips: next.clips.filter((clip) => clip.trackId !== trackId || clip.patternId !== id),
            patterns: next.patterns.map((item) =>
              item.id === id && item.trackId === trackId ? { ...item, trackId: undefined } : item,
            ),
          }
        : { ...next, ...removePattern(next, pattern) };
  }
  const tracks = next.tracks.map((item) =>
    item.id === trackId ? { ...item, ...withoutLoop(item, loopId) } : item,
  );
  return {
    ...next,
    tracks,
    patterns: withKnownLoops(next.patterns, tracks),
    audio: playedAudio({ ...next, tracks }),
  };
}

/** Let a clip or a pattern play another loop. A clip whose pattern plays elsewhere gets a copy. */
function choosePatternLoop(
  project: Project,
  edit: Extract<ProjectChange, { type: 'set-pattern-loop' }>,
): Project {
  const { loopId = FIRST_LOOP } = edit;
  const clip = project.clips.find(({ id }) => id === edit.clipId);
  if (edit.clipId !== undefined && !clip) throw new Error('Unknown clip');
  let pattern = project.patterns.find(({ id }) => id === (clip?.patternId ?? edit.patternId));
  if (!pattern) throw new Error('Unknown pattern');
  if (pattern.notes.some(({ locked }) => locked))
    throw new Error('The pattern contains locked notes');
  const copied =
    clip && project.clips.some(({ id, patternId }) => id !== clip.id && patternId === pattern!.id);
  const tracks = copied ? [clip.trackId] : [...patternTracks(project, pattern)];
  for (const trackId of tracks) requireEditableTrack(project, trackId);
  const track = project.tracks.find(
    (item) => tracks.includes(item.id) && trackLoops(item).has(loopId),
  );
  if (!track) throw new Error('Unknown loop');
  const before = trackLoops(track).get(patternLoop(track, pattern))!;
  const after = trackLoops(track).get(loopId)!;
  if (before === after) throw new Error('The pattern already plays this loop');

  const used = collectIds(project);
  const noteId = idAllocator(`note-${project.revisionId}`, used);
  const written = playsLoop(pattern, before, project) && tracks.length === 1;
  const patternId = copied ? idAllocator(`pattern-${project.revisionId}`, used)() : pattern.id;
  pattern = {
    ...pattern,
    id: patternId,
    loopId: loopId || undefined,
    ...(copied && {
      number: undefined,
      notes: pattern.notes.map((note) => ({ ...note, id: noteId() })),
    }),
  };
  const next: Project = {
    ...project,
    patterns: copied
      ? [...project.patterns, pattern]
      : project.patterns.map((item) => (item.id === patternId ? pattern : item)),
    clips: project.clips.map((item) => (item.id === clip?.id ? { ...item, patternId } : item)),
  };
  return written ? rewritePattern(next, pattern, after, noteId) : next;
}

function patternTracks(project: Project, pattern: Pattern) {
  return new Set([
    ...(pattern.trackId === undefined ? [] : [pattern.trackId]),
    ...project.clips.filter((clip) => clip.patternId === pattern.id).map(({ trackId }) => trackId),
  ]);
}

function editPlacement(
  project: Project,
  edit: Extract<ProjectChange, { type: 'update-clip' | 'delete-clip' }>,
) {
  const clip = project.clips.find(({ id }) => id === edit.clipId);
  if (!clip) throw new Error('Unknown clip');
  requireEditableTrack(project, clip.trackId);
  const pattern = project.patterns.find(({ id }) => id === clip.patternId)!;
  if (pattern.notes.some(({ locked }) => locked)) throw new Error('The clip contains locked notes');
  if (edit.type === 'delete-clip') {
    return project.clips.filter(({ id }) => id !== clip.id);
  }
  const { trackId, startTick, durationTicks, repeat, transpose } = edit.placement;
  requireEditableTrack(project, trackId);
  return project.clips.map((item) =>
    item.id === clip.id ? { ...clip, trackId, startTick, durationTicks, repeat, transpose } : item,
  );
}

function editHarmony(
  project: Project,
  edit: Extract<ProjectChange, { type: 'add-chord' | 'update-chord' | 'delete-chord' }>,
) {
  if (edit.type === 'add-chord') {
    if (edit.sectionId !== undefined && !project.sections.some(({ id }) => id === edit.sectionId)) {
      throw new Error('Unknown section');
    }
    return {
      harmony: [...project.harmony, edit.chord],
      sections: project.sections.map((section) =>
        section.id === edit.sectionId
          ? { ...section, chordIds: [...section.chordIds, edit.chord.id] }
          : section,
      ),
    };
  }
  const chordId = edit.type === 'delete-chord' ? edit.chordId : edit.chord.id;
  if (!project.harmony.some(({ id }) => id === chordId)) throw new Error('Unknown chord');
  if (edit.type === 'update-chord') {
    const original = project.harmony.find(({ id }) => id === chordId)!;
    const harmony = project.harmony.map((chord) => (chord.id === chordId ? edit.chord : chord));
    if (
      original.startTick === edit.chord.startTick &&
      original.durationTicks === edit.chord.durationTicks
    ) {
      return { harmony };
    }
    const containing = project.sections.filter(
      ({ startTick, durationTicks }) =>
        edit.chord.startTick >= startTick &&
        edit.chord.startTick + edit.chord.durationTicks <= startTick + durationTicks,
    );
    const kept = containing.filter(({ chordIds }) => chordIds.includes(chordId));
    const sectionIds = new Set((kept.length ? kept : containing.slice(0, 1)).map(({ id }) => id));
    return {
      harmony,
      sections: project.sections.map((section) => {
        const referenced = section.chordIds.includes(chordId);
        if (sectionIds.has(section.id)) {
          return referenced ? section : { ...section, chordIds: [...section.chordIds, chordId] };
        }
        return referenced
          ? { ...section, chordIds: section.chordIds.filter((id) => id !== chordId) }
          : section;
      }),
    };
  }
  return {
    harmony: project.harmony.filter(({ id }) => id !== chordId),
    sections: project.sections.map((section) =>
      section.chordIds.includes(chordId)
        ? { ...section, chordIds: section.chordIds.filter((id) => id !== chordId) }
        : section,
    ),
  };
}

function markerSections(project: Project, markers: readonly ProjectSection[], end: number) {
  const ordered = [...markers].sort((a, b) => a.startTick - b.startTick);
  return ordered.map((marker, index) => {
    const boundary = ordered[index + 1]?.startTick ?? end;
    const next = marker.manualDuration
      ? Math.min(boundary, marker.startTick + marker.durationTicks)
      : boundary;
    return {
      ...marker,
      durationTicks: next - marker.startTick,
      chordIds: project.harmony
        .filter(
          (chord) =>
            chord.startTick >= marker.startTick && chord.startTick + chord.durationTicks <= next,
        )
        .map((chord) => chord.id),
    };
  });
}

/** The sections with those that a text names. A section that starts at the same bar is renamed. */
function nameSections(project: Project, named: readonly NamedSection[]) {
  const markers = new Map(project.sections.map((section) => [section.startTick, section]));
  for (const { id, label, role, startTick } of named)
    markers.set(startTick, {
      ...(markers.get(startTick) ?? { id, energy: 0.5, startTick, durationTicks: 1, chordIds: [] }),
      label,
      role,
    });
  return markerSections(project, [...markers.values()], project.durationTicks);
}

/** Patterns that stay in the bank of the track after their last placement is gone */
function bankedPatterns(project: Project, trackId: string): Pattern[] {
  const bank = new Set(patternBank(project, trackId).map(({ id }) => id));
  return project.patterns.map((pattern) =>
    pattern.trackId === undefined && bank.has(pattern.id) ? { ...pattern, trackId } : pattern,
  );
}

function resizeOrDuplicate(
  project: Project,
  edit: Extract<ProjectChange, { type: 'resize-clip' | 'duplicate-clip' }>,
) {
  const clip = project.clips.find(({ id }) => id === edit.clipId);
  if (!clip) throw new Error('Unknown clip');
  requireEditableTrack(project, clip.trackId);
  const pattern = project.patterns.find(({ id }) => id === clip.patternId)!;
  const ids = collectIds(project);
  if (edit.type === 'duplicate-clip') {
    const patternId = idAllocator(`pattern-${project.revisionId}`, ids)();
    const clipId = idAllocator(`clip-${project.revisionId}`, ids)();
    const noteId = idAllocator(`note-${project.revisionId}`, ids);
    return validateProject({
      ...project,
      patterns: [
        ...project.patterns,
        {
          ...pattern,
          id: patternId,
          number: undefined,
          notes: pattern.notes.map((note) => ({ ...note, id: noteId() })),
        },
      ],
      clips: [...project.clips, { ...clip, id: clipId, patternId, startTick: edit.startTick }],
    });
  }
  const lengthTicks = edit.durationTicks;
  if (
    pattern.notes.some((note) => note.locked && note.startTick + note.durationTicks > lengthTicks)
  ) {
    throw new Error('Resizing would cut a locked note.');
  }
  const changed = lengthTicks !== pattern.lengthTicks;
  const shared = project.clips.some((item) => item.id !== clip.id && item.patternId === pattern.id);
  const patternId =
    changed && shared ? idAllocator(`pattern-${project.revisionId}`, ids)() : pattern.id;
  const noteId = idAllocator(`note-${project.revisionId}`, ids);
  const trimmed: Pattern = {
    ...pattern,
    id: patternId,
    ...(patternId !== pattern.id && { number: undefined }),
    lengthTicks,
    notes: pattern.notes
      .filter((note) => note.startTick < lengthTicks)
      .map((note) => ({
        ...note,
        id: patternId === pattern.id ? note.id : noteId(),
        durationTicks: Math.min(note.durationTicks, lengthTicks - note.startTick),
      })),
  };
  return validateProject({
    ...project,
    patterns: !changed
      ? project.patterns
      : shared
        ? [...project.patterns, trimmed]
        : project.patterns.map((item) => (item.id === pattern.id ? trimmed : item)),
    clips: project.clips.map((item) =>
      item.id === clip.id
        ? { ...item, patternId, durationTicks: lengthTicks, repeat: false }
        : item,
    ),
  });
}

/** Apply an edit atomically to the expected revision. A shared pattern forks by default. */
export function applyProjectEdit(project: Project, edit: ProjectEdit): Project {
  const revisionId = nextRevision(project, edit.expectedRevision);
  const source = validateProject(project);
  const revised = { ...source, revisionId };
  switch (edit.type) {
    case 'add-track': {
      const { groupId, ...track } = edit.track;
      const added = { ...source, tracks: [...source.tracks, track] };
      // A new track of a group stands behind the others there.
      const tracks = groupId === undefined ? added.tracks : regroup(added, [track.id], groupId);
      return validateProject({ ...revised, tracks });
    }
    case 'add-group': {
      const groups = [...(source.groups ?? []), edit.group];
      const tracks = regroup({ ...source, groups }, edit.trackIds, edit.group.id);
      return validateProject({ ...revised, groups, tracks });
    }
    case 'set-group':
      requireGroup(source, edit.groupId);
      return validateProject({
        ...revised,
        groups: source.groups!.map((group) =>
          group.id === edit.groupId ? { ...group, ...edit.changes, id: group.id } : group,
        ),
      });
    case 'delete-group': {
      requireGroup(source, edit.groupId);
      if (source.tracks.some(({ locked, groupId }) => locked && groupId === edit.groupId))
        throw new Error('Edit would affect a locked track');
      const { tracks, groups } = withoutSource(source, edit.groupId, 'group');
      return validateProject({
        ...revised,
        tracks: tracks.map((track) =>
          track.groupId === edit.groupId ? { ...track, groupId: undefined } : track,
        ),
        groups: groups!.filter(({ id }) => id !== edit.groupId),
      });
    }
    case 'set-track-group': {
      const track = source.tracks.find(({ id }) => id === edit.trackId);
      if (edit.groupId !== undefined) requireGroup(source, edit.groupId);
      if (track && track.groupId === edit.groupId) throw new Error('The track is already there');
      return validateProject({ ...revised, tracks: regroup(source, [edit.trackId], edit.groupId) });
    }
    case 'move-track': {
      const from = source.tracks.findIndex(({ id }) => id === edit.trackId);
      if (from < 0) throw new Error('Unknown track');
      if (!Number.isInteger(edit.index) || edit.index < 0 || edit.index >= source.tracks.length)
        throw new Error('Unknown place for the track');
      if (edit.index === from) throw new Error('The track is already there');
      // The order is a property of the project, so a locked track can move with its music intact.
      return validateProject({ ...revised, tracks: movedTrack(source.tracks, from, edit.index) });
    }
    case 'delete-track':
      return validateProject({ ...revised, ...removeTrack(source, edit.trackId) });
    case 'set-track-editor':
      requireEditableTrack(source, edit.trackId);
      return validateProject({
        ...revised,
        tracks: source.tracks.map((track) => {
          if (track.id !== edit.trackId) return track;
          const drums = edit.editor === 'drums';
          const changeFamily = drums !== (track.channel === 9);
          if (changeFamily && source.clips.some((clip) => clip.trackId === track.id)) {
            throw new Error(
              'Move the clips to another track before changing between drums and melodic instruments.',
            );
          }
          const freeChannel =
            Array.from({ length: 16 }, (_, channel) => channel).find(
              (channel) => channel !== 9 && !source.tracks.some((item) => item.channel === channel),
            ) ?? 0;
          return {
            ...track,
            editor: edit.editor,
            ...(changeFamily
              ? {
                  channel: drums ? 9 : freeChannel,
                  role: drums ? 'drums' : 'instrument',
                  presetId: null,
                  sampler: undefined,
                  moreLoops: undefined,
                }
              : {}),
          };
        }),
      });
    case 'set-song-end':
      return validateProject({
        ...revised,
        durationTicks: Math.max(source.durationTicks, edit.tick),
        songEndTick: edit.tick,
      });
    case 'set-section-marker': {
      const current = source.sections.find((marker) => marker.id === edit.id);
      if (
        source.sections.some((marker) => marker.id !== edit.id && marker.startTick === edit.tick)
      ) {
        throw new Error('A section already starts at that bar.');
      }
      const marker: ProjectSection = {
        role: 'a',
        energy: 0.5,
        ...current,
        id: edit.id,
        label: edit.label,
        ...(edit.role && { role: edit.role }),
        startTick: edit.tick,
        durationTicks: current?.durationTicks ?? 1,
        chordIds: [],
      };
      const markers = [...source.sections.filter((item) => item.id !== edit.id), marker];
      return validateProject({
        ...revised,
        sections: markerSections(source, markers, source.durationTicks),
      });
    }
    case 'resize-section': {
      if (!source.sections.some((section) => section.id === edit.id))
        throw new Error('Unknown section');
      const changed = source.sections.map((section) =>
        section.id === edit.id
          ? { ...section, manualDuration: true, durationTicks: edit.durationTicks }
          : section,
      );
      return validateProject({
        ...revised,
        sections: markerSections(source, changed, source.durationTicks),
      });
    }
    case 'remove-section-marker':
      return validateProject({
        ...revised,
        sections: markerSections(
          source,
          source.sections.filter((marker) => marker.id !== edit.id),
          source.durationTicks,
        ),
      });
    case 'resize-clip':
    case 'duplicate-clip':
      return resizeOrDuplicate(revised, edit);
    case 'rename-track':
      requireEditableTrack(source, edit.trackId);
      return validateProject({
        ...revised,
        tracks: source.tracks.map((track) =>
          track.id === edit.trackId ? { ...track, name: edit.name } : track,
        ),
      });
    case 'set-track-sound':
    case 'set-track-automation':
    case 'set-track-filter':
    case 'set-track-tone':
    case 'set-drum-levels':
    case 'set-drum-shapes':
    case 'set-track-workflow':
    case 'set-track-color':
    case 'set-track-tb303':
    case 'set-track-patch':
    case 'set-track-effects': {
      requireEditableTrack(source, edit.trackId);
      const track = source.tracks.find(({ id }) => id === edit.trackId)!;
      const patch =
        edit.type === 'set-track-sound'
          ? // A patch belongs to the sound that it was made on, and a loop to its sampler.
            {
              presetId: edit.presetId,
              patch: undefined,
              ...(edit.presetId !== track.presetId && {
                sampler: undefined,
                moreLoops: undefined,
              }),
              ...trackKind(source, edit),
            }
          : edit.type === 'set-track-automation'
            ? { automation: edit.automation, ...(edit.filter && { filter: edit.filter }) }
            : edit.type === 'set-track-filter'
              ? { filter: edit.filter }
              : edit.type === 'set-track-tone'
                ? { tone: edit.tone }
                : edit.type === 'set-drum-levels'
                  ? { drumLevels: edit.levels }
                  : edit.type === 'set-drum-shapes'
                    ? { drumShapes: edit.shapes }
                    : edit.type === 'set-track-workflow'
                      ? { workflow: edit.workflow }
                      : edit.type === 'set-track-color'
                        ? { color: edit.color }
                        : edit.type === 'set-track-tb303'
                          ? { tb303: edit.tb303 }
                          : edit.type === 'set-track-patch'
                            ? { patch: edit.patch }
                            : { effects: edit.effects };
      const tracks = source.tracks.map((item) =>
        item.id === track.id ? { ...item, ...patch } : item,
      );
      return validateProject({
        ...revised,
        tracks,
        patterns: withKnownLoops(source.patterns, tracks),
        audio: playedAudio({ ...source, tracks }),
      });
    }
    case 'set-track-sampler': {
      requireEditableTrack(source, edit.trackId);
      if (edit.audio && edit.audio.id !== edit.sampler.audioId)
        throw new Error('The sampler must play the new recording');
      const { loopId = FIRST_LOOP } = edit;
      const track = source.tracks.find(({ id }) => id === edit.trackId)!;
      const loaded = { ...track, ...withLoop(track, loopId, edit.sampler) };
      const tracks = source.tracks.map((item) => (item.id === track.id ? loaded : item));
      const known = source.audio?.some(({ id }) => id === edit.sampler.audioId);
      const audio =
        edit.audio && !known ? [...(source.audio ?? []), edit.audio] : (source.audio ?? []);
      const before = trackLoops(track).get(loopId);
      const changed = { ...revised, tracks, audio: playedAudio({ ...source, audio, tracks }) };
      const next = validateProject(
        before ? followLoop(changed, loaded, loopId, before, edit.sampler) : changed,
      );
      if (!edit.place) return next;
      const { pattern, startTick } = edit.place;
      // One edit for the user: the loop and the notes that play it.
      return applyProjectEdit(
        { ...next, revisionId: source.revisionId },
        {
          type: 'place-pattern',
          expectedRevision: source.revisionId,
          trackId: edit.trackId,
          startTick,
          patternId: pattern.id,
          pattern,
        },
      );
    }
    case 'remove-track-loop':
      return validateProject({ ...removeLoop(source, edit), revisionId });
    case 'set-pattern-loop':
      return validateProject(choosePatternLoop(revised, edit));
    case 'set-track-mix': {
      const track = source.tracks.find(({ id }) => id === edit.trackId);
      if (!track) throw new Error('Unknown track');
      const {
        gain = track.gain,
        trimDb = track.trimDb,
        pan = track.pan,
        muted = track.muted,
        solo = track.solo,
      } = edit.mix;
      // Muting and soloing are for listening, so a lock only protects level and pan.
      if (gain !== track.gain || trimDb !== track.trimDb || pan !== track.pan)
        requireEditableTrack(source, track.id);
      return validateProject({
        ...revised,
        tracks: source.tracks.map((item) =>
          item.id === track.id ? { ...track, gain, trimDb, pan, muted, solo } : item,
        ),
      });
    }
    case 'add-pattern':
      if (edit.pattern.trackId === undefined) throw new Error('A new pattern needs a track');
      requireEditableTrack(source, edit.pattern.trackId);
      return validateProject({ ...revised, patterns: [...source.patterns, edit.pattern] });
    case 'delete-pattern': {
      const pattern = source.patterns.find(({ id }) => id === edit.patternId);
      if (!pattern) throw new Error('Unknown pattern');
      if (pattern.notes.some(({ locked }) => locked))
        throw new Error('The pattern contains locked notes');
      for (const track of patternTracks(source, pattern)) requireEditableTrack(source, track);
      return validateProject({
        ...revised,
        ...removePattern(source, pattern),
      });
    }
    case 'set-pattern-length': {
      const pattern = source.patterns.find(({ id }) => id === edit.patternId);
      if (!pattern) throw new Error('Unknown pattern');
      for (const track of patternTracks(source, pattern)) requireEditableTrack(source, track);
      if (
        pattern.notes.some(
          (note) => note.locked && note.startTick + note.durationTicks > edit.lengthTicks,
        )
      )
        throw new Error('A shorter pattern would cut a locked note.');
      return validateProject({
        ...revised,
        ...resizePattern(source, pattern, edit.lengthTicks, edit.restored),
      });
    }
    case 'place-pattern': {
      requireEditableTrack(source, edit.trackId);
      const { startTick } = edit;
      if (startTick < 0 || startTick >= source.durationTicks || startTick % (source.ppq * 4))
        throw new Error('Patterns start at a bar of the song');
      if (edit.pattern && edit.pattern.id !== edit.patternId)
        throw new Error('The placement must refer to the new pattern');
      const patterns = [
        ...bankedPatterns(source, edit.trackId),
        ...(edit.pattern ? [edit.pattern] : []),
      ];
      return validateProject({
        ...revised,
        patterns,
        clips: placePattern(
          { ...source, patterns },
          edit.trackId,
          startTick,
          edit.patternId,
          idAllocator(`clip-${revisionId}`, collectIds(source)),
        ),
      });
    }
    case 'repeat-pattern': {
      const clip = source.clips.find(({ id }) => id === edit.clipId);
      if (!clip) throw new Error('Unknown clip');
      requireEditableTrack(source, clip.trackId);
      if (!Number.isInteger(edit.repeats) || edit.repeats < 1)
        throw new Error('A pattern plays at least once');
      return validateProject({
        ...revised,
        patterns: bankedPatterns(source, clip.trackId),
        clips: repeatPattern(
          source,
          clip,
          edit.repeats,
          idAllocator(`clip-${revisionId}`, collectIds(source)),
        ),
      });
    }
    case 'record-midi-pass': {
      const used = collectIds(source);
      const ids = {
        pattern: idAllocator(`pattern-${revisionId}`, used),
        clip: idAllocator(`clip-${revisionId}`, used),
        note: idAllocator(`note-${revisionId}`, used),
      };
      const recorded = writeMidiRecordingPass(source, edit, (kind) => ids[kind]());
      return recorded ? validateProject({ ...revised, ...recorded }) : project;
    }
    case 'record-pattern-pass': {
      const pattern = source.patterns.find(({ id }) => id === edit.patternId);
      if (!pattern) throw new Error('Unknown pattern');
      requireEditableTrack(source, edit.trackId);
      const playing = patternTracks(source, pattern);
      if (!playing.has(edit.trackId)) throw new Error('The pattern belongs to another track');
      for (const track of playing) requireEditableTrack(source, track);
      const notes = writePatternPass(
        pattern,
        edit,
        idAllocator(`note-${revisionId}`, collectIds(source)),
      );
      if (!notes) return project;
      return validateProject({
        ...revised,
        patterns: source.patterns.map((item) => (item === pattern ? { ...item, notes } : item)),
      });
    }
    case 'replace-range': {
      const used = collectIds(source);
      const ids = {
        pattern: idAllocator(`pattern-${revisionId}`, used),
        clip: idAllocator(`clip-${revisionId}`, used),
        note: idAllocator(`note-${revisionId}`, used),
      };
      const { startTick, durationTicks, tracks, chords } = edit;
      if (new Set(tracks.map(({ trackId }) => trackId)).size !== tracks.length)
        throw new Error('A track can be replaced only once');
      if (!tracks.length && !chords) throw new Error('Invalid project edit');
      let next = source;
      for (const { trackId, notes } of tracks) {
        const range = { trackId, startTick, durationTicks };
        next = { ...next, ...replaceRange(next, range, notes, (kind) => ids[kind]()) };
      }
      if (chords)
        next = {
          ...next,
          ...replaceChords(next, edit, chords, idAllocator(`chord-${revisionId}`, used)),
        };
      return validateProject({ ...next, revisionId });
    }
    case 'set-master-gain':
      return validateProject({ ...revised, masterGain: edit.gain });
    case 'add-clip':
      requireEditableTrack(source, edit.clip.trackId);
      if (edit.pattern && edit.clip.patternId !== edit.pattern.id) {
        throw new Error('New clip must refer to the new pattern');
      }
      return validateProject({
        ...revised,
        clips: [...source.clips, edit.clip],
        patterns: edit.pattern ? [...source.patterns, edit.pattern] : source.patterns,
      });
    case 'update-clip':
    case 'delete-clip':
      return validateProject({ ...revised, clips: editPlacement(source, edit) });
    case 'add-audio-clip':
    case 'set-audio-takes':
    case 'update-audio-clip':
    case 'delete-audio-clip':
    case 'set-audio-clip-level':
      return validateProject({ ...revised, ...editAudioClips(source, edit) });
    case 'import-audio-tracks':
      return validateProject({ ...revised, ...addAudioTracks(source, edit.imports) });
    case 'edit-lyrics':
      return validateProject({
        ...revised,
        lyrics: changeLyrics(source, edit.change),
        ...(edit.sections?.length && { sections: nameSections(source, edit.sections) }),
      });
    case 'add-chord':
    case 'update-chord':
    case 'delete-chord':
      return validateProject({ ...revised, ...editHarmony(source, edit) });
    case 'set-track-lock':
      if (!source.tracks.some(({ id }) => id === edit.trackId)) throw new Error('Unknown track');
      return validateProject({
        ...revised,
        tracks: source.tracks.map((track) =>
          track.id === edit.trackId ? { ...track, locked: edit.locked } : track,
        ),
      });
    case 'edit-notes':
      return editNotes(revised, edit);
    default:
      throw new Error('Invalid project edit');
  }
}

function editNotes(source: Project, edit: Extract<ProjectChange, { type: 'edit-notes' }>): Project {
  const { revisionId } = source;
  if (
    (edit.source !== 'user' && edit.source !== 'generator') ||
    (edit.patternMode !== undefined &&
      edit.patternMode !== 'unique' &&
      edit.patternMode !== 'shared') ||
    !Array.isArray(edit.changes) ||
    !edit.changes.length
  ) {
    throw new Error('Invalid project edit');
  }
  const clip = source.clips.find(({ id }) => id === edit.clipId);
  if (!clip && edit.patternId === undefined) throw new Error('Unknown clip');
  const pattern = source.patterns.find(({ id }) => id === (clip?.patternId ?? edit.patternId));
  if (!pattern) throw new Error('Unknown pattern');
  const references = source.clips.filter(({ patternId }) => patternId === pattern.id);
  const shared = !clip || edit.patternMode === 'shared';
  const targetTracks = shared ? patternTracks(source, pattern) : new Set([clip.trackId]);
  if (source.tracks.some(({ id, locked }) => locked && targetTracks.has(id))) {
    throw new Error('Edit would affect a locked track');
  }

  const notes = new Map(pattern.notes.map((note) => [note.id, note]));
  const originalIds = new Set(notes.keys());
  const used = collectIds(source);
  const generator = edit.source === 'generator';
  for (const change of edit.changes as readonly NoteChange[]) {
    if (change.type === 'add') {
      if (used.has(change.id)) throw new Error('Duplicate note ID');
      used.add(change.id);
      notes.set(change.id, {
        ...change.fields,
        id: change.id,
        origin: generator ? 'generated' : 'user',
        locked: false,
      });
      continue;
    }
    const note = notes.get(change.noteId);
    if (!note) throw new Error('Unknown note');
    if (change.type === 'set-note-lock') {
      if (generator) throw new Error('Only users can change a note lock');
      notes.set(note.id, { ...note, locked: change.locked });
      continue;
    }
    if (note.locked || (generator && note.origin === 'user')) {
      throw new Error('Edit would affect a protected note');
    }
    if (change.type === 'delete') {
      notes.delete(note.id);
    } else if (change.type === 'update') {
      const {
        pitch = note.pitch,
        velocity = note.velocity,
        startTick = note.startTick,
        durationTicks = note.durationTicks,
        slide = note.slide,
        accent = note.accent,
        lyric = note.lyric,
      } = change.fields;
      notes.set(note.id, {
        ...note,
        pitch,
        velocity,
        startTick,
        durationTicks,
        ...(slide === undefined ? {} : { slide }),
        ...(accent === undefined ? {} : { accent }),
        // Empty words take the words of the note away.
        lyric: lyric || undefined,
        origin: generator ? 'generated' : 'user',
      });
    } else {
      throw new Error('Unknown note operation');
    }
  }

  const edited = { ...pattern, notes: [...notes.values()] };
  if (!shared && references.length > 1) {
    const newPatternId = idAllocator(`pattern-${revisionId}`, used);
    const newNoteId = idAllocator(`note-${revisionId}`, used);
    const copied = {
      ...edited,
      id: newPatternId(),
      number: undefined,
      notes: edited.notes.map((note) =>
        originalIds.has(note.id) ? { ...note, id: newNoteId() } : note,
      ),
    };
    return validateProject({
      ...source,
      revisionId,
      patterns: [...source.patterns, copied],
      clips: source.clips.map((item) =>
        item.id === clip.id ? { ...item, patternId: copied.id } : item,
      ),
    });
  }
  return validateProject({
    ...source,
    revisionId,
    patterns: source.patterns.map((item) => (item.id === pattern.id ? edited : item)),
  });
}

export interface ProjectHistory {
  readonly current: Project;
  readonly past: readonly Project[];
  readonly future: readonly Project[];
}

export function createProjectHistory(project: Project): ProjectHistory {
  return { current: validateProject(project), past: [], future: [] };
}

export function commitProjectEdit(history: ProjectHistory, edit: ProjectEdit): ProjectHistory {
  const current = applyProjectEdit(history.current, edit);
  if (current === history.current) return history;
  return {
    current,
    past: [...history.past, history.current],
    future: [],
  };
}

export function undoProjectEdit(history: ProjectHistory, expectedRevision: number): ProjectHistory {
  const revisionId = nextRevision(history.current, expectedRevision);
  const previous = history.past.at(-1);
  if (!previous) throw new Error('No project edit to undo');
  return {
    current: { ...previous, revisionId },
    past: history.past.slice(0, -1),
    future: [history.current, ...history.future],
  };
}

export function redoProjectEdit(history: ProjectHistory, expectedRevision: number): ProjectHistory {
  const revisionId = nextRevision(history.current, expectedRevision);
  const next = history.future[0];
  if (!next) throw new Error('No project edit to redo');
  return {
    current: { ...next, revisionId },
    past: [...history.past, history.current],
    future: history.future.slice(1),
  };
}
