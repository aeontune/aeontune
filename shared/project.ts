import { monophonic } from './articulation.js';
import { compiledLevel, MAX_CLIP_GAIN_DB, MIN_CLIP_GAIN_DB } from './clip-level.js';
import {
  EFFECT_SETTINGS,
  EFFECT_TYPES,
  MAX_CHANNEL_EFFECTS,
  sidechainsResolve,
} from './channel-effects.js';
import { VOCAL_SCALE_IDS } from './vocal.js';
import type { ChannelEffect } from './channel-effects.js';
import { EQ_BANDS, isBell, LOW_CUT_SLOPES, TONE_LIMITS } from './channel-tone.js';
import type { ChannelTone, EqBand } from './channel-tone.js';
import { DRUM_SETTINGS, SHAPED_DRUMS, turnedShapes } from './drum-shapes.js';
import type { DrumShape, DrumShapes } from './drum-shapes.js';
import { replacedSound } from './replaced-sounds.js';
import { TB303_WAVES } from './tb303-settings.js';
import type { Tb303Settings } from './tb303-settings.js';
import { MAX_PATCH_VALUES } from './instrument-patch.js';
import type { InstrumentPatch } from './instrument-patch.js';
import {
  LOOP_PPQ,
  MAX_LOOP_BEATS,
  MAX_LOOPS,
  MAX_SLICE_LEVEL,
  MAX_SLICES,
  patternLoop,
  SAMPLER_ID,
  SLICE_PITCH_RANGE,
  SLICE_SOURCES,
  trackLoops,
} from './sampler.js';
import type { FurtherLoop, SamplerLoop, SamplerSlice } from './sampler.js';
import { validateLyrics } from './song-lyrics.js';
import { groupsStandTogether, sidechainCircle } from './track-groups.js';
import type { LyricLine } from './song-lyrics.js';

export const PROJECT_SCHEMA_VERSION = 2;
const MAX_TICK = 0x0fffffff;
const MAX_EVENTS = 200_000;
/** Characters in the words of one note */
export const MAX_LYRIC_LENGTH = 200;

export interface ProjectNote {
  readonly id: string;
  readonly pitch: number;
  readonly velocity: number;
  readonly slide?: boolean;
  readonly accent?: boolean;
  /**
   * What a speaking instrument says on the note: a syllable, a word or several words. A piece
   * that ends in a hyphen is part of a word that the next note with words carries on.
   */
  readonly lyric?: string;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly origin: 'user' | 'generated';
  readonly locked: boolean;
}

export const PATTERN_TYPES = ['drums', 'mono', 'piano'] as const;
export type PatternType = (typeof PATTERN_TYPES)[number];
export const TRACK_EDITORS = ['drums', 'piano', 'mono', 'chords'] as const;
export type TrackEditor = (typeof TRACK_EDITORS)[number];
export const AUTOMATION_PARAMETERS = [
  'cutoff',
  'resonance',
  'velocity',
  'envMod',
  'decay',
  'accent',
  'volume',
  'pan',
  'lowCut',
] as const;
export type AutomationParameter = (typeof AUTOMATION_PARAMETERS)[number];
/** Lanes that move the fader and the pan of a channel */
export type MixParameter = 'volume' | 'pan';
/** Lanes that move a control of the sound. The velocity lane scales the notes instead. */
export type ControlParameter = Exclude<AutomationParameter, 'velocity' | 'lowCut' | MixParameter>;
/**
 * A lane that turns a control of a synth engine: the ID of the engine and of the control, such as
 * `turso.wobble`. Its values are those of the control, as in the patch of the track. The engines
 * say which controls have one, so the shared code knows only the form of the name.
 */
export type ControlLane = `${string}.${string}`;
export type LaneName = AutomationParameter | ControlLane;
/**
 * The lanes of the channel filter on a track whose `cutoff` and `resonance` belong to its sound. No
 * engine has the ID `channel`.
 */
export const CHANNEL_FILTER_LANES = {
  cutoff: 'channel.cutoff',
  resonance: 'channel.resonance',
} as const;
type FilterParameter = keyof typeof CHANNEL_FILTER_LANES;
const PLAIN_FILTER_LANES = { cutoff: 'cutoff', resonance: 'resonance' } as const;
const isChannelLane = (name: LaneName) =>
  Object.values<LaneName>(CHANNEL_FILTER_LANES).includes(name);
const CONTROL_LANE = /^[a-z0-9]+(-[a-z0-9]+)*\.[A-Za-z][A-Za-z0-9]{0,31}$/;
export const isControlLane = (name: string): name is ControlLane => CONTROL_LANE.test(name);
/** Lanes with a dot in their name that a track can keep, those of its earlier sounds included */
const MAX_CONTROL_LANES = 64;
/** Points of a lane. Safari takes the longer for each point the more there are (ADR 0032). */
export const MAX_LANE_POINTS = 4096;
/** Lanes of every track: the fader, the pan, the low cut, the filter and the velocity of the notes */
const TRACK_PARAMETERS: readonly AutomationParameter[] = [
  'volume',
  'pan',
  'lowCut',
  'cutoff',
  'resonance',
  'velocity',
];
/**
 * Sounds whose lanes turn the knobs of their own filter in place of the channel filter: the
 * Hiisi, and the engines that list `lanes`.
 */
const OWN_LANES: Readonly<Record<string, readonly ControlParameter[]>> = {
  acid: ['cutoff', 'resonance', 'envMod', 'decay', 'accent'],
  turso: ['cutoff', 'resonance', 'envMod', 'decay', 'accent'],
};

/** The lanes that turn the knobs of the sound itself, if its filter is its own */
export const ownLanes = ({ presetId }: { presetId: string | null }) =>
  presetId !== null && Object.hasOwn(OWN_LANES, presetId) ? OWN_LANES[presetId] : undefined;

/** The lanes that the sound of a track plays. A track keeps its other lanes without playing them. */
export function automationParameters(track: { presetId: string | null }): readonly LaneName[] {
  const own = ownLanes(track);
  return own
    ? ['volume', 'pan', 'lowCut', ...Object.values(CHANNEL_FILTER_LANES), ...own, 'velocity']
    : TRACK_PARAMETERS;
}

