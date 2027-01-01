import { newEffect } from '../shared/channel-effects.js';
import type { ChannelEffect, EffectType } from '../shared/channel-effects.js';
import type { ChannelTone } from '../shared/channel-tone.js';
import { audioTicks } from '../shared/clip-level.js';
import type { DrumShapes } from '../shared/drum-shapes.js';
import {
  AUDIO_PRESET_ID,
  GROUP_LANES,
  PROJECT_SCHEMA_VERSION,
  validateProject,
} from '../shared/project.js';
import type {
  AudioAsset,
  AudioClip,
  Clip,
  DrumLevels,
  HarmonyEvent,
  LaneName,
  Pattern,
  Project,
  ProjectGroup,
  ProjectNote,
  ProjectSection,
  ProjectTrack,
  TrackFilter,
} from '../shared/project.js';
import {
  DEFAULT_SENSITIVITY,
  evenSlices,
  FIRST_LOOP,
  LOOP_PPQ,
  loopPattern,
  SAMPLER_ID,
  slicesAt,
  trackLoops,
  withLoop,
} from '../shared/sampler.js';
import type { SamplerLoop } from '../shared/sampler.js';
import { roleOfName } from '../shared/section-roles.js';
import type { LyricLine } from '../shared/song-lyrics.js';
import { readSrt, srtLyrics } from '../shared/srt.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { regrouped } from '../shared/track-groups.js';

/*
 * A small notation for writing songs by hand: the example songs, and songs that are converted
 * from recordings. A song is a list of tracks, patterns of whole bars and the bars where the
 * patterns play. Everything is in integer ticks, and nothing is random, so a song builds to the
 * same project every time. `song-files.ts` reads the recordings and writes the .aeon file.
 */

export const PPQ = 480;
/** A sixteenth note, the unit that the notation counts in */
export const STEP = PPQ / 4;
export const BAR = PPQ * 4;
const STEPS = 16;

const SEMITONES: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The MIDI pitch of a note name such as `F#4` or `Bb2`. C4 is 60. */
export function pitch(name: string) {
  const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!match) throw new Error(`Unknown note ${name}`);
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return SEMITONES[match[1]] + accidental + 12 * (Number(match[3]) + 1);
}

/** A note of a pattern before it has an ID */
export interface Draft {
  /** Sixteenths from the start of the pattern */
  step: number;
  /** Ticks behind the step, for swing and for what a person played. Negative is early. */
  late?: number;
  ticks: number;
  pitch: number;
  velocity: number;
  slide?: boolean;
  accent?: boolean;
  /** What a speaking instrument says on the note */
  lyric?: string;
}

export interface LineOptions {
  /** The velocity of a note on an off-beat eighth. Notes on the beat are a little louder. */
  velocity?: number;
  /** How much of its length a note sounds: short for staccato, 1 for legato */
  gate?: number;
}

const limit = (velocity: number) => Math.min(127, Math.max(1, Math.round(velocity)));

/**
 * A line of notes, one after the other. A token is `pitch:sixteenths`, as in `G4:2`, a chord is
 * `G3+B3+D4:16` and a rest is `-:4`. After the length, `>` plays louder and `<` softer, `_` holds
 * the note for its whole length, `!` is an accent and `~` a slide to the next note. A bar line
 * `|` is for the reader only. The line has to fill its bars exactly.
 */
