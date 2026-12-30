import { songSounds } from './generated-sounds.js';
import type { GeneratedSound } from './generated-sounds.js';
import { PROJECT_SCHEMA_VERSION, validateProject } from './project.js';
import type {
  Clip,
  HarmonyEvent,
  Pattern,
  Project,
  ProjectSection,
  ProjectTrack,
} from './project.js';

export const PPQ = 480;
export const BAR = PPQ * 4;
/** E1, about 41 Hz. Lower notes are lost on many speakers. */
const LOWEST_BASS_PITCH = 28;
export const GENRES = ['Progressive House', 'Melodic House & Techno', 'Trance'] as const;
export type Genre = (typeof GENRES)[number];

interface Music {
  title: string;
  genre: Genre;
  bpm: number;
  root: number;
  mode: 'major' | 'minor';
  chordDegrees: number[];
  motifDegrees: number[];
  seed: number;
}

/** A song with the four sections of the local generator */
export interface Brief extends Music {
  barsPerSection: 8 | 16 | 32;
}

export const SECTION_LENGTHS = [4, 8, 16, 32] as const;
const MAX_SECTIONS = 16;
const MAX_SONG_BARS = 256;

/** A song with its own order of sections. The role of a section decides what plays in it. */
export interface SongPlan extends Music {
  sections: { role: ProjectSection['role']; bars: (typeof SECTION_LENGTHS)[number] }[];
}

export interface Note {
  pitch: number;
  tick: number;
  duration: number;
  velocity: number;
}

export interface Track {
  id: string;
  name: string;
  channel: number;
  notes: Note[];
}

export interface Section {
  name: string;
  tick: number;
  duration: number;
}

export interface Song {
  schemaVersion: 1;
  brief: Brief | SongPlan;
  ppq: number;
  sections: Section[];
  tracks: Track[];
  duration: number;
}

export const DEFAULT_BRIEF: Brief = {
  title: 'Afterglow',
  genre: 'Progressive House',
  bpm: 124,
  root: 5,
  mode: 'minor',
  barsPerSection: 8,
  chordDegrees: [0, 5, 2, 6],
  motifDegrees: [0, 2, 4, 2, 3, 4, 6, 4],
  seed: 42,
};

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function validateMusic(b: Record<string, unknown>): Music {
  if (
    typeof b.title !== 'string' ||
    b.title.trim().length === 0 ||
    b.title.length > 100 ||
    !GENRES.includes(b.genre as Genre) ||
    !isInt(b.bpm, 100, 160) ||
    !isInt(b.root, 0, 11) ||
    (b.mode !== 'major' && b.mode !== 'minor') ||
    !isInt(b.seed, 0, 4294967295) ||
    !Array.isArray(b.chordDegrees) ||
    b.chordDegrees.length !== 4 ||
    !b.chordDegrees.every((n) => isInt(n, 0, 6)) ||
    !Array.isArray(b.motifDegrees) ||
    b.motifDegrees.length !== 8 ||
    !b.motifDegrees.every((n) => isInt(n, 0, 6))
  ) {
    throw new Error('Brief outside supported musical ranges');
  }
  return {
    title: b.title,
    genre: b.genre as Genre,
    bpm: b.bpm,
    root: b.root,
    mode: b.mode,
    chordDegrees: [...b.chordDegrees] as number[],
    motifDegrees: [...b.motifDegrees] as number[],
    seed: b.seed,
  };
}

export function validateBrief(value: unknown): Brief {
  if (!value || typeof value !== 'object') throw new Error('Invalid brief');
  const b = value as Record<string, unknown>;
  if (![8, 16, 32].includes(b.barsPerSection as number))
    throw new Error('Brief outside supported musical ranges');
  return { ...validateMusic(b), barsPerSection: b.barsPerSection as Brief['barsPerSection'] };
}

export function validateSongPlan(value: unknown): SongPlan {
  if (!value || typeof value !== 'object') throw new Error('Invalid song plan');
  const plan = value as Record<string, unknown>;
  if (!Array.isArray(plan.sections) || !plan.sections.length || plan.sections.length > MAX_SECTIONS)
    throw new Error('Invalid song sections');
  const sections = plan.sections.map((item: unknown): SongPlan['sections'][number] => {
    const { role, bars } = (item ?? {}) as Record<string, unknown>;
    const length = SECTION_LENGTHS.find((value) => value === bars);
    if (typeof role !== 'string' || !Object.hasOwn(SECTION_STYLES, role) || !length)
      throw new Error('Invalid song sections');
    return { role: role as ProjectSection['role'], bars: length };
  });
  if (sections.reduce((sum, { bars }) => sum + bars, 0) > MAX_SONG_BARS)
    throw new Error('The song is too long');
  return { ...validateMusic(plan), sections };
}

const SECTION_STYLES: Record<
  ProjectSection['role'],
  { label: string; energy: number; motifStart: number }
