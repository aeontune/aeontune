import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { composeRandomAcid } from './random-acid.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import { patternBank } from './pattern-workflow.js';
import { compileProject } from './project.js';
import type { Clip, Pattern, Project, ProjectNote } from './project.js';
import { rangeChords, rangeNotes } from './range-edits.js';

const BAR = 1920;
const note = (id: string, startTick: number, fields: Partial<ProjectNote> = {}): ProjectNote => ({
  id,
  pitch: 60,
  velocity: 90,
  startTick,
  durationTicks: 240,
  origin: 'generated',
  locked: false,
  ...fields,
});

/** Eight bars on one track. By default a one-bar pattern repeats through all of them. */
function song({
  patterns = [{ id: 'loop', lengthTicks: BAR, notes: [note('a', 0), note('b', 960)] }],
  clips = [{ startTick: 0, durationTicks: 8 * BAR, repeat: true }],
  track = {},
}: {
  patterns?: Pattern[];
  clips?: Partial<Clip>[];
  track?: Partial<Project['tracks'][number]>;
} = {}): Project {
  const base = composeProject(DEFAULT_BRIEF, 'song');
  return {
    ...base,
    durationTicks: 8 * BAR,
    sections: [],
    harmony: [],
    tracks: [{ ...base.tracks[5], id: 'lead', ...track }],
    patterns,
    clips: clips.map((clip, index) => ({
      id: `clip-${index}`,
      trackId: 'lead',
      patternId: patterns[0].id,
      startTick: 0,
      durationTicks: BAR,
      repeat: false,
      transpose: 0,
      ...clip,
    })),
  };
}

const replace = (
  project: Project,
  startBar: number,
  bars: number,
  notes: { startTick: number; pitch?: number; durationTicks?: number }[],
) =>
  applyProjectEdit(project, {
    type: 'replace-range',
    expectedRevision: project.revisionId,
    startTick: startBar * BAR,
    durationTicks: bars * BAR,
    tracks: [
      {
        trackId: 'lead',
        notes: notes.map((item) => ({ pitch: 72, velocity: 80, durationTicks: 120, ...item })),
      },
    ],
  });

const played = (project: Project, track = 0) =>
  compileProject(project).tracks[track].notes.map(({ tick, pitch }) => [tick, pitch]);
const outside = (project: Project, from: number, to: number, track = 0) =>
  compileProject(project).tracks[track].notes.filter(({ tick }) => tick < from || tick >= to);