/** The lanes that move the channel filter of a track or, without a sound, of a group */
export const filterLanes = (sound?: {
  presetId: string | null;
}): Readonly<Record<FilterParameter, LaneName>> =>
  sound && ownLanes(sound) ? CHANNEL_FILTER_LANES : PLAIN_FILTER_LANES;

/**
 * The filter that a track plays through. The lanes of a channel filter beside the filter of the
 * sound are heard also where nobody has switched that filter on, as those of a group are.
 */
export function trackFilter({
  presetId,
  filter,
  automation,
}: Pick<ProjectTrack, 'presetId' | 'filter' | 'automation'>): TrackFilter | undefined {
  const moved = Object.values(CHANNEL_FILTER_LANES).some((lane) => automation?.[lane]?.length);
  return filter ?? (moved && ownLanes({ presetId }) ? OPEN_TRACK_FILTER : undefined);
}

/** Lanes of a group: its fader, its pan, its low cut and its filter */
export const GROUP_LANES = ['volume', 'pan', 'lowCut', 'cutoff', 'resonance'] as const;
export type GroupLane = (typeof GROUP_LANES)[number];

/** Bass lines that are written in steps: an empty track of notes opens the step sequencer. */
export const playsInSteps = (presetId: string | null | undefined) =>
  presetId === 'acid' || presetId === 'turso';

export interface AutomationPoint {
  readonly tick: number;
  /**
   * From 0 to 1. A volume is the gain of the fader, and a pan goes from left at 0 to right at 1.
   * In a `ControlLane` of an engine it is a value of the control.
   */
  readonly value: number;
  /** The value stays until the next point and jumps there. A line leads to the next one without it. */
  readonly hold?: true;
}
export type TrackAutomation = Partial<Record<LaneName, readonly AutomationPoint[]>>;

const FILTER_MODES = ['lowpass', 'highpass'] as const;
export interface TrackFilter {
  readonly enabled: boolean;
  readonly mode: (typeof FILTER_MODES)[number];
  readonly cutoff: number;
  readonly resonance: number;
}

export const DEFAULT_TRACK_FILTER: TrackFilter = {
  enabled: false,
  mode: 'lowpass',
  cutoff: 1,
  resonance: 0,
};

const OPEN_TRACK_FILTER: TrackFilter = { ...DEFAULT_TRACK_FILTER, enabled: true };

/** How the studio arranges a track. Both workflows edit the same patterns and clips. */
export const WORKFLOWS = ['pattern', 'timeline'] as const;
export type Workflow = (typeof WORKFLOWS)[number];

export const DEFAULT_MASTER_GAIN = 0.7;

export interface Pattern {
  readonly id: string;
  readonly lengthTicks: number;
  /** Kept when a pattern before it is deleted. Others count from their place in the bank. */
  readonly number?: number;
  readonly type?: PatternType;
  /** The track whose pattern bank keeps this pattern while it is not placed */
  readonly trackId?: string;
  /** The loop of a slice sampler that the notes play. The first loop of the track without it. */
  readonly loopId?: string;
  readonly notes: readonly ProjectNote[];
}

export interface Clip {
  readonly id: string;
  readonly trackId: string;
  readonly patternId: string;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly repeat: boolean;
  readonly transpose: number;
}

/** The sound that an audio track names in place of an instrument */
export const AUDIO_PRESET_ID = 'audio';
export const MAX_AUDIO_ASSETS = 256;
export const MAX_AUDIO_CLIPS = 4096;
export const MAX_AUDIO_PEAKS = 512;
/** Three hours at 192 kHz */
const MAX_AUDIO_FRAMES = 3 * 60 * 60 * 192_000;

const MEGABYTE = 1024 * 1024;
/** The most bytes of a sound by its format. Takes are WAV files, and longer than imports. */
export const MAX_SOUND_BYTES = {
  wav: 256 * MEGABYTE,
  mp3: 64 * MEGABYTE,
  rx2: 64 * MEGABYTE,
  rex: 64 * MEGABYTE,
  rcy: 64 * MEGABYTE,
} as const;
export type SoundFormat = keyof typeof MAX_SOUND_BYTES;
const SOUND_FORMATS = Object.keys(MAX_SOUND_BYTES) as SoundFormat[];

/** The file of a recording, as it was imported or recorded */
export interface SoundFile {
  /** The SHA-256 of its bytes in hexadecimal, which is what it is found by */
  readonly sha256: string;
  readonly bytes: number;
  readonly format: SoundFormat;
}

/**
 * A recording. The project knows its name, its size, its file and a coarse outline of it. The
 * bytes of the file are beside the project, in the browser and in an .aeon file.
 */
export interface AudioAsset {
  readonly id: string;
  readonly name: string;
  readonly file: SoundFile;
  /** Length in sample frames at `sampleRate` */
  readonly frames: number;
  readonly sampleRate: number;
  readonly channels: number;
  /** The loudest sample of each slice of the recording, 0 to 255, for where the sound is away */
  readonly peaks: readonly number[];
}

/** A part of a recording on an audio track. It plays at the speed that it was recorded at. */
export interface AudioClip {
  readonly id: string;
  readonly trackId: string;
  readonly audioId: string;
  readonly startTick: number;
  readonly durationTicks: number;
  /** Track-local group for recordings made over the same range. */
  readonly takeGroupId?: string;
  /** Whether this take plays. Omitted means enabled. */
  readonly takeEnabled?: boolean;
  /** Frames of the recording that the clip leaves out at its start */
  readonly offsetFrames: number;
  /** Decibels that the clip is louder or softer than its recording. 0 is left out. */
  readonly gainDb?: number;
  /** Ticks from its start in which it fades in, and up to its end in which it fades out */
  readonly fadeInTicks?: number;
  readonly fadeOutTicks?: number;
}

/** Gain of the sounds of a drum machine by MIDI pitch. A sound without one plays at 1. */
export type DrumLevels = Readonly<Record<string, number>>;
export const MAX_DRUM_LEVEL = 2;

/** Decibels that the trim of a track or a group can take away and add */
export const MIN_TRIM_DB = -24;
export const MAX_TRIM_DB = 24;