> = {
  intro: { label: 'Intro', energy: 0.35, motifStart: 0 },
  verse: { label: 'Verse', energy: 0.7, motifStart: 0 },
  'pre-chorus': { label: 'Pre-chorus', energy: 0.8, motifStart: 4 },
  chorus: { label: 'Chorus', energy: 1, motifStart: 2 },
  bridge: { label: 'Bridge', energy: 0.6, motifStart: 4 },
  a: { label: 'A', energy: 0.8, motifStart: 0 },
  b: { label: 'B', energy: 0.9, motifStart: 2 },
  c: { label: 'C', energy: 0.85, motifStart: 4 },
  breakdown: { label: 'Breakdown', energy: 0.3, motifStart: 0 },
  build: { label: 'Build', energy: 0.6, motifStart: 0 },
  drop: { label: 'Drop', energy: 1, motifStart: 2 },
  outro: { label: 'Outro', energy: 0.4, motifStart: 0 },
};

export interface ArrangedSection {
  role: ProjectSection['role'];
  label: string;
  bars: number;
  /** Whether the chords and the melody stop four bars before the end */
  fades: boolean;
}

/** The sections of a song in order. A section that comes back gets a number. */
export function arrangeSections(brief: Brief | SongPlan): ArrangedSection[] {
  if (!('sections' in brief)) {
    const bars = brief.barsPerSection;
    return [
      { role: 'intro', label: 'Intro', bars, fades: false },
      { role: 'a', label: 'A', bars, fades: false },
      { role: 'breakdown', label: 'Breakdown', bars, fades: false },
      { role: 'b', label: 'B / Outro', bars, fades: true },
    ];
  }
  return brief.sections.map(({ role, bars }, index, all) => {
    const { label } = SECTION_STYLES[role];
    const place = all.slice(0, index + 1).filter((item) => item.role === role).length;
    const repeated = all.filter((item) => item.role === role).length > 1;
    return { role, bars, label: repeated ? `${label} ${place}` : label, fades: role === 'outro' };
  });
}

/** What plays in a bar of a section */
function layers({ role, bars, fades }: ArrangedSection, bar: number) {
  const intro = role === 'intro';
  const calm = role === 'breakdown' || role === 'build';
  const fading = fades && bar >= bars - 4;
  return {
    kick: !calm,
    hats: role !== 'breakdown' && (!intro || bar >= 2),
    bass: !calm && (!intro || bar >= 4),
    chords: !fading && (!intro || bar >= 4),
    lead: !intro && role !== 'outro' && !fading,
    /** A calm melody plays every other note. */
    calm,
    /** The second half of a build claps on every beat. */
    rising: role === 'build' && bar >= bars / 2,
  };
}

function randomGenerator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Semitones of each degree of a key from its root */
export const SCALES: Readonly<Record<Brief['mode'], readonly number[]>> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

function degreeInScale(mode: Brief['mode'], degree: number): number {
  return SCALES[mode][degree % 7] + 12 * Math.floor(degree / 7);
}

export function compose(input: Brief | SongPlan): Song {
  const brief = 'sections' in input ? validateSongPlan(input) : validateBrief(input);
  const random = randomGenerator(brief.seed);
  const degree = (n: number) => degreeInScale(brief.mode, n);
  const arrangement = arrangeSections(brief);
  let totalBars = 0;
  const sections = arrangement.map(({ label, bars }): Section => {
    const tick = totalBars * BAR;
    totalBars += bars;
    return { name: label, tick, duration: bars * BAR };
  });
  const track = (id: string, name: string, channel: number): Track => ({
    id,
    name,
    channel,
    notes: [],
  });
  const kick = track('kick', 'Kick', 9);
  const hats = track('hats', 'Hi-hats', 9);
  const clap = track('clap', 'Clap', 9);
  const bass = track('bass', 'Bass', 0);
  const chords = track('chords', 'Chords / Pad', 1);
  const lead = track('lead', 'Lead / Arpeggio', 2);
  const tracks = [kick, hats, clap, bass, chords, lead];
  const add = (t: Track, pitch: number, tick: number, duration: number, velocity: number) => {
    t.notes.push({ pitch, tick, duration, velocity });
  };

  for (const [index, section] of arrangement.entries()) {
    const firstBar = sections[index].tick / BAR;
    for (let localBar = 0; localBar < section.bars; localBar++) {
      const bar = firstBar + localBar;
      const start = bar * BAR;
      const plays = layers(section, localBar);
      const chord = brief.chordDegrees[bar % 4];
      const lowBass = 24 + brief.root + degree(chord);
      const bassPitch = lowBass < LOWEST_BASS_PITCH ? lowBass + 12 : lowBass;
      for (let beat = 0; beat < 4; beat++) {
        const t = start + beat * PPQ;
        if (plays.kick) add(kick, 36, t, 100, 112);
        if (plays.hats) {
          add(hats, 42, t + PPQ / 2, 100, 65 + Math.floor(random() * 18));
          if (plays.rising || beat % 2 === 1) add(clap, 39, t, 120, 94);
        }
        if (plays.bass) {
          add(bass, bassPitch, t + PPQ / 2, 205, 91);
          if (brief.genre !== 'Trance' && beat % 2 === 1) {
            add(bass, bassPitch, t + (3 * PPQ) / 4, 95, 78);
            // Keep the first bass note from overlapping the second.
            bass.notes[bass.notes.length - 2].duration = 110;
          }
        }
      }
      if (plays.chords) {
        for (const interval of [0, 2, 4]) {
          add(chords, 60 + brief.root + degree(chord + interval), start, BAR - 24, 66);
        }
      }
      if (plays.lead) {
        for (let step = 0; step < 8; step++) {
          if (plays.calm && step % 2 !== 0) continue;
          const d = brief.motifDegrees[(step + SECTION_STYLES[section.role].motifStart) % 8];
          add(
            lead,
            72 + brief.root + degree(d),
            start + (step * PPQ) / 2,
            175,
            72 + Math.floor(random() * 20),
          );
        }
      }
    }
  }
  return { schemaVersion: 1, brief, ppq: PPQ, sections, tracks, duration: totalBars * BAR };
}