describe('replacing the generated notes of a range', () => {
  it('changes only the chosen bars of a repeating pattern', () => {
    const before = song();
    const after = replace(before, 2, 2, [{ startTick: 480 }]);
    expect(outside(after, 2 * BAR, 4 * BAR)).toEqual(outside(before, 2 * BAR, 4 * BAR));
    expect(played(after).filter(([tick]) => tick >= 2 * BAR && tick < 4 * BAR)).toEqual([
      [2 * BAR + 480, 72],
    ]);
    // The bars around the range still share the original pattern.
    expect(after.clips.filter(({ patternId }) => patternId === 'loop')).toHaveLength(2);
    expect(after.revisionId).toBe(before.revisionId + 1);
  });

  it('keeps the words on the notes of the user', () => {
    const before = song({
      patterns: [
        { id: 'loop', lengthTicks: BAR, notes: [note('a', 0, { origin: 'user', lyric: 'maa' })] },
      ],
    });
    const after = replace(before, 2, 1, [{ startTick: 480 }]);
    const words = compileProject(after).tracks[0].notes.map(({ lyric }) => lyric);
    expect(words).toEqual(['maa', 'maa', 'maa', undefined, 'maa', 'maa', 'maa', 'maa', 'maa']);
  });

  it('keeps the timing of a repeated pattern that is cut in the middle', () => {
    const before = song({
      patterns: [
        {
          id: 'loop',
          lengthTicks: 3 * BAR,
          notes: [0, 1, 2].map((bar) => note(`n${bar}`, bar * BAR, { pitch: 60 + bar })),
        },
      ],
      clips: [{ durationTicks: 8 * BAR, repeat: true, transpose: 2 }],
    });
    for (const [start, bars] of [
      [0, 1],
      [1, 1],
      [3, 1],
      [4, 3],
      [7, 1],
    ]) {
      const after = replace(before, start, bars, []);
      expect(played(after)).toEqual(
        played(before).filter(([tick]) => tick < start * BAR || tick >= (start + bars) * BAR),
      );
    }
  });

  it('cuts a long pattern and a pattern with an uneven length', () => {
    const long = song({
      patterns: [
        {
          id: 'long',
          lengthTicks: 8 * BAR,
          notes: Array.from({ length: 8 }, (_, bar) => note(`n${bar}`, bar * BAR)),
        },
      ],
      clips: [{ durationTicks: 8 * BAR }],
    });
    const uneven = song({
      patterns: [{ id: 'twelve', lengthTicks: 1440, notes: [note('a', 0), note('b', 720)] }],
    });
    for (const before of [long, uneven]) {
      const after = replace(before, 3, 2, [{ startTick: 0 }]);
      expect(outside(after, 3 * BAR, 5 * BAR)).toEqual(outside(before, 3 * BAR, 5 * BAR));
    }
  });

  it('keeps notes that the user wrote or locked, as they are played', () => {
    const before = song({
      patterns: [
        {
          id: 'loop',
          lengthTicks: BAR,
          notes: [
            note('generated', 0),
            note('own', 480, { origin: 'user', slide: true }),
            note('locked', 960, { locked: true, accent: true }),
          ],
        },
      ],
      clips: [{ durationTicks: 8 * BAR, repeat: true, transpose: 5 }],
    });
    const after = replace(before, 0, 2, [{ startTick: 0 }]);
    const range = { trackId: 'lead', startTick: 0, durationTicks: 2 * BAR };
    expect(rangeNotes(after, range)).toEqual([
      expect.objectContaining({ startTick: 0, pitch: 72, origin: 'generated' }),
      expect.objectContaining({ startTick: 480, pitch: 65, origin: 'user', slide: true }),
      expect.objectContaining({ startTick: 960, pitch: 65, locked: true, accent: true }),
      expect.objectContaining({ startTick: BAR + 480, pitch: 65, origin: 'user' }),
      expect.objectContaining({ startTick: BAR + 960, pitch: 65, locked: true }),
    ]);
    expect(() => replace(before, 0, 1, [{ startTick: 500, pitch: 65 }])).toThrow('protected note');
  });

  it('does not touch other tracks, sections or a shared pattern elsewhere', () => {
    const before = composeProject(DEFAULT_BRIEF, 'song');
    const after = applyProjectEdit(before, {
      type: 'replace-range',
      expectedRevision: 0,
      startTick: 9 * BAR,
      durationTicks: 4 * BAR,
      tracks: [{ trackId: 'bass', notes: [] }],
    });
    for (const [index, track] of before.tracks.entries()) {
      if (track.id === 'bass')
        expect(outside(after, 9 * BAR, 13 * BAR, index)).toEqual(
          outside(before, 9 * BAR, 13 * BAR, index),
        );
      else expect(played(after, index)).toEqual(played(before, index));
    }
    const whole = applyProjectEdit(before, {
      type: 'replace-range',
      expectedRevision: 0,
      startTick: 8 * BAR,
      durationTicks: 8 * BAR,
      tracks: [
        { trackId: 'bass', notes: [{ startTick: 0, durationTicks: 120, pitch: 40, velocity: 90 }] },
      ],
    });
    const place = (project: Project) =>
      project.patterns.map(({ id }) => (id.startsWith('pattern-bass-section-2') ? 'new' : id));
    expect(whole.patterns).toHaveLength(before.patterns.length);
    expect(place(whole).filter((id, index) => id !== place(before)[index])).toEqual([
      'pattern-1-1',
    ]);
    expect([after.tracks, after.sections, after.harmony]).toEqual([
      before.tracks,
      before.sections,
      before.harmony,
    ]);
  });

  it('refuses locked tracks, old revisions, part bars and cut notes without a change', () => {
    const before = song();
    const copy = structuredClone(before);
    expect(() => replace(song({ track: { locked: true } }), 0, 1, [])).toThrow('locked track');
    expect(() => replace(before, 0.5, 1, [])).toThrow('whole bars');
    expect(() => replace(before, 7, 2, [])).toThrow('whole bars');
    expect(() => replace(before, 0, 1, [{ startTick: 1900 }])).toThrow('outside the chosen bars');
    expect(() =>
      applyProjectEdit(before, {
        type: 'replace-range',
        expectedRevision: 9,
        startTick: 0,
        durationTicks: BAR,
        tracks: [{ trackId: 'lead', notes: [] }],
      }),
    ).toThrow('revision conflict');
    const held = song({
      patterns: [
        { id: 'pad', lengthTicks: 4 * BAR, notes: [note('a', 0, { durationTicks: 3 * BAR })] },
      ],
    });
    expect(() => replace(held, 0, 2, [])).toThrow('crosses the edge');
    expect(() => replace(held, 1, 3, [])).toThrow('crosses the edge');
    expect(played(replace(held, 0, 4, []))).toEqual([[4 * BAR, 60]]);
    expect(before).toEqual(copy);
  });

  it('makes short repeating patterns for the pattern workflow and keeps the old ones', () => {
    const before = song({ track: { workflow: 'pattern' } });
    const bars = [0, 1, 2, 3].map((bar) => ({
      startTick: bar * BAR,
      pitch: bar === 3 ? 74 : 72,
    }));
    const after = replace(before, 0, 8, bars);
    expect(after.clips.map(({ startTick, durationTicks }) => [startTick, durationTicks])).toEqual([
      [0, 3 * BAR],
      [3 * BAR, BAR],
    ]);
    expect(patternBank(after, 'lead').map(({ lengthTicks }) => lengthTicks)).toEqual([
      BAR,
      BAR,
      BAR,
    ]);
    const long = replace(before, 0, 2, [{ startTick: 1800, durationTicks: 240 }]);
    expect(patternBank(long, 'lead').at(-1)!.lengthTicks).toBe(2 * BAR);
    // A timeline cannot reach an unplaced pattern, so it does not pile up there.
    expect(replace(song(), 0, 8, bars).patterns).toHaveLength(1);
  });

  it('works on a Random Acid song and undoes in one step', () => {
    const acid = composeRandomAcid({ title: 'Acid', bpm: 128, seed: 7 }, 'acid');
    const track = acid.tracks[1];
    const history = commitProjectEdit(createProjectHistory(acid), {
      type: 'replace-range',
      expectedRevision: acid.revisionId,
      startTick: 16 * BAR,
      durationTicks: 4 * BAR,
      tracks: [
        {
          trackId: track.id,
          notes: [{ startTick: 0, durationTicks: 100, pitch: 40, velocity: 90 }],
        },
      ],
    });
    expect(outside(history.current, 16 * BAR, 20 * BAR, 1)).toEqual(
      outside(acid, 16 * BAR, 20 * BAR, 1),
    );
    const undone = undoProjectEdit(history, history.current.revisionId).current;
    expect({ ...undone, revisionId: acid.revisionId }).toEqual(createProjectHistory(acid).current);
  });

  it('changes several tracks and the chords as one edit or not at all', () => {
    const before = composeProject(DEFAULT_BRIEF, 'song');
    const bars = { startTick: 8 * BAR, durationTicks: 4 * BAR };
    const notes = [{ startTick: 0, durationTicks: 120, pitch: 40, velocity: 90 }];
    const chord = { startTick: 0, durationTicks: 2 * BAR, root: 9, quality: 'sus4' };
    const same = rangeChords(before, bars)[3];
    const change = {
      type: 'replace-range',
      expectedRevision: 0,
      ...bars,
      tracks: ['bass', 'lead'].map((trackId) => ({ trackId, notes })),
      chords: [same, chord],
    } as const;
    const history = commitProjectEdit(createProjectHistory(before), change);
    const after = history.current;
    expect(after.revisionId).toBe(1);
    for (const trackId of ['bass', 'lead'])
      expect(rangeNotes(after, { trackId, ...bars })).toHaveLength(1);
    expect(rangeChords(after, bars)).toEqual([chord, same]);
    // The chord that did not change is still the same one, and so are those outside.
    const old = before.harmony.filter(
      ({ startTick }) => startTick < 8 * BAR || startTick >= 11 * BAR,
    );
    expect(after.harmony).toEqual(expect.arrayContaining([...old]));
    expect(after.harmony).toHaveLength(old.length + 1);
    const added = after.harmony.find(({ root, quality }) => root === 9 && quality === 'sus4')!;
    expect(after.sections[1].chordIds).toEqual([added.id, ...before.sections[1].chordIds.slice(3)]);
    expect(after.sections.filter((_, index) => index !== 1)).toEqual(
      before.sections.filter((_, index) => index !== 1),
    );
    expect(undoProjectEdit(history, 1).current).toEqual({ ...before, revisionId: 2 });

    const locked = {
      ...before,
      tracks: before.tracks.map((track) => ({ ...track, locked: track.id === 'lead' })),
    };
    expect(() => applyProjectEdit(locked, change)).toThrow('locked track');
    expect(() =>
      applyProjectEdit(before, { ...change, tracks: [change.tracks[0], change.tracks[0]] }),
    ).toThrow('only once');
    expect(() => applyProjectEdit(before, { ...change, chords: [chord, chord] })).toThrow('fit');
    expect(() =>
      applyProjectEdit(before, { ...change, chords: [{ ...chord, durationTicks: 5 * BAR }] }),
    ).toThrow('fit');
    expect(() => applyProjectEdit(before, { ...change, tracks: [], chords: undefined })).toThrow();
    expect(() =>
      applyProjectEdit(after, { ...change, expectedRevision: 1, startTick: 9 * BAR, tracks: [] }),
    ).toThrow('chord crosses the edge');
  });
});