/** Tracks refer to a color of the studio by its number, from 0. */
export const TRACK_COLOR_COUNT = 12;

export interface ProjectTrack {
  readonly id: string;
  readonly name: string;
  /** A MIDI track plays notes with an instrument. An audio track plays recordings. */
  readonly kind: 'midi' | 'audio';
  readonly role: string;
  readonly editor?: TrackEditor;
  /** Tracks without it use the timeline. */
  readonly workflow?: Workflow;
  readonly automation?: TrackAutomation;
  readonly filter?: TrackFilter;
  /** Low cut, equalizer and width of the channel */
  readonly tone?: ChannelTone;
  readonly drumLevels?: DrumLevels;
  /** Tune, length, body and fall of the kick and the snare of a drum machine */
  readonly drumShapes?: DrumShapes;
  readonly effects?: readonly ChannelEffect[];
  /** Knobs of the Hiisi sound */
  readonly tb303?: Tb303Settings;
  /** Program and controls of a synth engine, for tracks whose sound is one */
  readonly patch?: InstrumentPatch;
  /** The sliced loop of a slice sampler, which plays a recording of the project */
  readonly sampler?: SamplerLoop;
  /** The loops of a slice sampler beside its first one, for patterns that name them */
  readonly moreLoops?: readonly FurtherLoop[];
  /** Tracks without it get a color from their place in the project. */
  readonly color?: number;
  readonly presetId: string | null;
  readonly channel: number;
  readonly muted: boolean;
  readonly solo: boolean;
  /** The fader, from 0 to 1 */
  readonly gain: number;
  /** Decibels in front of the effects and the fader. Without it the sound comes as it is. */
  readonly trimDb?: number;
  readonly pan: number;
  readonly locked: boolean;
  /** The group whose channel the track plays through. Without it, it plays into the master. */
  readonly groupId?: string;
}

/**
 * Several tracks behind one channel, such as the parts of a bass or the layers of a drum kit. The
 * tracks name it, and keep channels of their own in front of it. Its lanes come on top of theirs.
 */
export interface ProjectGroup {
  readonly id: string;
  readonly name: string;
  readonly muted: boolean;
  readonly solo: boolean;
  readonly gain: number;
  /** As of a track, for the sum of the tracks */
  readonly trimDb?: number;
  readonly pan: number;
  readonly automation?: Partial<Record<GroupLane, readonly AutomationPoint[]>>;
  readonly filter?: TrackFilter;
  readonly tone?: ChannelTone;
  readonly effects?: readonly ChannelEffect[];
}
export const MAX_GROUPS = 64;

/** What a section is in the song: a part of a song with words, or a part of a dance track */
export const SECTION_ROLES = [
  'intro',
  'verse',
  'pre-chorus',
  'chorus',
  'bridge',
  'a',
  'b',
  'c',
  'breakdown',
  'build',
  'drop',
  'outro',
] as const;

export interface ProjectSection {
  readonly id: string;
  readonly label: string;
  readonly manualDuration?: boolean;
  readonly role: (typeof SECTION_ROLES)[number];
  readonly startTick: number;
  readonly durationTicks: number;
  readonly energy: number;
  readonly chordIds: readonly string[];
}

export interface HarmonyEvent {
  readonly id: string;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly root: number;
  readonly quality: string;
  readonly extensions: readonly number[];
  readonly inversion: number;
}

export interface Project {
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly projectId: string;
  readonly title: string;
  readonly revisionId: number;
  readonly ppq: 480 | 960;
  readonly durationTicks: number;
  readonly songEndTick?: number;
  /** Output level. Projects without it play at DEFAULT_MASTER_GAIN. */
  readonly masterGain?: number;
  readonly tempoMap: readonly [{ startTick: 0; bpm: number }];
  readonly meterMap: readonly [{ startTick: 0; numerator: 4; denominator: 4 }];
  readonly key: { readonly root: number; readonly mode: 'major' | 'minor' };
  readonly sections: readonly ProjectSection[];
  readonly tracks: readonly ProjectTrack[];
  /** The groups that tracks play through. Projects without leave them out. */
  readonly groups?: readonly ProjectGroup[];
  readonly patterns: readonly Pattern[];
  readonly clips: readonly Clip[];
  readonly harmony: readonly HarmonyEvent[];
  /** The recordings that the audio clips and the samplers play. Projects without leave it out. */
  readonly audio?: readonly AudioAsset[];
  readonly audioClips?: readonly AudioClip[];
  /** The lyrics of the song in the order they are sung. Projects without leave them out. */
  readonly lyrics?: readonly LyricLine[];
}

/** A clip of an audio track as playback gets it */
export interface CompiledAudioClip {
  id: string;
  audioId: string;
  tick: number;
  duration: number;
  /** Seconds into the recording where the clip starts */
  offset: number;
  /** Gain as a factor. A clip without one plays at 1. */
  gain?: number;
  /** Ticks of the fades */
  fadeIn?: number;
  fadeOut?: number;
  /** Ticks from the start of the clip to the end of its fade-out, also where the song ends before */
  fadeEnd?: number;
}

export interface CompiledArrangement {
  title: string;
  bpm: number;
  ppq: number;
  duration: number;
  sections: { id: string; name: string; tick: number; duration: number }[];
  tracks: {
    id: string;
    name: string;
    channel: number;
    /** The clips of an audio track, which has no notes. MIDI export leaves the track out. */
    audio?: CompiledAudioClip[];
    notes: {
      pitch: number;
      tick: number;
      duration: number;
      velocity: number;
      slideFrom?: number;
      slide?: boolean;
      /** The words of the note, for an instrument that speaks */
      lyric?: string;
      /** The loop of a slice sampler that the note plays, unless it is the first one */
      loop?: string;
    }[];
  }[];
}

function invalid(field: string): never {
  throw new Error(`Invalid project ${field}`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function list(value: unknown, field: string, maximum = MAX_EVENTS): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) invalid(field);
  return Array.from(value);
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length > 100 || !value.trim()) invalid(field);
  return value;
}

/** The words of a note: printable text on one line */
function lyric(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_LYRIC_LENGTH ||
    !value.trim() ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
  )
    invalid('note lyric');
  return value;
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(value)) invalid('ID');
  return value;
}

