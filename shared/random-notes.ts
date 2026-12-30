import { TRIADS } from './chords.js';
import { SCALES } from './music.js';
import type { ProjectChange } from './project-edits.js';
import type { Project } from './project.js';
import { collides, isProtected, playsMono, rangeChords, rangeNotes } from './range-edits.js';
import type { ChordFields, RangeNote, TrackRange } from './range-edits.js';
import { SAMPLER_ID } from './sampler.js';
import { seededRandom } from './seeded-random.js';

/**
 * What a track plays: a bass line on the roots of the chords, chords in a rhythm, chords that are
 * held (for pads, and for an arpeggiator to play), or a melody.
 */
export const RANDOM_PARTS = ['bass', 'chords', 'pad', 'melody'] as const;
export type RandomPart = (typeof RANDOM_PARTS)[number];

export const MAX_RANDOM_SEED = 2 ** 32 - 1;
const STEPS = 16;
/** E1. Lower notes are lost on many speakers. */
const LOWEST_BASS_PITCH = 28;
/** The melody stays between C4 and C6. */
const MELODY_LOW = 60;
const MELODY_HIGH = 84;
/** Root and fifth, for a chord quality that has no triad */
const OPEN_FIFTH = [0, 7, 12] as const;

/** Steps of a bar where the bass plays */
const BASS_RHYTHMS: readonly (readonly number[])[] = [
  [2, 6, 10, 14],
  [0, 3, 6, 8, 11, 14],
  [2, 3, 6, 7, 10, 11, 14, 15],
  [0, 2, 3, 6, 8, 10, 11, 14],
  [0, 3, 6, 10, 12, 14],
  [0, 6, 8, 14],
];
type Hits = readonly (readonly [start: number, length: number])[];
/** Start and length of held chords, in steps */
const HELD_RHYTHMS: readonly Hits[] = [
  [[0, 16]],
  [
    [0, 8],
    [8, 8],
  ],
  [
    [0, 12],
    [12, 4],
  ],
  [
    [0, 6],
    [6, 10],
  ],
];
/** Start and length of played chords, in steps */
const CHORD_RHYTHMS: readonly Hits[] = [
  ...HELD_RHYTHMS.slice(1),
  [
    [0, 3],
    [3, 3],
    [6, 2],
    [8, 3],
    [11, 3],
    [14, 2],
  ],
  [
    [2, 2],
    [6, 2],
    [10, 2],
    [14, 2],
  ],
  [
    [0, 4],
    [6, 2],
    [8, 4],
    [14, 2],
  ],
  [
    [0, 2],
    [3, 2],
    [6, 2],
    [10, 2],
    [13, 2],
  ],
  [
    [0, 6],
    [6, 4],
    [12, 4],
  ],
];

export interface RandomNotesInput {
  readonly part: RandomPart;
  /** The same seed writes the same notes. */
  readonly seed: number;
  readonly key: Project['key'];
  readonly ppq: Project['ppq'];
  /** Whole bars to write */
  readonly bars: number;
  /** The chords of the bars, with times from the first bar. A bar without one plays the key. */
  readonly chords?: readonly ChordFields[];
}

const mod = (value: number, by: number) => ((value % by) + by) % by;
/** The pitch of a pitch class that is the closest to another pitch */
const nearest = (pitchClass: number, to: number) => to + mod(pitchClass - to + 6, 12) - 6;
/** The lowest pitch of a pitch class from a pitch up */
const fromUp = (pitchClass: number, low: number) => low + mod(pitchClass - low, 12);

/**
 * Notes for whole bars of a melodic track that follow the key and the chords, with times from the
 * first bar. No note crosses a bar line, and no two notes of the same pitch overlap.
 */
