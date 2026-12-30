import { describe, expect, it } from 'vitest';
import { TRIADS } from './chords.js';
import { composeProject, DEFAULT_BRIEF, SCALES } from './music.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import { compileProject } from './project.js';
import type { Clip, Pattern, Project, ProjectNote } from './project.js';
import { MAX_RANDOM_SEED, RANDOM_PARTS, randomNotes, randomRangeEdit } from './random-notes.js';
import type { RandomPart } from './random-notes.js';
import { isProtected, rangeChords, rangeNotes } from './range-edits.js';
import type { ChordFields } from './range-edits.js';

const BAR = 1920;
const KEY = { root: 9, mode: 'minor' } as const;
const SEEDS = [42, 303, 0xdecaf, MAX_RANDOM_SEED, ...Array.from({ length: 60 }, (_, i) => i)];
const chord = (bar: number, root: number, quality: string, bars = 1): ChordFields => ({
  startTick: bar * BAR,
  durationTicks: bars * BAR,
  root,
  quality,
});
/** A minor, F major, C major and G major: chords of the key of A minor */
const CHORDS = [
  chord(0, 9, 'minor'),
  chord(1, 5, 'major'),
  chord(2, 0, 'major'),
  chord(3, 7, 'major'),
];
const write = (part: RandomPart, seed: number, bars = 4, chords = CHORDS, ppq: 480 | 960 = 480) =>
  randomNotes({ part, seed, key: KEY, ppq, bars, chords });
const pitchClass = (pitch: number) => pitch % 12;

describe('random notes', () => {
  it('writes the same notes for a seed and other notes for another', () => {
    for (const part of RANDOM_PARTS) {
      expect(write(part, 7)).toEqual(write(part, 7));
      const different = new Set(SEEDS.map((seed) => JSON.stringify(write(part, seed))));
      expect(different.size).toBeGreaterThan(20);
    }
  });

  it('keeps whole ticks, the bars and the range of each part', () => {
    const ranges: Record<RandomPart, [number, number]> = {
      bass: [28, 52],
      chords: [40, 70],
      pad: [40, 70],
      melody: [60, 91],
    };
    for (const ppq of [480, 960] as const) {
      const bar = ppq * 4;
      const chords = CHORDS.map((item, index) => ({
        ...item,
        startTick: index * bar,
        durationTicks: bar,
      }));
      for (const part of RANDOM_PARTS) {
        for (const seed of SEEDS) {
          const notes = write(part, seed, 4, chords, ppq);
          for (const note of notes) {
            const { pitch, velocity, startTick, durationTicks } = note;
            expect([pitch, velocity, startTick, durationTicks].every(Number.isInteger)).toBe(true);
            expect(pitch).toBeGreaterThanOrEqual(ranges[part][0]);
            expect(pitch).toBeLessThanOrEqual(ranges[part][1]);
            expect(velocity).toBeGreaterThanOrEqual(1);
            expect(velocity).toBeLessThanOrEqual(127);
            expect(startTick).toBeGreaterThanOrEqual(0);
            expect(startTick).toBeLessThan(4 * bar);
            expect(durationTicks).toBeGreaterThan(0);
            // A note ends in the bar that it starts in, so none leaves the range either.
            expect(startTick + durationTicks).toBeLessThanOrEqual(
              (Math.floor(startTick / bar) + 1) * bar,
            );
            expect(note).toMatchObject({ origin: 'generated', locked: false });
          }
          // Every bar gets notes.
          expect(new Set(notes.map(({ startTick }) => Math.floor(startTick / bar))).size).toBe(4);
        }
      }
    }
  });

  it('stays in the key and follows the chords', () => {
    const scale = SCALES[KEY.mode].map((degree) => (KEY.root + degree) % 12);
    for (const seed of SEEDS) {
      for (const part of RANDOM_PARTS) {
        for (const { pitch } of write(part, seed)) expect(scale).toContain(pitchClass(pitch));
      }
      for (const { pitch, startTick } of write('bass', seed)) {
        const { root } = CHORDS[Math.floor(startTick / BAR)];
        expect([root, (root + 7) % 12]).toContain(pitchClass(pitch));
      }
      for (const part of ['chords', 'pad'] as const) {
        for (const { pitch, startTick } of write(part, seed)) {
          const { root, quality } = CHORDS[Math.floor(startTick / BAR)];
          const tones = TRIADS.get(quality)!.map((interval) => (root + interval) % 12);
          expect(tones).toContain(pitchClass(pitch));
        }
      }
    }
  });

  it('starts a new chord where the harmony changes inside a bar', () => {
    const halves = [
      { ...chord(0, 9, 'minor'), durationTicks: BAR / 2 },
      { ...chord(0, 5, 'major'), startTick: BAR / 2, durationTicks: BAR / 2 },
    ];
    for (const seed of SEEDS) {
      const notes = write('pad', seed, 1, halves);
      for (const { pitch, startTick, durationTicks } of notes) {
        const first = startTick < BAR / 2;
        expect(startTick + durationTicks).toBeLessThanOrEqual(first ? BAR / 2 : BAR);
        expect(first ? [9, 0, 4] : [5, 9, 0]).toContain(pitchClass(pitch));
      }
      expect(notes.some(({ startTick }) => startTick === BAR / 2)).toBe(true);
    }
  });

  it('plays the chord of the key where a bar has no chord, and fifths for unknown chords', () => {
    for (const seed of SEEDS) {
      for (const { pitch } of write('pad', seed, 2, []))
        expect([9, 0, 4]).toContain(pitchClass(pitch));
      for (const part of ['pad', 'bass'] as const) {
        for (const { pitch } of write(part, seed, 2, [chord(0, 2, 'minor11', 2)]))
          expect([2, 9]).toContain(pitchClass(pitch));
      }
      expect(write('melody', seed, 2, [chord(0, 11, 'minor11', 2)]).length).toBeGreaterThan(0);
    }
  });

  it('never sounds a pitch twice at once, and one note at a time in a line', () => {
    const eight = [
      ...CHORDS,
      ...CHORDS.map((item, bar) => chord(bar + 4, item.root, item.quality)),
    ];
    for (const seed of SEEDS) {
      for (const part of RANDOM_PARTS) {
        const notes = write(part, seed, 8, eight);
        for (const [index, note] of notes.entries()) {
          for (const other of notes.slice(index + 1)) {
            if (other.startTick >= note.startTick + note.durationTicks) break;
            // Only the notes of one chord sound together.
            expect(part === 'chords' || part === 'pad').toBe(true);
            expect(other.startTick).toBe(note.startTick);
            expect(other.pitch).not.toBe(note.pitch);
          }
        }
      }
    }
  });

  it('rejects invalid settings', () => {
    for (const seed of [-1, 0.5, Number.NaN, MAX_RANDOM_SEED + 1])
      expect(() => write('bass', seed)).toThrow('Invalid random seed');
    for (const bars of [0, 1.5, -2]) expect(() => write('bass', 1, bars)).toThrow();
    expect(() => write('drums' as RandomPart, 1)).toThrow('Unknown part');
  });
});