function number(value: unknown, min: number, max: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    invalid(field);
  }
  return value;
}

function int(value: unknown, min: number, max: number, field: string): number {
  const parsed = number(value, min, max, field);
  if (!Number.isInteger(parsed)) invalid(field);
  return parsed;
}

function boolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') invalid(field);
  return value;
}

function option<T extends string | number>(value: unknown, options: readonly T[], field: string) {
  const selected = options.find((item) => item === value);
  if (selected === undefined) invalid(field);
  return selected;
}

function span(value: Record<string, unknown>, end: number, field: string) {
  const startTick = int(value.startTick, 0, end - 1, `${field} start`);
  const durationTicks = int(value.durationTicks, 1, end - startTick, `${field} duration`);
  return { startTick, durationTicks };
}

/** The gain and fades of an audio clip. What changes nothing is left out. */
function validateClipLevel(clip: Record<string, unknown>, durationTicks: number) {
  const fade = (value: unknown) =>
    value === undefined ? 0 : int(value, 0, durationTicks, 'audio clip fade');
  const gainDb =
    clip.gainDb === undefined
      ? 0
      : number(clip.gainDb, MIN_CLIP_GAIN_DB, MAX_CLIP_GAIN_DB, 'audio clip gain');
  const fadeInTicks = fade(clip.fadeInTicks);
  const fadeOutTicks = fade(clip.fadeOutTicks);
  if (fadeInTicks + fadeOutTicks > durationTicks) invalid('audio clip fades');
  return {
    ...(gainDb ? { gainDb } : {}),
    ...(fadeInTicks ? { fadeInTicks } : {}),
    ...(fadeOutTicks ? { fadeOutTicks } : {}),
  };
}

function timeOrder<T extends { startTick: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.startTick - b.startTick);
}

function validateEffects(value: unknown, entityId: (value: unknown) => string): ChannelEffect[] {
  return list(value, 'channel effects', MAX_CHANNEL_EFFECTS).map((value) => {
    const effect = record(value, 'channel effect');
    const type = option(effect.type, EFFECT_TYPES, 'effect type');
    const setting = (key: keyof typeof EFFECT_SETTINGS) => {
      const { min, max, label } = EFFECT_SETTINGS[key];
      return int(effect[key], min, max, label);
    };
    const base = {
      id: entityId(effect.id),
      bypass: boolean(effect.bypass, 'effect bypass'),
      mix: setting('mix'),
    };
    switch (type) {
      case 'delay':
        return { ...base, type, timeMs: setting('timeMs'), feedback: setting('feedback') };
      case 'overdrive':
        return { ...base, type, driveDb: setting('driveDb') };
      case 'reverb':
        return {
          ...base,
          type,
          decayMs: setting('decayMs'),
          damping: setting('damping'),
          preDelayMs: setting('preDelayMs'),
        };
      case 'compressor':
        return {
          ...base,
          type,
          thresholdDb: setting('thresholdDb'),
          ratio: setting('ratio'),
          attackMs: setting('attackMs'),
          releaseMs: setting('releaseMs'),
          makeupDb: setting('makeupDb'),
          ...(effect.sidechainTrackId === undefined
            ? {}
            : { sidechainTrackId: id(effect.sidechainTrackId) }),
        };
      case 'vocal':
        return {
          ...base,
          type,
          root: int(effect.root, 0, 11, 'vocal key'),
          scale: option(effect.scale, VOCAL_SCALE_IDS, 'vocal scale'),
          tune: setting('tune'),
          speedMs: setting('speedMs'),
          deEss: setting('deEss'),
          compress: setting('compress'),
          double: setting('double'),
        };
    }
  });
}

function validateDrumLevels(value: unknown): DrumLevels {
  return Object.fromEntries(
    Object.entries(record(value, 'drum volumes')).map(([pitch, level]) => {
      if (String(int(Number(pitch), 0, 127, 'drum volume pitch')) !== pitch)
        invalid('drum volume pitch');
      return [pitch, number(level, 0, MAX_DRUM_LEVEL, 'drum volume')];
    }),
  );
}

function validateDrumShapes(value: unknown): DrumShapes {
  return turnedShapes(
    Object.fromEntries(
      Object.entries(record(value, 'drum shapes')).map(([pitch, entry]) => {
        if (!Object.hasOwn(SHAPED_DRUMS, pitch)) invalid('drum shape pitch');
        const shape = Object.entries(record(entry, 'drum shape')).map(([name, amount]) => {
          const control = option(name, SHAPED_DRUMS[pitch], 'drum control');
          const { min, max } = DRUM_SETTINGS[control];
          return [control, number(amount, min, max, `drum ${control}`)];
        });
        return [pitch, Object.fromEntries(shape) as DrumShape];
      }),
    ),
  );
}

function validateTb303(value: unknown): Tb303Settings {
  const panel = record(value, 'Hiisi settings');
  const knob = (name: string) => number(panel[name], 0, 1, `Hiisi ${name}`);
  return {
    wave: option(panel.wave, TB303_WAVES, 'Hiisi wave'),
    tuning: number(panel.tuning, -1, 1, 'Hiisi tuning'),
    cutoff: knob('cutoff'),
    resonance: knob('resonance'),
    envMod: knob('envMod'),
    decay: knob('decay'),
    accent: knob('accent'),
  };
}

function validatePatch(value: unknown): InstrumentPatch {
  const patch = record(value, 'instrument patch');
  const values = Object.entries(record(patch.values, 'instrument controls'));
  if (values.length > MAX_PATCH_VALUES) invalid('instrument controls');
  return {
    program: id(patch.program),
    values: Object.fromEntries(
      values.map(([name, value]) => [id(name), number(value, -1e6, 1e6, 'instrument control')]),
    ),
  };
}