export function randomNotes({
  part,
  seed,
  key,
  ppq,
  bars,
  chords = [],
}: RandomNotesInput): RangeNote[] {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_RANDOM_SEED)
    throw new Error('Invalid random seed');
  if (!Number.isInteger(bars) || bars < 1) throw new Error('Choose whole bars');
  if (!RANDOM_PARTS.includes(part)) throw new Error('Unknown part');
  const step = ppq / 4;
  const bar = step * STEPS;
  const total = bars * bar;
  const random = seededRandom(seed);
  const chance = (odds: number) => random() < odds;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const scale = SCALES[key.mode];

  /** The chord that sounds at a tick and the tick where it ends */
  function harmonyAt(tick: number) {
    const chord = chords.find(
      ({ startTick, durationTicks }) => startTick <= tick && tick < startTick + durationTicks,
    );
    if (chord) {
      return {
        root: chord.root,
        intervals: TRIADS.get(chord.quality) ?? OPEN_FIFTH,
        end: Math.min(total, chord.startTick + chord.durationTicks),
      };
    }
    const next = chords
      .filter(({ startTick }) => startTick > tick)
      .reduce((first, { startTick }) => Math.min(first, startTick), total);
    return { root: key.root, intervals: TRIADS.get(key.mode)!, end: next };
  }

  const notes: RangeNote[] = [];
  const add = (pitch: number, startTick: number, durationTicks: number, velocity: number) =>
    notes.push({
      pitch,
      startTick,
      durationTicks,
      velocity: Math.max(1, Math.min(127, velocity)),
      origin: 'generated',
      locked: false,
    });

  function bass() {
    const rhythm = pick(BASS_RHYTHMS);
    const gap = Math.floor(step / 4);
    for (let index = 0; index < bars; index++) {
      for (const [place, at] of rhythm.entries()) {
        const tick = index * bar + at * step;
        const { root, intervals } = harmonyAt(tick);
        const low = fromUp(root, LOWEST_BASS_PITCH);
        const last = place === rhythm.length - 1;
        // Mostly the root, with a jump of an octave and a fifth that leads to the next bar.
        const pitch = last && chance(0.3) ? low + intervals[2] : chance(0.15) ? low + 12 : low;
        const length = Math.min((rhythm[place + 1] ?? STEPS) - at, 2);
        add(pitch, tick, length * step - gap, (at % 4 ? 86 : 98) + between(-5, 5));
      }
    }
  }

  function chordHits(rhythms: readonly Hits[], steady: boolean) {
    const rhythm = pick(rhythms);
    const centre = pick([58, 60, 62, 64]);
    // The root below the chord gives it weight.
    const rooted = chance(0.5);
    const gap = Math.max(1, Math.floor(step / 5));
    for (let index = 0; index < bars; index++) {
      for (const [place, [at, length]] of rhythm.entries()) {
        // A played rhythm leaves a chord out now and then. The first of a bar always sounds.
        if (!steady && place > 0 && chance(0.12)) continue;
        const stop = index * bar + (at + length) * step;
        const velocity = (steady ? 72 : place ? 80 : 92) + between(-4, 4);
        // A chord that changes while this one sounds starts a new one.
        for (let tick = index * bar + at * step; tick < stop;) {
          const { root, intervals, end } = harmonyAt(tick);
          const span = Math.min(stop, end) - tick;
          const durationTicks = span > 2 * gap ? span - gap : span;
          const pitches = new Set(intervals.map((interval) => nearest(root + interval, centre)));
          if (rooted) pitches.add(nearest(root, centre - 12));
          for (const pitch of pitches) add(pitch, tick, durationTicks, velocity);
          tick += span;
        }
      }
    }
  }

  /** A figure of one bar on the notes of each chord, as an arpeggiator would play it */
  function arpeggio() {
    const length = pick([1, 1, 2]);
    const count = STEPS / length;
    const low = pick([60, 64, 67]);
    const density = between(70, 100) / 100;
    const gate = pick([0.5, 0.75, 0.9]);
    const rungs = 6;
    const shapes = {
      up: (place: number) => place % rungs,
      down: (place: number) => rungs - 1 - (place % rungs),
      turn: (place: number) => rungs - 1 - Math.abs((place % (2 * rungs - 2)) - (rungs - 1)),
      free: () => between(0, rungs - 1),
    };
    const shape = pick(Object.values(shapes));
    const figure = Array.from({ length: count }, (_, place) => ({
      rung: shape(place),
      plays: place === 0 || chance(density),
    }));
    // Every fourth bar ends in another way.
    const ending = figure.map((item, place) =>
      place < (count * 3) / 4 ? item : { rung: between(0, rungs - 1), plays: true },
    );
    const durationTicks = Math.max(1, Math.round(length * step * gate));
    for (let index = 0; index < bars; index++) {
      for (const [place, { rung, plays }] of (index % 4 === 3 ? ending : figure).entries()) {
        if (!plays) continue;
        const tick = index * bar + place * length * step;
        const { root, intervals } = harmonyAt(tick);
        const first = intervals.map((interval) => fromUp(root + interval, low));
        const ladder = [...new Set([...first, ...first.map((pitch) => pitch + 12)])].sort(
          (a, b) => a - b,
        );
        const velocity = ((place * length) % 4 ? 80 : 96) + between(-6, 6);
        add(ladder[rung % ladder.length], tick, durationTicks, velocity);
      }
    }
  }

  /** A phrase of two bars in eighth notes that walks the scale and lands on the chords */
  function melody() {
    const eighth = step * 2;
    const density = between(55, 85) / 100;
    const phrase = Array.from({ length: 16 }, (_, place) => ({
      plays: place === 0 || chance(density),
      move: pick([-2, -1, -1, 0, 1, 1, 2]),
    }));
    const home = pick([67, 72, 76]);
    const inScale = (pitch: number) => scale.includes(mod(pitch - key.root, 12));
    const allowed = Array.from(
      { length: MELODY_HIGH - MELODY_LOW + 1 },
      (_, index) => MELODY_LOW + index,
    ).filter(inScale);
    const closest = (pitches: readonly number[], to: number) =>
      pitches.reduce((best, pitch) => (Math.abs(pitch - to) < Math.abs(best - to) ? pitch : best));
    const gap = Math.floor(step / 4);
    let pitch = home;
    for (let index = 0; index < bars; index++) {
      const from = (index % 2) * 8;
      // The phrase starts from the same place each time, so that it comes back as a motif.
      if (!from) pitch = home;
      for (let place = 0; place < 8; place++) {
        const { plays, move } = phrase[from + place];
        if (!plays) continue;
        const tick = index * bar + place * eighth;
        const { root, intervals } = harmonyAt(tick);
        if (place % 4 === 0) {
          // The first and the third beat land on a note of the chord.
          const tones = intervals
            .map((interval) => nearest(root + interval, pitch))
            .map((tone) => (tone < MELODY_LOW ? tone + 12 : tone > MELODY_HIGH ? tone - 12 : tone));
          pitch = closest(tones, pitch);
        } else {
          const rung = allowed.indexOf(closest(allowed, pitch)) + move;
          pitch = allowed[Math.max(0, Math.min(allowed.length - 1, rung))];
        }
        let rest = 1;
        while (place + rest < 8 && rest < 2 && !phrase[from + place + rest].plays) rest++;
        add(pitch, tick, rest * eighth - gap, (place % 2 ? 80 : 94) + between(-6, 6));
      }
    }
  }

  if (part === 'bass') bass();
  else if (part === 'chords') chordHits(CHORD_RHYTHMS, false);
  else if (part === 'pad') chordHits(HELD_RHYTHMS, true);
  else if (chance(0.5)) arpeggio();
  else melody();
  return notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
}

