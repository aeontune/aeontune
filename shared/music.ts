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

export interface Brief {
  title: string;
  genre: Genre;
  bpm: number;
  root: number;
  mode: 'major' | 'minor';
  barsPerSection: 8 | 16 | 32;
  chordDegrees: number[];
  motifDegrees: number[];
  seed: number;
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
  brief: Brief;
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

export function validateBrief(value: unknown): Brief {
  if (!value || typeof value !== 'object') throw new Error('Invalid brief');
  const b = value as Record<string, unknown>;
  if (
    typeof b.title !== 'string' ||
    b.title.trim().length === 0 ||
    b.title.length > 100 ||
    !GENRES.includes(b.genre as Genre) ||
    !isInt(b.bpm, 100, 160) ||
    !isInt(b.root, 0, 11) ||
    (b.mode !== 'major' && b.mode !== 'minor') ||
    ![8, 16, 32].includes(b.barsPerSection as number) ||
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
    barsPerSection: b.barsPerSection as Brief['barsPerSection'],
    chordDegrees: [...b.chordDegrees] as number[],
    motifDegrees: [...b.motifDegrees] as number[],
    seed: b.seed,
  };
}

function randomGenerator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

function degreeInScale(mode: Brief['mode'], degree: number): number {
  return SCALES[mode][degree % 7] + 12 * Math.floor(degree / 7);
}

export function compose(input: Brief): Song {
  const brief = validateBrief(input);
  const random = randomGenerator(brief.seed);
  const degree = (n: number) => degreeInScale(brief.mode, n);
  const sections: Section[] = ['Intro', 'A', 'Breakdown', 'B / Outro'].map((name, i) => ({
    name,
    tick: i * brief.barsPerSection * BAR,
    duration: brief.barsPerSection * BAR,
  }));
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

  const totalBars = brief.barsPerSection * sections.length;
  for (let bar = 0; bar < totalBars; bar++) {
    const start = bar * BAR;
    const section = Math.floor(bar / brief.barsPerSection);
    const localBar = bar % brief.barsPerSection;
    const chord = brief.chordDegrees[bar % 4];
    const lowBass = 24 + brief.root + degree(chord);
    const bassPitch = lowBass < LOWEST_BASS_PITCH ? lowBass + 12 : lowBass;
    const breakdown = section === 2;
    const outro = section === 3 && localBar >= brief.barsPerSection - 4;
    for (let beat = 0; beat < 4; beat++) {
      const t = start + beat * PPQ;
      if (!breakdown) {
        add(kick, 36, t, 100, 112);
        if (section !== 0 || localBar >= 2) {
          add(hats, 42, t + PPQ / 2, 100, 65 + Math.floor(random() * 18));
          if (beat % 2 === 1) add(clap, 39, t, 120, 94);
        }
        if (section !== 0 || localBar >= 4) {
          add(bass, bassPitch, t + PPQ / 2, 205, 91);
          if (brief.genre !== 'Trance' && beat % 2 === 1) {
            add(bass, bassPitch, t + (3 * PPQ) / 4, 95, 78);
            // Keep the first bass note from overlapping the second.
            bass.notes[bass.notes.length - 2].duration = 110;
          }
        }
      }
    }
    if (!outro && (section !== 0 || localBar >= 4)) {
      for (const interval of [0, 2, 4]) {
        add(chords, 60 + brief.root + degree(chord + interval), start, BAR - 24, 66);
      }
    }
    if (section > 0 && !outro) {
      for (let step = 0; step < 8; step++) {
        if (breakdown && step % 2 !== 0) continue;
        const d = brief.motifDegrees[(step + (section === 3 ? 2 : 0)) % 8];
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
  return { schemaVersion: 1, brief, ppq: PPQ, sections, tracks, duration: totalBars * BAR };
}

/** Create a versioned project from the realized Foundation arrangement. */
export function composeProject(input: Brief, projectId: string): Project {
  const song = compose(input);
  const { brief } = song;
  const roles = ['intro', 'a', 'breakdown', 'b'] as const;
  const energy = [0.35, 0.8, 0.3, 0.9];
  const sections: ProjectSection[] = [];
  const harmony: HarmonyEvent[] = [];
  for (const [index, section] of song.sections.entries()) {
    const chordIds: string[] = [];
    const firstBar = section.tick / BAR;
    for (let bar = firstBar; bar < firstBar + brief.barsPerSection; bar++) {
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
      energy: energy[index],
      chordIds,
    });
  }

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
      presetId: null,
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