function validateSampler(value: unknown): SamplerLoop {
  const loop = record(value, 'sampler loop');
  const lengthTicks = int(loop.lengthTicks, 1, MAX_LOOP_BEATS * LOOP_PPQ, 'loop length');
  const slices = list(loop.slices, 'slices', MAX_SLICES).map((value): SamplerSlice => {
    const slice = record(value, 'slice');
    return {
      start: int(slice.start, 0, MAX_AUDIO_FRAMES, 'slice start'),
      frames: int(slice.frames, 1, MAX_AUDIO_FRAMES, 'slice length'),
      tick: int(slice.tick, 0, lengthTicks - 1, 'slice place'),
      ...(slice.pitch === undefined
        ? {}
        : { pitch: int(slice.pitch, -SLICE_PITCH_RANGE, SLICE_PITCH_RANGE, 'slice pitch') }),
      ...(slice.level === undefined
        ? {}
        : { level: number(slice.level, 0, MAX_SLICE_LEVEL, 'slice level') }),
      ...(slice.pan === undefined ? {} : { pan: number(slice.pan, -1, 1, 'slice pan') }),
    };
  });
  if (!slices.length) invalid('slices');
  return {
    ...(loop.name === undefined ? {} : { name: text(loop.name, 'loop name') }),
    audioId: id(loop.audioId),
    start: int(loop.start, 0, MAX_AUDIO_FRAMES, 'loop start'),
    frames: int(loop.frames, 1, MAX_AUDIO_FRAMES, 'loop frames'),
    lengthTicks,
    source: option(loop.source, SLICE_SOURCES, 'slice source'),
    sensitivity: number(loop.sensitivity, 0, 1, 'slice sensitivity'),
    slices,
  };
}

function validateSoundFile(value: unknown): SoundFile {
  const file = record(value, 'recording file');
  const format = option(file.format, SOUND_FORMATS, 'recording format');
  if (typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256))
    invalid('recording hash');
  return {
    sha256: file.sha256,
    bytes: int(file.bytes, 1, MAX_SOUND_BYTES[format], 'recording size'),
    format,
  };
}

/** The tone of a channel. Parts that are left out stay out. */
function validateTone(value: unknown): ChannelTone {
  const tone = record(value, 'channel tone');
  const within = (value: unknown, key: keyof typeof TONE_LIMITS) =>
    number(value, TONE_LIMITS[key].min, TONE_LIMITS[key].max, `channel ${key}`);
  const lowCut = tone.lowCut === undefined ? undefined : record(tone.lowCut, 'low cut');
  const bands = tone.eq === undefined ? {} : record(tone.eq, 'equalizer');
  if (Object.keys(bands).some((name) => !EQ_BANDS.some((band) => band === name)))
    invalid('equalizer band');
  const eq = Object.fromEntries(
    EQ_BANDS.flatMap((name): [string, EqBand][] => {
      if (bands[name] === undefined) return [];
      const band = record(bands[name], 'equalizer band');
      const shape = { hz: within(band.hz, 'hz'), gainDb: within(band.gainDb, 'gainDb') };
      return [[name, isBell(name) ? { ...shape, q: within(band.q, 'q') } : shape]];
    }),
  );
  return {
    ...(tone.bypass !== undefined && boolean(tone.bypass, 'tone bypass') && { bypass: true }),
    ...(lowCut && {
      lowCut: {
        cutoff: number(lowCut.cutoff, 0, 1, 'low cut'),
        slope: option(lowCut.slope, LOW_CUT_SLOPES, 'low cut slope'),
      },
    }),
    ...(Object.keys(eq).length && { eq }),
    ...(tone.width !== undefined && { width: within(tone.width, 'width') }),
    ...(tone.spread !== undefined && { spread: within(tone.spread, 'spread') }),
  };
}

function validateFilter(value: unknown): TrackFilter {
  const filter = record(value, 'channel filter');
  return {
    enabled: boolean(filter.enabled, 'filter enabled'),
    mode: option(filter.mode, FILTER_MODES, 'filter mode'),
    cutoff: number(filter.cutoff, 0, 1, 'filter cutoff'),
    resonance: number(filter.resonance, 0, 1, 'filter resonance'),
  };
}

/** The points of a lane, in the order of their ticks. `owner` is the name of its track or group. */
function validateLane(value: unknown, parameter: LaneName, durationTicks: number, owner: unknown) {
  const [least, most] =
    isControlLane(parameter) && !isChannelLane(parameter) ? [-1e6, 1e6] : [0, 1];
  let last = -1;
  if (Array.isArray(value) && value.length > MAX_LANE_POINTS)
    invalid(
      `automation: the lane ${parameter} of ${String(owner)} has ${value.length} points, and ` +
        `a lane takes up to ${MAX_LANE_POINTS}`,
    );
  return list(value, parameter).map((value): AutomationPoint => {
    const point = record(value, 'automation point');
    const tick = int(point.tick, last + 1, durationTicks - 1, 'automation tick');
    last = tick;
    return {
      tick,
      value: number(point.value, least, most, 'automation value'),
      ...(point.hold !== undefined && boolean(point.hold, 'automation hold') && { hold: true }),
    };
  });
}

/** The trim of a channel. One that changes nothing is left out. */
function validateTrim(value: unknown, field: string) {
  const trimDb = value === undefined ? 0 : number(value, MIN_TRIM_DB, MAX_TRIM_DB, field);
  return trimDb ? { trimDb } : {};
}

function validateGroup(
  value: unknown,
  entityId: (value: unknown) => string,
  durationTicks: number,
): ProjectGroup {
  const group = record(value, 'group');
  const lanes = group.automation === undefined ? {} : record(group.automation, 'group automation');
  const automation = Object.fromEntries(
    Object.keys(lanes).flatMap((name) => {
      if (lanes[name] === undefined) return [];
      // A group has no notes and no instrument, so other lanes would do nothing.
      const lane = option(name, GROUP_LANES, 'group lane');
      return [[lane, validateLane(lanes[lane], lane, durationTicks, group.name)]];
    }),
  );
  const tone = group.tone === undefined ? {} : validateTone(group.tone);
  const effects = group.effects === undefined ? [] : validateEffects(group.effects, entityId);
  return {
    id: entityId(group.id),
    name: text(group.name, 'group name'),
    muted: boolean(group.muted, 'group mute'),
    solo: boolean(group.solo, 'group solo'),
    gain: number(group.gain, 0, 1, 'group gain'),
    ...validateTrim(group.trimDb, 'group trim'),
    pan: number(group.pan, -1, 1, 'group pan'),
    ...(Object.keys(automation).length ? { automation } : {}),
    ...(group.filter === undefined ? {} : { filter: validateFilter(group.filter) }),
    ...(Object.keys(tone).length ? { tone } : {}),
    ...(effects.length ? { effects } : {}),
  };
}