/**
 * One edit that gives whole bars of a melodic track new random notes. It replaces what was
 * generated there. Notes that the user wrote or locked stay, and a new note that would sound over
 * one of them is left out.
 */
export function randomRangeEdit(
  project: Project,
  range: TrackRange,
  part: RandomPart,
  seed: number,
): Extract<ProjectChange, { type: 'replace-range' }> {
  const track = project.tracks.find(({ id }) => id === range.trackId);
  if (!track) throw new Error('Unknown track');
  // The keys of a slice sampler are slices of its loop and not notes of a scale.
  if (track.channel === 9 || track.kind === 'audio' || track.presetId === SAMPLER_ID)
    throw new Error('Random notes are for melodic tracks');
  // Reading the notes also checks that the range is whole bars of the song.
  const kept = rangeNotes(project, range).filter(isProtected);
  const mono = playsMono(project, track);
  const { startTick, durationTicks } = range;
  const notes = randomNotes({
    part,
    seed,
    key: project.key,
    ppq: project.ppq,
    bars: durationTicks / (project.ppq * 4),
    chords: rangeChords(project, range),
  }).filter((note) => !kept.some((other) => collides(mono, note, other)));
  return {
    type: 'replace-range',
    startTick,
    durationTicks,
    tracks: [{ trackId: track.id, notes }],
  };
}