const note = (id: string, startTick: number, fields: Partial<ProjectNote> = {}): ProjectNote => ({
  id,
  pitch: 72,
  velocity: 90,
  startTick,
  durationTicks: 240,
  origin: 'generated',
  locked: false,
  ...fields,
});

/** The song of the default brief, with one more track that has the given patterns and clips */
function song(
  patterns: Pattern[],
  clips: Partial<Clip>[],
  track: Partial<Project['tracks'][number]> = {},
): Project {
  const base = composeProject(DEFAULT_BRIEF, 'song');
  return {
    ...base,
    tracks: [
      ...base.tracks,
      { ...base.tracks[5], id: 'extra', name: 'Extra', channel: 3, role: 'lead', ...track },
    ],
    patterns: [...base.patterns, ...patterns],
    clips: [
      ...base.clips,
      ...clips.map((clip, index) => ({
        id: `extra-clip-${index}`,
        trackId: 'extra',
        patternId: patterns[0].id,
        startTick: 0,
        durationTicks: BAR,
        repeat: false,
        transpose: 0,
        ...clip,
      })),
    ],
  };
}

const bars = (startBar: number, count: number) => ({
  trackId: 'extra',
  startTick: startBar * BAR,
  durationTicks: count * BAR,
});
const randomise = (project: Project, startBar: number, count: number, part: RandomPart, seed = 5) =>
  applyProjectEdit(project, {
    ...randomRangeEdit(project, bars(startBar, count), part, seed),
    expectedRevision: project.revisionId,
  });
const playedBy = (project: Project, trackId: string) =>
  compileProject(project).tracks.find(({ id }) => id === trackId)!.notes;