/** Validate an untrusted snapshot and return only the fields supported by this schema. */
export function validateProject(value: unknown): Project {
  const input = record(value, 'snapshot');
  if (input.schemaVersion !== PROJECT_SCHEMA_VERSION) invalid('schema version');
  const projectId = id(input.projectId);
  const ids = new Set([projectId]);
  const entityId = (value: unknown) => {
    const result = id(value);
    if (ids.has(result)) invalid('duplicate ID');
    ids.add(result);
    return result;
  };
  const durationTicks = int(input.durationTicks, 1, MAX_TICK, 'duration');
  const tempo = record(list(input.tempoMap, 'tempo map', 1)[0], 'tempo');
  const meter = record(list(input.meterMap, 'meter map', 1)[0], 'meter');
  if (
    tempo.startTick !== 0 ||
    meter.startTick !== 0 ||
    meter.numerator !== 4 ||
    meter.denominator !== 4
  ) {
    invalid('tempo and meter');
  }
  const key = record(input.key, 'key');
  const tracks = list(input.tracks, 'tracks', 65_534).map((value): ProjectTrack => {
    const track = record(value, 'track');
    const presetId = track.presetId === null ? null : id(track.presetId);
    // A melodic track with a sound of the first sound set opens with the program that took
    // its place.
    const kind = option(track.kind, ['midi', 'audio'] as const, 'track kind');
    const replaced =
      track.channel === 9 || kind === 'audio' ? undefined : replacedSound(presetId, track.role);
    // An audio track names no instrument, and only an audio track names none.
    if ((kind === 'audio') !== (presetId === AUDIO_PRESET_ID)) invalid('audio track');
    if (
      kind === 'audio' &&
      (track.channel === 9 || track.workflow === 'pattern' || track.editor !== undefined)
    )
      invalid('audio track');
    // A loop belongs to the slice sampler. The sampler may still wait for its loop.
    if (track.sampler !== undefined && (presetId !== SAMPLER_ID || track.channel === 9))
      invalid('sampler track');
    const moreLoops =
      track.moreLoops === undefined
        ? []
        : list(track.moreLoops, 'sampler loops', MAX_LOOPS - 1).map((value): FurtherLoop => ({
            id: entityId(record(value, 'sampler loop').id),
            ...validateSampler(value),
          }));
    // The further loops come after a first one.
    if (moreLoops.length && track.sampler === undefined) invalid('sampler loops');
    const drumShapes = track.drumShapes === undefined ? {} : validateDrumShapes(track.drumShapes);
    const automation: TrackAutomation = {};
    const filter = track.filter === undefined ? undefined : validateFilter(track.filter);
    const tone = track.tone === undefined ? {} : validateTone(track.tone);
    const effects = track.effects === undefined ? [] : validateEffects(track.effects, entityId);
    if (track.automation !== undefined) {
      const lanes = record(track.automation, 'track automation');
      const controls = Object.keys(lanes).filter(isControlLane);
      if (controls.length > MAX_CONTROL_LANES) invalid('automation lanes');
      for (const parameter of [...AUTOMATION_PARAMETERS, ...controls]) {
        if (lanes[parameter] === undefined) continue;
        automation[parameter] = validateLane(
          lanes[parameter],
          parameter,
          durationTicks,
          track.name,
        );
      }
    }
    return {
      id: entityId(track.id),
      name: text(track.name, 'track name'),
      kind,
      role: text(track.role, 'track role'),
      ...(track.editor === undefined
        ? {}
        : { editor: option(track.editor, TRACK_EDITORS, 'track editor') }),
      ...(track.workflow === undefined
        ? {}
        : { workflow: option(track.workflow, WORKFLOWS, 'track workflow') }),
      ...(track.color === undefined
        ? {}
        : { color: int(track.color, 0, TRACK_COLOR_COUNT - 1, 'track color') }),
      presetId: replaced ? replaced.presetId : presetId,
      channel: int(track.channel, 0, 15, 'MIDI channel'),
      muted: boolean(track.muted, 'track mute'),
      solo: boolean(track.solo, 'track solo'),
      gain: number(track.gain, 0, 1, 'track gain'),
      ...validateTrim(track.trimDb, 'track trim'),
      pan: number(track.pan, -1, 1, 'track pan'),
      locked: boolean(track.locked, 'track lock'),
      ...(Object.keys(automation).length ? { automation } : {}),
      ...(effects.length ? { effects } : {}),
      ...(track.tb303 === undefined ? {} : { tb303: validateTb303(track.tb303) }),
      ...(track.patch !== undefined
        ? { patch: validatePatch(track.patch) }
        : replaced && { patch: replaced.patch }),
      ...(track.sampler === undefined ? {} : { sampler: validateSampler(track.sampler) }),
      ...(moreLoops.length ? { moreLoops } : {}),
      ...(track.drumLevels === undefined
        ? {}
        : { drumLevels: validateDrumLevels(track.drumLevels) }),
      ...(Object.keys(drumShapes).length ? { drumShapes } : {}),
      ...(Object.keys(tone).length ? { tone } : {}),
      ...(filter && { filter }),
      ...(track.groupId === undefined ? {} : { groupId: id(track.groupId) }),
    };
  });
  const groups =
    input.groups === undefined
      ? []
      : list(input.groups, 'groups', MAX_GROUPS).map((value) =>
          validateGroup(value, entityId, durationTicks),
        );
  const groupIds = new Set(groups.map(({ id }) => id));
  if (tracks.some(({ groupId }) => groupId !== undefined && !groupIds.has(groupId)))
    invalid('track group');
  if (!groupsStandTogether(tracks)) invalid('order of the tracks of a group');
  if (!sidechainsResolve([...tracks, ...groups])) invalid('sidechain track');
  if (sidechainCircle(tracks, groups)) invalid('sidechain circle through groups');
  const loopIds = new Set(tracks.flatMap(({ moreLoops }) => moreLoops?.map(({ id }) => id) ?? []));
  let storedNotes = 0;
  const patterns = list(input.patterns, 'patterns').map((value): Pattern => {
    const pattern = record(value, 'pattern');
    const lengthTicks = int(pattern.lengthTicks, 1, MAX_TICK, 'pattern length');
    const notes = list(pattern.notes, 'notes', MAX_EVENTS - storedNotes);
    storedNotes += notes.length;
    if (pattern.loopId !== undefined && !loopIds.has(id(pattern.loopId))) invalid('pattern loop');
    return {
      id: entityId(pattern.id),
      lengthTicks,
      ...(pattern.number === undefined
        ? {}
        : { number: int(pattern.number, 1, MAX_EVENTS, 'pattern number') }),
      ...(pattern.type === undefined
        ? {}
        : { type: option(pattern.type, PATTERN_TYPES, 'pattern type') }),
      ...(pattern.trackId === undefined ? {} : { trackId: id(pattern.trackId) }),
      ...(pattern.loopId === undefined ? {} : { loopId: id(pattern.loopId) }),
      notes: notes.map((value): ProjectNote => {
        const note = record(value, 'note');
        return {
          id: entityId(note.id),
          ...span(note, lengthTicks, 'note'),
          pitch: int(note.pitch, 0, 127, 'note pitch'),
          velocity: int(note.velocity, 1, 127, 'note velocity'),
          ...(note.slide === undefined ? {} : { slide: boolean(note.slide, 'note slide') }),
          ...(note.accent === undefined ? {} : { accent: boolean(note.accent, 'note accent') }),
          ...(note.lyric === undefined ? {} : { lyric: lyric(note.lyric) }),
          origin: option(note.origin, ['user', 'generated'] as const, 'note origin'),
          locked: boolean(note.locked, 'note lock'),
        };
      }),
    };
  });
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  const patternIndex = new Map(patterns.map((pattern) => [pattern.id, pattern]));
  const fits = (pattern: Pattern, trackId: string) =>
    !pattern.type || (pattern.type === 'drums') === (tracksById.get(trackId)?.channel === 9);
  for (const pattern of patterns) {
    if (pattern.trackId === undefined) continue;
    if (!tracksById.has(pattern.trackId)) invalid('pattern track');
    if (tracksById.get(pattern.trackId)!.kind === 'audio') invalid('pattern on an audio track');
    if (!fits(pattern, pattern.trackId)) invalid('pattern and track type');
  }
  let estimatedNotes = 0;
  const clips = list(input.clips, 'clips').map((value): Clip => {
    const clip = record(value, 'clip');
    const trackId = id(clip.trackId);
    const patternId = id(clip.patternId);
    const pattern = patternIndex.get(patternId);
    if (!pattern || !tracksById.has(trackId)) invalid('clip reference');
    if (tracksById.get(trackId)!.kind === 'audio') invalid('pattern on an audio track');
    if (!fits(pattern, trackId)) invalid('pattern and track type');
    const placement = span(clip, durationTicks, 'clip');
    const repeat = boolean(clip.repeat, 'clip repeat');
    const transpose = int(clip.transpose, -127, 127, 'clip transpose');
    estimatedNotes += pattern.notes.length * repetitions(placement.durationTicks, repeat, pattern);
    if (estimatedNotes > MAX_EVENTS) invalid('compiled note count');
    if (
      transpose &&
      pattern.notes.some((note) => note.pitch + transpose < 0 || note.pitch + transpose > 127)
    ) {
      invalid('transposed pitch');
    }
    return { id: entityId(clip.id), trackId, patternId, ...placement, repeat, transpose };
  });
  const harmony = list(input.harmony, 'harmony').map((value): HarmonyEvent => {
    const chord = record(value, 'chord');
    return {
      id: entityId(chord.id),
      ...span(chord, durationTicks, 'chord'),
      root: int(chord.root, 0, 11, 'chord root'),
      quality: text(chord.quality, 'chord quality'),
      extensions: list(chord.extensions, 'chord extensions', 12).map((value) =>
        int(value, 1, 127, 'chord extension'),
      ),
      inversion: int(chord.inversion, 0, 11, 'chord inversion'),
    };
  });
  const audio =
    input.audio === undefined
      ? []
      : list(input.audio, 'audio', MAX_AUDIO_ASSETS).map((value): AudioAsset => {
          const asset = record(value, 'recording');
          return {
            id: entityId(asset.id),
            name: text(asset.name, 'recording name'),
            file: validateSoundFile(asset.file),
            frames: int(asset.frames, 1, MAX_AUDIO_FRAMES, 'recording length'),
            sampleRate: int(asset.sampleRate, 3000, 768_000, 'recording sample rate'),
            channels: int(asset.channels, 1, 32, 'recording channels'),
            peaks: list(asset.peaks, 'recording outline', MAX_AUDIO_PEAKS).map((peak) =>
              int(peak, 0, 255, 'recording outline'),
            ),
          };
        });
  const audioIndex = new Map(audio.map((asset) => [asset.id, asset]));
  for (const loop of tracks.flatMap((track) => [...trackLoops(track).values()])) {
    const asset = audioIndex.get(loop.audioId);
    if (!asset) invalid('sampler recording');
    if ([loop, ...loop.slices].some(({ start, frames }) => start + frames > asset.frames))
      invalid('slice outside its recording');
  }
  const audioClips =
    input.audioClips === undefined
      ? []
      : list(input.audioClips, 'audio clips', MAX_AUDIO_CLIPS).map((value): AudioClip => {
          const clip = record(value, 'audio clip');
          const trackId = id(clip.trackId);
          const audioId = id(clip.audioId);
          const asset = audioIndex.get(audioId);
          if (!asset || tracksById.get(trackId)?.kind !== 'audio') invalid('audio clip reference');
          const place = span(clip, durationTicks, 'audio clip');
          return {
            id: entityId(clip.id),
            trackId,
            audioId,
            ...place,
            offsetFrames: int(clip.offsetFrames, 0, asset.frames - 1, 'audio clip offset'),
            ...(clip.takeGroupId === undefined ? {} : { takeGroupId: id(clip.takeGroupId) }),
            ...(clip.takeEnabled === undefined
              ? {}
              : { takeEnabled: boolean(clip.takeEnabled, 'audio take playback') }),
            ...validateClipLevel(clip, place.durationTicks),
          };
        });
  const chordIndex = new Map(harmony.map((chord) => [chord.id, chord]));
  const sections = list(input.sections, 'sections').map((value): ProjectSection => {
    const section = record(value, 'section');
    const placement = span(section, durationTicks, 'section');
    const chordIds = list(section.chordIds, 'section chord references').map(id);
    if (new Set(chordIds).size !== chordIds.length) invalid('duplicate section chord reference');
    for (const chordId of chordIds) {
      const chord = chordIndex.get(chordId);
      if (
        !chord ||
        chord.startTick < placement.startTick ||
        chord.startTick + chord.durationTicks > placement.startTick + placement.durationTicks
      ) {
        invalid('section chord reference');
      }
    }
    return {
      id: entityId(section.id),
      label: text(section.label, 'section label'),
      ...(section.manualDuration === undefined
        ? {}
        : { manualDuration: boolean(section.manualDuration, 'section duration mode') }),
      role: option(section.role, SECTION_ROLES, 'section role'),
      ...placement,
      energy: number(section.energy, 0, 1, 'section energy'),
      chordIds,
    };
  });
  const lyrics =
    input.lyrics === undefined ? [] : validateLyrics(input.lyrics, durationTicks, entityId);
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId,
    title: text(input.title, 'title'),
    revisionId: int(input.revisionId, 0, Number.MAX_SAFE_INTEGER, 'revision'),
    ppq: option(input.ppq, [480, 960] as const, 'PPQ'),
    durationTicks,
    ...(input.songEndTick === undefined
      ? {}
      : { songEndTick: int(input.songEndTick, 1, durationTicks, 'song end') }),
    ...(input.masterGain === undefined
      ? {}
      : { masterGain: number(input.masterGain, 0, 1, 'master gain') }),
    tempoMap: [{ startTick: 0, bpm: number(tempo.bpm, 20, 300, 'tempo BPM') }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: {
      root: int(key.root, 0, 11, 'key root'),
      mode: option(key.mode, ['major', 'minor'] as const, 'key mode'),
    },
    tracks,
    ...(groups.length ? { groups } : {}),
    patterns,
    clips,
    sections,
    harmony,
    ...(audio.length ? { audio } : {}),
    ...(audioClips.length ? { audioClips } : {}),
    ...(lyrics.length ? { lyrics } : {}),
  };
}

