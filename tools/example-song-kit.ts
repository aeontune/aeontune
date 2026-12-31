import type { ChannelEffect } from '../shared/channel-effects.js';
import { PROJECT_SCHEMA_VERSION, validateProject } from '../shared/project.js';
import type {
  AutomationParameter,
  Clip,
  HarmonyEvent,
  Pattern,
  Project,
  ProjectNote,
  ProjectSection,
  ProjectTrack,
  TrackFilter,
} from '../shared/project.js';
import type { LyricLine } from '../shared/song-lyrics.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';

/*
 * A small notation for writing songs by hand, such as the example songs. A song is a list of tracks, patterns
 * of whole bars and the bars where the patterns play. Everything is in integer ticks, and
 * nothing is random, so a song builds to the same project every time.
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
  ticks: number;
  pitch: number;
  velocity: number;
  slide?: boolean;
  accent?: boolean;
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

export type Sound =
  | { kit: 'tr-808' | 'tr-909' | 'cr-78' | 'tr-606' | 'chip' | 'sid' | 'hex' | 'gm' }
  /** Any engine of `client/engines`, with the controls that are turned away from the program */
  | { engine: string; program: string; values?: Readonly<Record<string, number>> }
  | { tb303: Tb303Settings };

type Insert<T> = T extends ChannelEffect ? Omit<T, 'id' | 'bypass'> : never;

export interface TrackOptions {
  gain: number;
  pan?: number;
  role?: string;
  filter?: TrackFilter;
  /** Inserts without their IDs */
  effects?: readonly Insert<ChannelEffect>[];
}

const QUALITIES: Readonly<Record<string, string>> = {
  '': 'major',
  m: 'minor',
  dim: 'diminished',
  aug: 'augmented',
  sus2: 'sus2',
  sus4: 'sus4',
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
  const match = /^([A-G][#b]?)(m|dim|aug|sus2|sus4)?$/.exec(name);
  if (!match) throw new Error(`Unknown chord ${name}`);
  return { root: pitch(match[1] + '0') % 12, quality: QUALITIES[match[2] ?? ''] };
}

/** A song under construction. `project` returns it as a validated project. */
export class Song {
  private readonly tracks: ProjectTrack[] = [];
  private readonly patterns: Pattern[] = [];
  private readonly clips: Clip[] = [];
  private readonly sections: Omit<ProjectSection, 'chordIds'>[] = [];
  private readonly harmony: HarmonyEvent[] = [];
  private readonly lines: LyricLine[] = [];

  constructor(private readonly options: SongOptions) {}

  /** Add a track. Melodic tracks take the MIDI channels in order and leave the drum channel. */
  track(id: string, name: string, sound: Sound, options: TrackOptions) {
    const melodic = this.tracks.filter(({ channel }) => channel !== 9).length;
    const drums = 'kit' in sound;
    this.tracks.push({
      id,
      name,
      kind: 'midi',
      role: options.role ?? (drums ? 'drums' : 'instrument'),
      editor: drums ? 'drums' : 'tb303' in sound ? 'mono' : 'piano',
      workflow: 'timeline',
      color: this.tracks.length % 12,
      presetId: drums ? sound.kit : 'tb303' in sound ? 'acid' : sound.engine,
      channel: drums ? 9 : melodic < 9 ? melodic : melodic + 1,
      muted: false,
      solo: false,
      gain: options.gain,
      pan: options.pan ?? 0,
      locked: false,
      ...(options.filter && { filter: options.filter }),
      ...(options.effects && {
        effects: options.effects.map((effect, index): ChannelEffect => ({
          id: `${id}-fx-${index + 1}`,
          bypass: false,
          ...effect,
        })),
      }),
      ...('tb303' in sound && { tb303: sound.tb303 }),
      ...('engine' in sound && { patch: { program: sound.program, values: sound.values ?? {} } }),
    });
  }

  /** Add a pattern of whole bars to the bank of a track. Returns its ID. */
  pattern(trackId: string, name: string, bars: number, ...parts: Draft[][]) {
    const track = this.find(trackId);
    const id = `${trackId}-${name}`;
    const notes = parts
      .flat()
      .sort((a, b) => a.step - b.step || a.pitch - b.pitch)
      .map(({ step, ticks, ...note }, index): ProjectNote => ({
        id: `${id}-${index + 1}`,
        ...note,
        startTick: step * STEP,
        durationTicks: Math.min(ticks, bars * BAR - step * STEP),
        origin: 'user',
        locked: false,
      }));
    this.patterns.push({
      id,
      lengthTicks: bars * BAR,
      type: track.editor === 'drums' ? 'drums' : track.editor === 'mono' ? 'mono' : 'piano',
      trackId,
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

  section(label: string, role: ProjectSection['role'], bar: number, bars: number, energy: number) {
    this.sections.push({
      id: `section-${this.sections.length + 1}`,
      label,
      role,
      startTick: (bar - 1) * BAR,
      durationTicks: bars * BAR,
      energy,
    });
  }

  /** The chords from a bar on, each as a name and its length in bars, which can be a half */
  chords(bar: number, ...changes: (readonly [name: string, bars: number])[]) {
    let startTick = (bar - 1) * BAR;
    for (const [name, bars] of changes) {
      this.harmony.push({
        id: `chord-${this.harmony.length + 1}`,
        startTick,
        durationTicks: bars * BAR,
        ...chord(name),
        extensions: [],
        inversion: 0,
      });
      startTick += bars * BAR;
    }
  }

  /** A line of the lyrics that people read, from a bar on. Both can have a fraction. */
  lyric(text: string, bar: number, bars: number) {
    this.lines.push({
      id: `lyric-${this.lines.length + 1}`,
      text,
      startTick: Math.round((bar - 1) * BAR),
      durationTicks: Math.round(bars * BAR),
    });
  }

  /** Points of an automation lane as a bar, which can have a fraction, and a value from 0 to 1 */
  automate(
    trackId: string,
    parameter: AutomationParameter,
    ...points: (readonly [bar: number, value: number])[]
  ) {
    const index = this.tracks.indexOf(this.find(trackId));
    const track = this.tracks[index];
    this.tracks[index] = {
      ...track,
      automation: {
        ...track.automation,
        [parameter]: points.map(([bar, value]) => ({ tick: Math.round((bar - 1) * BAR), value })),
      },
    };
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
      ...(this.lines.length && { lyrics: this.lines }),
    });
  }

  private find(trackId: string) {
    const track = this.tracks.find(({ id }) => id === trackId);
    if (!track) throw new Error(`Unknown track ${trackId}`);
    return track;
  }
}