describe('random notes as a project edit', () => {
  const mine = [
    note('user', 480, { origin: 'user', pitch: 76 }),
    note('locked', BAR + 960, { locked: true, pitch: 67 }),
    note('generated-1', 0),
    note('generated-2', BAR),
    note('generated-3', 2 * BAR, { pitch: 61 }),
  ];
  const before = song(
    [{ id: 'extra-pattern', lengthTicks: 4 * BAR, notes: mine }],
    [{ startTick: 4 * BAR, durationTicks: 4 * BAR }],
  );

  it('replaces the generated notes of the bars and keeps what the user wrote or locked', () => {
    for (const part of RANDOM_PARTS) {
      for (const seed of SEEDS) {
        const notes = rangeNotes(randomise(before, 4, 2, part, seed), bars(4, 2));
        const kept = notes.filter(isProtected);
        expect(kept).toEqual([
          {
            pitch: 76,
            velocity: 90,
            startTick: 480,
            durationTicks: 240,
            origin: 'user',
            locked: false,
          },
          {
            pitch: 67,
            velocity: 90,
            startTick: BAR + 960,
            durationTicks: 240,
            origin: 'generated',
            locked: true,
          },
        ]);
        // The old generated notes of the two bars are gone and the new ones took their place.
        const added = notes.filter((item) => !isProtected(item));
        expect(added.length).toBeGreaterThan(0);
        const place = ({ pitch, startTick }: { pitch: number; startTick: number }) =>
          `${startTick}:${pitch}`;
        expect(added.map(place)).toEqual(
          randomRangeEdit(before, bars(4, 2), part, seed).tracks[0].notes.map(place),
        );
        // No new note sounds over a note that stayed.
        for (const item of kept) {
          for (const other of added) {
            const apart =
              other.pitch !== item.pitch ||
              other.startTick >= item.startTick + item.durationTicks ||
              item.startTick >= other.startTick + other.durationTicks;
            expect(apart).toBe(true);
          }
        }
      }
    }
  });

  it('leaves out a new note that would sound over a protected note', () => {
    // A user note on every pitch through the whole bar leaves no room for a new one.
    const wall = Array.from({ length: 128 }, (_, pitch) =>
      note(`wall-${pitch}`, 0, { pitch, durationTicks: BAR, origin: 'user' }),
    );
    const blocked = song(
      [{ id: 'extra-pattern', lengthTicks: BAR, notes: wall }],
      [{ startTick: 0, durationTicks: BAR }],
    );
    expect(randomRangeEdit(blocked, bars(0, 1), 'bass', 3).tracks[0].notes).toEqual([]);
    const after = randomise(blocked, 0, 1, 'bass', 3);
    expect(rangeNotes(after, bars(0, 1))).toHaveLength(128);
    expect(playedBy(after, 'extra')).toEqual(playedBy(blocked, 'extra'));
  });

  it('changes nothing outside the bars or on other tracks', () => {
    const after = randomise(before, 4, 2, 'melody');
    for (const { id } of before.tracks.slice(0, -1))
      expect(playedBy(after, id)).toEqual(playedBy(before, id));
    const outside = (project: Project) =>
      playedBy(project, 'extra').filter(({ tick }) => tick < 4 * BAR || tick >= 6 * BAR);
    expect(outside(after)).toEqual(outside(before));
    expect(outside(after)).toHaveLength(1);
    expect(after.harmony).toEqual(before.harmony);
    expect(after.tracks).toEqual(before.tracks);
  });

  it('follows the chords of the bars that it writes', () => {
    const chords = rangeChords(before, bars(4, 2));
    expect(chords).toHaveLength(2);
    const added = rangeNotes(randomise(before, 4, 2, 'pad'), bars(4, 2)).filter(
      (item) => !isProtected(item),
    );
    for (const { pitch, startTick } of added) {
      const { root, quality } = chords[Math.floor(startTick / BAR)];
      expect(TRIADS.get(quality)!.map((interval) => (root + interval) % 12)).toContain(pitch % 12);
    }
  });

  it('writes to an empty track and is one step to undo', () => {
    const empty = createProjectHistory(song([], []));
    const edit = randomRangeEdit(empty.current, bars(0, 4), 'melody', 11);
    const next = commitProjectEdit(empty, {
      ...edit,
      expectedRevision: empty.current.revisionId,
    });
    expect(next.past).toHaveLength(1);
    expect(next.current.revisionId).toBe(empty.current.revisionId + 1);
    const clips = next.current.clips.filter(({ trackId }) => trackId === 'extra');
    expect(clips).toMatchObject([{ startTick: 0, durationTicks: 4 * BAR }]);
    expect(playedBy(next.current, 'extra')).toHaveLength(edit.tracks[0].notes.length);
    const undone = undoProjectEdit(next, next.current.revisionId).current;
    expect({ ...undone, revisionId: empty.current.revisionId }).toEqual(empty.current);
  });

  it('rejects locked tracks, drum tracks and bars outside the song', () => {
    const locked = song(
      [{ id: 'extra-pattern', lengthTicks: 4 * BAR, notes: mine }],
      [{ startTick: 4 * BAR, durationTicks: 4 * BAR }],
      { locked: true },
    );
    expect(() => randomise(locked, 4, 2, 'melody')).toThrow('Edit would affect a locked track');
    expect(() => randomRangeEdit(before, { ...bars(4, 2), trackId: 'kick' }, 'bass', 1)).toThrow(
      'Random notes are for melodic tracks',
    );
    expect(() => randomRangeEdit(before, { ...bars(4, 2), trackId: 'none' }, 'bass', 1)).toThrow(
      'Unknown track',
    );
    expect(() => randomRangeEdit(before, { ...bars(4, 2), startTick: 100 }, 'bass', 1)).toThrow(
      'Choose whole bars inside the song',
    );
    expect(() => randomRangeEdit(before, bars(4, 64), 'bass', 1)).toThrow(
      'Choose whole bars inside the song',
    );
  });
});