export function line(bars: number, text: string, options: LineOptions = {}): Draft[] {
  const { velocity = 96, gate = 0.85 } = options;
  const notes: Draft[] = [];
  let step = 0;
  for (const token of text.split(/[\s|]+/).filter(Boolean)) {
    const match = /^([A-G#b\d+-]+):(\d+)([><_!~]*)$/.exec(token);
    if (!match) throw new Error(`Unknown token ${token}`);
    const length = Number(match[2]);
    const marks = match[3];
    if (match[1] !== '-') {
      // The first beat of a bar is the loudest, then the other beats, then the eighths between.
      const place = step % STEPS === 0 ? 8 : step % 4 === 0 ? 4 : step % 2 === 0 ? 0 : -8;
      const mark = (marks.includes('>') ? 14 : 0) - (marks.includes('<') ? 14 : 0);
      const held = marks.includes('_') || marks.includes('~') ? 1 : gate;
      for (const name of match[1].split('+')) {
        notes.push({
          step,
          ticks: Math.max(30, Math.round(length * STEP * held)),
          pitch: pitch(name),
          velocity: limit(velocity + place + mark),
          ...(marks.includes('~') && { slide: true }),
          ...(marks.includes('!') && { accent: true }),
        });
      }
    }
    step += length;
  }
  if (step !== bars * STEPS)
    throw new Error(`A line of ${bars} bars has ${step} sixteenths: ${text.slice(0, 60)}`);
  return notes;
}

/**
 * Put words on a line for an instrument that speaks. A space starts the piece of the next onset,
 * a piece that ends in a hyphen goes on in the next one, `_` leaves an onset without words and
 * `+` joins words on one onset: `Hel- lo _ my+friend`. Every onset needs a piece.
 */
export function words(notes: readonly Draft[], text: string): Draft[] {
  const pieces = text.split(/\s+/).filter(Boolean);
  const onsets = [...new Set(notes.map(({ step }) => step))].sort((a, b) => a - b);
  if (pieces.length !== onsets.length)
    throw new Error(`${pieces.length} pieces of words for ${onsets.length} onsets: ${text}`);
  return notes.map((note) => {
    const piece = pieces[onsets.indexOf(note.step)];
    return piece === '_' ? note : { ...note, lyric: piece.replaceAll('+', ' ') };
  });
}

const HITS: Readonly<Record<string, number>> = { g: 46, o: 72, x: 100, X: 122 };

/**
 * Drum hits by MIDI pitch. Each row has a character for every sixteenth: `.` is a rest, `g` a
 * ghost note, `o` a soft hit, `x` a hit and `X` an accent. Spaces and bar lines are ignored.
 */
export function hits(bars: number, rows: Readonly<Record<number, string>>): Draft[] {
  const notes: Draft[] = [];
  for (const [drum, row] of Object.entries(rows)) {
    const steps = row.replace(/[\s|]/g, '');
    if (steps.length !== bars * STEPS)
      throw new Error(`Drum ${drum} has ${steps.length} sixteenths for ${bars} bars`);
    [...steps].forEach((hit, step) => {
      if (hit === '.') return;
      if (!(hit in HITS)) throw new Error(`Unknown drum hit ${hit}`);
      notes.push({ step, ticks: STEP / 2, pitch: Number(drum), velocity: HITS[hit] });
    });
  }
  return notes.sort((a, b) => a.step - b.step || a.pitch - b.pitch);
}

/** The same bars several times over, for a drum row */
export const times = (count: number, row: string) =>
  Array.from({ length: count }, () => row).join('|');

/** Drafts later by a swing: every second sixteenth moves back by a number of ticks */
export const swung = (notes: readonly Draft[], ticks: number): Draft[] =>
  notes.map((note) => (note.step % 2 ? { ...note, late: (note.late ?? 0) + ticks } : note));

export type Sound =
  | { kit: 'tr-808' | 'tr-909' | 'cr-78' | 'tr-606' | 'chip' | 'sid' | 'hex' | 'kohina' | 'gm' }
  /** A synth engine by its ID, with the controls that are turned away from the program */
  | { engine: string; program: string; values?: Readonly<Record<string, number>> }
  | { tb303: Tb303Settings };

type Settings<T> = T extends { type: infer Type }
  ? { type: Type } & Partial<Omit<T, 'id' | 'type'>>
  : never;
/** An insert without its ID. A setting that is left out is as in a new effect of the studio. */
export type Effect = Settings<ChannelEffect>;

export interface TrackOptions {
  /** The fader, from 0 to 1 */
  gain: number;
  /** Decibels from -24 to 24 in front of the effects, for a sound that is too quiet or too loud */
  trimDb?: number;
  pan?: number;
  role?: string;
  filter?: TrackFilter;
  /** Low cut, equalizer and width. `lowCutAt` gives the cutoff for a frequency. */
  tone?: ChannelTone;
  /** Inserts in their order. `sidechainTrackId` of a compressor names a track or a group. */
  effects?: readonly Effect[];
  muted?: boolean;
  solo?: boolean;
  /** Gain from 0 to 2 of single drums, by MIDI pitch */
  drumLevels?: DrumLevels;
  /**
   * Tune, length, body and fall of the kick (36), tune and length of the snare (38), and tune,
   * length and tone of the closed (42) and the open hi-hat (46)
   */
  drumShapes?: DrumShapes;
  /** The editor of a melodic track. A mono track plays one note at a time and slides. */
  editor?: 'piano' | 'mono';
}

/** The channel of a group, which its tracks play through */
export type GroupOptions = Partial<
  Pick<TrackOptions, 'gain' | 'trimDb' | 'pan' | 'filter' | 'tone' | 'effects' | 'muted' | 'solo'>
>;

/** Where a clip of a recording plays, and how */
export interface ClipOptions {
  /** The bar that it starts on, counted from 1. It can have a fraction. */
  bar: number;
  /** Seconds of the recording that are left out at the start */
  offset?: number;
  /** Seconds that play. Up to the end of the recording or of the song without it. */
  seconds?: number;
  gainDb?: number;
  /** Seconds of the fades */
  fadeIn?: number;
  fadeOut?: number;
}

/** What a loop of a slice sampler takes from a recording, and how it is cut */
export interface LoopOptions {
  /** Seconds of the recording before the loop */
  start: number;
  bars: number;
  /** Slices in a bar, or the seconds of the loop where slices start */
  slices: 4 | 8 | 16 | number[];
  /** What the studio calls the loop. The name of the recording without it. */
  name?: string;
}

/** A pattern of a transcription: whole bars with notes in ticks from their start */
export interface TranscribedPattern {
  name: string;
  bars: number;
  notes: readonly {
    tick: number;
    ticks: number;
    pitch: number;
    velocity: number;
    slide?: boolean;
    accent?: boolean;
    /** The drum of the hit, such as `kick` */
    drum?: string;
  }[];
}

/** What `npm run transcribe` writes for drums and for a line of notes */
export interface Transcription {
  patterns: readonly TranscribedPattern[];
  /** The places of the patterns, in bars counted from 1. Empty bars are left out. */
  order: readonly { bar: number; bars: number; pattern: string }[];
}

export interface PlayOptions {
  /** Only these drums, each with the pitch that it plays. The pitches of the file without it. */
  drums?: Readonly<Record<string, number>>;
  /** Only the patterns that start in these bars, both included */
  from?: number;
  to?: number;
  /** Bars that everything moves later, as when the song begins one bar before the recording */
  shift?: number;
  /** Semitones */
  transpose?: number;
  /** A factor for the velocity */
  loudness?: number;
  /** Before the names of the patterns, where a track plays more than one transcription */
  prefix?: string;
}

const QUALITIES: Readonly<Record<string, string>> = {
  '': 'major',
  m: 'minor',
  dim: 'diminished',
  aug: 'augmented',
  sus2: 'sus2',
  sus4: 'sus4',
};
/** Sevenths by the end of the chord name, as semitones above the root */
const SEVENTHS: Readonly<Record<string, readonly [quality: string, seventh: number]>> = {
  '7': ['major', 10],
  m7: ['minor', 10],
  maj7: ['major', 11],
  mmaj7: ['minor', 11],
  m7b5: ['diminished', 10],
  dim7: ['diminished', 9],
};
const INTERVALS: Readonly<Record<string, readonly number[]>> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
};

export interface SongOptions {
  id: string;
  title: string;
  bpm: number;
  /** As a chord name: `G` for G major, `Dm` for D minor */
  key: string;
  bars: number;
  masterGain?: number;
}

function chord(name: string) {
  const match = /^([A-G][#b]?)([a-z\d]*)$/.exec(name);
  const [quality, seventh] = SEVENTHS[match?.[2] ?? ''] ?? [QUALITIES[match?.[2] ?? '']];
  if (!match || !quality) throw new Error(`Unknown chord ${name}`);
  return { root: pitch(match[1] + '0') % 12, quality, seventh };
}

/** The pitches of a chord such as `Am7`, each at or up to an octave above the lowest one */
export function voicing(name: string, lowest: string | number): number[] {
  const { root, quality, seventh } = chord(name);
  const low = typeof lowest === 'number' ? lowest : pitch(lowest);
  return [...INTERVALS[quality], ...(seventh === undefined ? [] : [seventh])]
    .map((interval) => low + ((((root + interval - low) % 12) + 12) % 12))
    .sort((a, b) => a - b);
}

/** A song under construction. `project` returns it as a validated project. */
export class Song {
  private tracks: ProjectTrack[] = [];
  private readonly groups: ProjectGroup[] = [];
  private readonly patterns: Pattern[] = [];
  private readonly clips: Clip[] = [];
  private readonly sections: Omit<ProjectSection, 'chordIds'>[] = [];
  private readonly harmony: HarmonyEvent[] = [];
  private readonly audio: AudioAsset[] = [];
  private readonly audioClips: AudioClip[] = [];
  private lyrics: LyricLine[] = [];

  constructor(private readonly options: SongOptions) {}

  /** Add a track. Melodic tracks take the MIDI channels in order and leave the drum channel. */
  track(id: string, name: string, sound: Sound, options: TrackOptions) {
    const drums = 'kit' in sound;
    this.tracks.push({
      id,
      name,
      kind: 'midi',
      role: options.role ?? (drums ? 'drums' : 'instrument'),
      editor: drums ? 'drums' : 'tb303' in sound ? 'mono' : (options.editor ?? 'piano'),
      workflow: 'timeline',
      color: this.tracks.length % 12,
      presetId: drums ? sound.kit : 'tb303' in sound ? 'acid' : sound.engine,
      channel: drums ? 9 : this.freeChannel(),
      muted: options.muted ?? false,
      solo: options.solo ?? false,
      gain: options.gain,
      ...(options.trimDb !== undefined && { trimDb: options.trimDb }),
      pan: options.pan ?? 0,
      locked: false,
      ...(options.filter && { filter: options.filter }),
      ...(options.tone && { tone: options.tone }),
      ...(options.effects && { effects: inserts(id, options.effects) }),
      ...(options.drumLevels && { drumLevels: options.drumLevels }),
      ...(options.drumShapes && { drumShapes: options.drumShapes }),
      ...('tb303' in sound && { tb303: sound.tb303 }),
      ...('engine' in sound && {
        patch: { program: sound.program, values: { ...sound.values } },
      }),
    });
  }

  /** Add a track for recordings */
  audioTrack(
    id: string,
    name: string,
    options: Omit<TrackOptions, 'role' | 'drumLevels' | 'drumShapes' | 'editor'>,
  ) {
    this.tracks.push({
      id,
      name,
      kind: 'audio',
      role: 'audio',
      color: this.tracks.length % 12,
      presetId: AUDIO_PRESET_ID,
      channel: this.freeChannel(),
      muted: options.muted ?? false,
      solo: options.solo ?? false,
      gain: options.gain,
      ...(options.trimDb !== undefined && { trimDb: options.trimDb }),
      pan: options.pan ?? 0,
      locked: false,
      ...(options.filter && { filter: options.filter }),
      ...(options.tone && { tone: options.tone }),
      ...(options.effects && { effects: inserts(id, options.effects) }),
    });
  }

  /**
   * Send tracks through one channel. They move next to each other, to the first of them. A track
   * is in one group at most. The fader of the group is at 0 dB without a gain.
   */
  group(id: string, name: string, trackIds: readonly string[], options: GroupOptions = {}) {
    for (const trackId of trackIds)
      if (this.find(trackId).groupId) throw new Error(`${trackId} is in a group already`);
    const { gain = 1, pan = 0, muted = false, solo = false } = options;
    const { trimDb, filter, tone, effects } = options;
    this.groups.push({
      id,
      name,
      muted,
      solo,
      gain,
      ...(trimDb !== undefined && { trimDb }),
      pan,
      ...(filter && { filter }),
      ...(tone && { tone }),
      ...(effects && { effects: inserts(id, effects) }),
    });
    this.tracks = regrouped(this.tracks, trackIds, id);
  }

  /** Play a part of a recording on an audio track. `readRecording` makes the recording. */
  clip(trackId: string, recording: AudioAsset, options: ClipOptions) {
    if (this.find(trackId).kind !== 'audio') throw new Error(`${trackId} is no audio track`);
    if (this.tracks.some(({ id }) => id === recording.id))
      throw new Error(`Give the recording another ID than the track ${recording.id}`);
    this.keep(recording);
    const { bar, offset = 0, seconds, gainDb, fadeIn = 0, fadeOut = 0 } = options;
    const timed = { tempoMap: [{ startTick: 0, bpm: this.options.bpm }], ppq: PPQ } as const;
    const ticks = (time: number) => Math.round((time * this.options.bpm * PPQ) / 60);
    const startTick = Math.round((bar - 1) * BAR);
    const end = this.options.bars * BAR;
    const offsetFrames = Math.round(offset * recording.sampleRate);
    if (startTick < 0 || startTick >= end)
      throw new Error(`A clip of ${recording.name} at bar ${bar} is outside the song`);
    if (offsetFrames < 0 || offsetFrames >= recording.frames)
      throw new Error(`${recording.name} has no sound at ${offset} s`);
    const durationTicks = Math.min(
      end - startTick,
      audioTicks(timed, recording, recording.frames - offsetFrames),
      seconds === undefined ? Infinity : Math.max(1, ticks(seconds)),
    );
    const fadeInTicks = Math.min(durationTicks, ticks(fadeIn));
    const count = this.audioClips.filter((other) => other.trackId === trackId).length;
    this.audioClips.push({
      id: `${trackId}-clip-${count + 1}`,
      trackId,
      audioId: recording.id,
      startTick,
      durationTicks,
      offsetFrames,
      ...(gainDb && { gainDb }),
      ...(fadeInTicks && { fadeInTicks }),
      ...(fadeOut && { fadeOutTicks: Math.min(durationTicks - fadeInTicks, ticks(fadeOut)) }),
    });
  }

  /**
   * Give the slice sampler of a track a loop of whole bars from a recording, and add the pattern
   * that plays it. Slices are even steps, or start at the given seconds of the loop. A track takes
   * several loops, one after the other, and each has its own pattern. Loops can share a recording.
   * Returns the ID of the pattern, which `slices` takes for other notes on the loop.
   */
  loop(trackId: string, recording: AudioAsset, { start, bars, slices, name }: LoopOptions) {
    const track = this.find(trackId);
    if (track.presetId !== SAMPLER_ID) throw new Error(`${trackId} is no ${SAMPLER_ID} track`);
    this.keep(recording);
    const first = Math.round(start * recording.sampleRate);
    const frames = Math.round((bars * 240 * recording.sampleRate) / this.options.bpm);
    const lengthTicks = bars * 4 * LOOP_PPQ;
    const cuts = Array.isArray(slices)
      ? slicesAt(
          slices.map((seconds) => seconds * recording.sampleRate),
          frames,
          lengthTicks,
        )
      : evenSlices(frames, lengthTicks, slices);
    const sampler: SamplerLoop = {
      ...(name && { name }),
      audioId: recording.id,
      start: first,
      frames,
      lengthTicks,
      source: Array.isArray(slices) ? 'transients' : `1/${slices}`,
      sensitivity: DEFAULT_SENSITIVITY,
      slices: cuts.map((slice) => ({ ...slice, start: first + slice.start })),
    };
    const count = trackLoops(track).size;
    const loopId = count ? `${trackId}-slices${count + 1}` : FIRST_LOOP;
    this.tracks[this.tracks.indexOf(track)] = { ...track, ...withLoop(track, loopId, sampler) };
    const id = count ? `${trackId}-loop${count + 1}` : `${trackId}-loop`;
    let note = 0;
    const newId = (kind: 'pattern' | 'note') => (kind === 'pattern' ? id : `${id}-${++note}`);
    this.patterns.push(loopPattern(sampler, { ppq: PPQ }, trackId, newId, loopId));
    return id;
  }

  /** A line of the lyrics from a bar on, for a number of bars. Both can have a fraction. */
  lyric(text: string, bar: number, bars: number) {
    this.lyrics.push({
      id: `lyric-${this.lyrics.length + 1}`,
      text,
      startTick: Math.round((bar - 1) * BAR),
      durationTicks: Math.max(1, Math.round(bars * BAR)),
    });
  }

  /**
   * The lines of an SRT file that was made for a recording. `offset` is the time of bar 1 of the
   * song in that recording.
   */
  srt(text: string, offset: number) {
    const { cues, problems } = readSrt(text);
    const timed = {
      ppq: PPQ,
      tempoMap: [{ startTick: 0, bpm: this.options.bpm }],
      durationTicks: this.options.bars * BAR,
    } as const;
    let count = this.lyrics.length;
    const found = srtLyrics(timed, cues, offset, (prefix) => `${prefix}-${++count}`);
    const all = [...problems, ...found.problems];
    if (all.length)
      throw new Error(all.map(({ cue, problem }) => `Cue ${cue} ${problem}`).join('. '));
    this.lyrics.push(...found.lines);
  }

  /** Add the patterns of a transcription to a track and play them where they were heard. */
  play(trackId: string, { patterns, order }: Transcription, options: PlayOptions = {}) {
    const {
      drums,
      from = 1,
      to = Infinity,
      shift = 0,
      transpose = 0,
      loudness = 1,
      prefix = '',
    } = options;
    const added = new Map<string, string | undefined>();
    const add = (name: string) => {
      const source = patterns.find((pattern) => pattern.name === name);
      if (!source) throw new Error(`The transcription has no pattern ${name}`);
      const notes = source.notes.flatMap((note): Draft[] => {
        const sound = drums ? drums[note.drum ?? ''] : note.pitch;
        if (sound === undefined) return [];
        const step = Math.max(0, Math.round(note.tick / STEP));
        return [
          {
            step,
            late: note.tick - step * STEP,
            ticks: note.ticks,
            pitch: sound + transpose,
            velocity: limit(note.velocity * loudness),
            ...(note.slide && { slide: true }),
            ...(note.accent && { accent: true }),
          },
        ];
      });
      return notes.length ? this.pattern(trackId, prefix + name, source.bars, notes) : undefined;
    };
    let last: { id: string; bar: number; bars: number } | undefined;
    const flush = () => last && this.place(last.id, last.bar, last.bars);
    for (const { bar, bars, pattern } of order) {
      if (bar < from || bar > to) continue;
      if (!added.has(pattern)) added.set(pattern, add(pattern));
      const id = added.get(pattern);
      if (!id) continue;
      const at = bar + shift;
      if (last?.id === id && last.bar + last.bars === at) last.bars += bars;
      else {
        flush();
        last = { id, bar: at, bars };
      }
    }
    flush();
  }

  /** Add a pattern of whole bars to the bank of a track. Returns its ID. */
  pattern(trackId: string, name: string, bars: number, ...parts: (readonly Draft[])[]) {
    return this.add(trackId, name, bars, parts.flat());
  }

  /**
   * Add a pattern that plays the slices of a loop in an order of its own. `loopOf` is the pattern
   * that `loop` returned for it. Slice 1 is pitch 36. Returns the ID of the new pattern.
   */
  slices(loopOf: string, name: string, bars: number, ...parts: (readonly Draft[])[]) {
    const source = this.patterns.find(({ id }) => id === loopOf);
    if (!source?.trackId) throw new Error(`Unknown pattern ${loopOf}`);
    return this.add(source.trackId, name, bars, parts.flat(), source.loopId);
  }

  private add(
    trackId: string,
    name: string,
    bars: number,
    drafts: readonly Draft[],
    loopId?: string,
  ) {
    const track = this.find(trackId);
    const id = `${trackId}-${name}`;
    const notes = drafts
      .map(({ step, late = 0, ...note }) => ({
        ...note,
        startTick: Math.min(bars * BAR - 1, Math.max(0, Math.round(step * STEP + late))),
      }))
      .sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch)
      .map(({ startTick, ticks, ...note }, index): ProjectNote => ({
        id: `${id}-${index + 1}`,
        ...note,
        startTick,
        durationTicks: Math.max(1, Math.min(Math.round(ticks), bars * BAR - startTick)),
        origin: 'user',
        locked: false,
      }));
    this.patterns.push({
      id,
      lengthTicks: bars * BAR,
      type: track.editor === 'drums' ? 'drums' : track.editor === 'mono' ? 'mono' : 'piano',
      trackId,
      ...(loopId && { loopId }),
      notes,
    });
    return id;
  }

  /** Play a pattern from a bar, counted from 1, for a number of bars. It repeats to fill them. */
  place(patternId: string, bar: number, bars: number, transpose = 0) {
    const pattern = this.patterns.find(({ id }) => id === patternId);
    if (!pattern?.trackId) throw new Error(`Unknown pattern ${patternId}`);
    const startTick = (bar - 1) * BAR;
    const durationTicks = bars * BAR;
    const covered = this.clips.some(
      (clip) =>
        clip.trackId === pattern.trackId &&
        clip.startTick < startTick + durationTicks &&
        startTick < clip.startTick + clip.durationTicks,
    );
    if (covered) throw new Error(`${patternId} at bar ${bar} covers another pattern`);
    if (bar < 1 || bar - 1 + bars > this.options.bars)
      throw new Error(`${patternId} at bar ${bar} is outside the song`);
    const count = this.clips.filter(({ trackId }) => trackId === pattern.trackId).length;
    this.clips.push({
      id: `${pattern.trackId}-clip-${count + 1}`,
      trackId: pattern.trackId,
      patternId,
      startTick,
      durationTicks,
      repeat: durationTicks > pattern.lengthTicks,
      transpose,
    });
  }

  /** A named part of the song. Without a role, its name has to tell it, as `Verse 2` does. */
  section(
    label: string,
    role: ProjectSection['role'] | undefined,
    bar: number,
    bars: number,
    energy = 0.5,
  ) {
    const known = role ?? roleOfName(label);
    if (!known) throw new Error(`Give the section ${label} a role`);
    this.sections.push({
      id: `section-${this.sections.length + 1}`,
      label,
      role: known,
      startTick: (bar - 1) * BAR,
      durationTicks: bars * BAR,
      energy,
    });
  }

  /** The chords from a bar on, each as a name and its length in bars, such as a half */
  chords(bar: number, ...changes: (readonly [name: string, bars: number])[]) {
    let startTick = (bar - 1) * BAR;
    for (const [name, bars] of changes) {
      const { root, quality, seventh } = chord(name);
      this.harmony.push({
        id: `chord-${this.harmony.length + 1}`,
        startTick,
        durationTicks: bars * BAR,
        root,
        quality,
        extensions: seventh === undefined ? [] : [seventh],
        inversion: 0,
      });
      startTick += bars * BAR;
    }
  }

  /**
   * Points of an automation lane as a bar, which can have a fraction, and a value from 0 to 1. A
   * lane that turns a control of the instrument, such as `turso.wobbleRate`, has the values of
   * the control. A line leads from point to point, and `'hold'` after the value keeps it until the
   * next one: `song.automate('bass', 'cutoff', [1, 0.3, 'hold'], [1.25, 0.6, 'hold'])`.
   */
  automate(
    id: string,
    parameter: LaneName,
    ...points: (readonly [bar: number, value: number, shape?: 'hold'])[]
  ) {
    const lane = points.map(([bar, value, shape]) => ({
      tick: Math.round((bar - 1) * BAR),
      value,
      ...(shape === 'hold' && { hold: true as const }),
    }));
    const moved = <T extends ProjectTrack | ProjectGroup>(owner: T): T => ({
      ...owner,
      automation: { ...owner.automation, [parameter]: lane },
    });
    const group = this.groups.findIndex((group) => group.id === id);
    if (group < 0) {
      const index = this.tracks.indexOf(this.find(id));
      this.tracks[index] = moved(this.tracks[index]);
    } else if (GROUP_LANES.some((name) => name === parameter))
      this.groups[group] = moved(this.groups[group]);
    else throw new Error(`A group has no lane ${parameter}`);
  }

  project(): Project {
    const { id, title, bpm, key, bars, masterGain } = this.options;
    const { root, quality } = chord(key);
    return validateProject({
      schemaVersion: PROJECT_SCHEMA_VERSION,
      projectId: id,
      title,
      revisionId: 0,
      ppq: PPQ,
      durationTicks: bars * BAR,
      ...(masterGain !== undefined && { masterGain }),
      tempoMap: [{ startTick: 0, bpm }],
      meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
      key: { root, mode: quality === 'minor' ? 'minor' : 'major' },
      tracks: this.tracks,
      ...(this.groups.length && { groups: this.groups }),
      patterns: this.patterns,
      clips: this.clips,
      sections: this.sections.map((section) => ({
        ...section,
        chordIds: this.harmony
          .filter(
            ({ startTick, durationTicks }) =>
              startTick >= section.startTick &&
              startTick + durationTicks <= section.startTick + section.durationTicks,
          )
          .map(({ id }) => id),
      })),
      harmony: this.harmony,
      ...(this.audio.length && { audio: this.audio }),
      ...(this.audioClips.length && { audioClips: this.audioClips }),
      ...(this.lyrics.length && { lyrics: this.lyrics }),
    });
  }

  private keep(recording: AudioAsset) {
    if (!this.audio.some(({ id }) => id === recording.id)) this.audio.push(recording);
  }

  /** The MIDI channels in order without the drum channel. More than 15 tracks share them. */
  private freeChannel() {
    const melodic = this.tracks.filter(({ channel }) => channel !== 9).length % 15;
    return melodic < 9 ? melodic : melodic + 1;
  }

  private find(trackId: string) {
    const track = this.tracks.find(({ id }) => id === trackId);
    if (!track) throw new Error(`Unknown track ${trackId}`);
    return track;
  }
}

function inserts(trackId: string, effects: readonly Effect[]) {
  return effects.map((effect, index) => {
    const id = `${trackId}-fx-${index + 1}`;
    return { ...newEffect(effect.type as EffectType, id), ...effect } as ChannelEffect;
  });
}