/** Create a versioned project from a brief or a song plan. */
export function composeProject(input: Brief | SongPlan, projectId: string): Project {
  const song = compose(input);
  const { brief } = song;
  const roles = arrangeSections(brief).map(({ role }) => role);
  const sections: ProjectSection[] = [];
  const harmony: HarmonyEvent[] = [];
  for (const [index, section] of song.sections.entries()) {
    const chordIds: string[] = [];
    const firstBar = section.tick / BAR;
    for (let bar = firstBar; bar < firstBar + section.duration / BAR; bar++) {
      const degree = brief.chordDegrees[bar % brief.chordDegrees.length];
      const root = degreeInScale(brief.mode, degree);
      const third = degreeInScale(brief.mode, degree + 2) - root;
      const fifth = degreeInScale(brief.mode, degree + 4) - root;
      const id = `chord-${bar + 1}`;
      harmony.push({
        id,
        startTick: bar * BAR,
        durationTicks: BAR,
        root: (brief.root + root) % 12,
        quality: fifth === 6 ? 'diminished' : third === 3 ? 'minor' : 'major',
        extensions: [],
        inversion: 0,
      });
      chordIds.push(id);
    }
    sections.push({
      id: `section-${index + 1}`,
      label: section.name,
      role: roles[index],
      startTick: section.tick,
      durationTicks: section.duration,
      energy: SECTION_STYLES[roles[index]].energy,
      chordIds,
    });
  }

  // The sounds come from a stream of their own, so the notes of a seed stay what they were.
  const sounds = songSounds(brief.seed);
  const soundOf = (id: string, channel: number): { presetId: string } | GeneratedSound =>
    channel === 9
      ? { presetId: sounds.kit }
      : id === 'bass'
        ? sounds.bass
        : id === 'chords'
          ? sounds.chords
          : sounds.lead;
  const patterns: Pattern[] = [];
  const clips: Clip[] = [];
  const tracks: ProjectTrack[] = song.tracks.map(({ id, name, channel, notes }) => {
    for (const section of sections) {
      const sectionEnd = section.startTick + section.durationTicks;
      const sectionNotes = notes.filter(
        ({ tick }) => tick >= section.startTick && tick < sectionEnd,
      );
      if (!sectionNotes.length) continue;
      const patternId = `pattern-${id}-${section.id}`;
      patterns.push({
        id: patternId,
        lengthTicks: section.durationTicks,
        notes: sectionNotes.map((note, index) => ({
          id: `note-${id}-${section.id}-${index + 1}`,
          startTick: note.tick - section.startTick,
          durationTicks: note.duration,
          pitch: note.pitch,
          velocity: note.velocity,
          origin: 'generated',
          locked: false,
        })),
      });
      clips.push({
        id: `clip-${id}-${section.id}`,
        trackId: id,
        patternId,
        startTick: section.startTick,
        durationTicks: section.durationTicks,
        repeat: false,
        transpose: 0,
      });
    }
    return {
      id,
      name,
      kind: 'midi',
      role: id,
      ...soundOf(id, channel),
      channel,
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
      locked: false,
    };
  });
  return validateProject({
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId,
    title: brief.title,
    revisionId: 0,
    ppq: PPQ,
    durationTicks: song.duration,
    tempoMap: [{ startTick: 0, bpm: brief.bpm }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: { root: brief.root, mode: brief.mode },
    sections,
    tracks,
    patterns,
    clips,
    harmony,
  });
}