function repetitions(duration: number, repeat: boolean, pattern: Pattern) {
  return repeat ? Math.ceil(duration / pattern.lengthTicks) : 1;
}

export function serializeProject(project: Project): string {
  return JSON.stringify(validateProject(project));
}

export function parseProjectJson(json: string): Project {
  return validateProject(JSON.parse(json));
}

/** Expand clips into chronological notes. Mixer metadata is independent of MIDI export. */
export function compileProject(project: Project): CompiledArrangement {
  const source = validateProject(project);
  const end = source.songEndTick ?? source.durationTicks;
  const tracks: CompiledArrangement['tracks'] = source.tracks.map(
    ({ id, name, channel, kind }) => ({
      id,
      name,
      channel,
      ...(kind === 'audio' ? { audio: [] } : {}),
      notes: [],
    }),
  );
  const sources = new Map(source.tracks.map((track) => [track.id, track]));
  const trackIndex = new Map(tracks.map((track) => [track.id, track]));
  const patternIndex = new Map(source.patterns.map((pattern) => [pattern.id, pattern]));
  for (const clip of source.clips) {
    if (clip.startTick >= end) continue;
    const clipEnd = Math.min(end, clip.startTick + clip.durationTicks);
    const track = trackIndex.get(clip.trackId)!;
    const pattern = patternIndex.get(clip.patternId)!;
    if (!pattern.notes.length) continue;
    const loop = patternLoop(sources.get(clip.trackId)!, pattern);
    const notes: CompiledArrangement['tracks'][number]['notes'] = [];
    for (
      let repetition = 0;
      repetition < repetitions(clipEnd - clip.startTick, clip.repeat, pattern);
      repetition++
    ) {
      const offset = repetition * pattern.lengthTicks;
      for (const note of pattern.notes) {
        const relative = offset + note.startTick;
        if (clip.startTick + relative >= clipEnd) continue;
        notes.push({
          tick: clip.startTick + relative,
          duration: Math.min(note.durationTicks, clipEnd - clip.startTick - relative),
          pitch: note.pitch + clip.transpose,
          velocity: note.accent ? Math.max(115, note.velocity) : note.velocity,
          ...(note.slide ? { slide: true } : {}),
          ...(note.lyric ? { lyric: note.lyric } : {}),
          ...(loop ? { loop } : {}),
        });
      }
    }
    const rendered =
      (sources.get(track.id)!.editor ?? pattern.type) === 'mono'
        ? monophonic(
            notes.sort((a, b) => a.tick - b.tick),
            clip.startTick + clip.durationTicks,
          )
        : notes;
    for (const note of rendered) track.notes.push(note);
  }
  const recordings = new Map((source.audio ?? []).map((asset) => [asset.id, asset]));
  for (const clip of source.audioClips ?? []) {
    if (clip.takeEnabled === false || clip.startTick >= end) continue;
    const asset = recordings.get(clip.audioId)!;
    trackIndex.get(clip.trackId)!.audio!.push({
      id: clip.id,
      audioId: clip.audioId,
      tick: clip.startTick,
      duration: Math.min(clip.durationTicks, end - clip.startTick),
      offset: clip.offsetFrames / asset.sampleRate,
      ...compiledLevel(source, asset, clip),
    });
  }
  for (const track of tracks) {
    track.notes.sort((a, b) => a.tick - b.tick);
    track.audio?.sort((a, b) => a.tick - b.tick);
  }
  return {
    title: source.title,
    bpm: source.tempoMap[0].bpm,
    ppq: source.ppq,
    duration: end,
    tracks,
    sections: timeOrder(source.sections.filter((section) => section.startTick < end)).map(
      ({ id, label, startTick, durationTicks }) => ({
        id,
        name: label,
        tick: startTick,
        duration: Math.min(durationTicks, end - startTick),
      }),
    ),
  };
}
