import { describe, expect, it } from 'vitest';
import type { DrumShapes } from './drum-shapes.js';
import { patternBank, patternCells, patternNumbers, patternSong } from './pattern-workflow.js';
import { applyProjectEdit } from './project-edits.js';
import type { ProjectChange } from './project-edits.js';
import { compileProject, parseProjectJson, serializeProject } from './project.js';
import type { Project } from './project.js';
import { composeRandomAcid, randomAcidNotes, writeAcid } from './random-acid.js';

const BAR = 1920;
const song = composeRandomAcid({ seed: 303, title: 'Acid', bpm: 128 }, 'acid');
const edit = (project: Project, change: ProjectChange) =>
  applyProjectEdit(project, { ...change, expectedRevision: project.revisionId });
/** Pattern numbers per bar. A rest is - and a continued pattern is +. */
const order = (project: Project, trackId: string) => {
  const bank = patternBank(project, trackId).map(({ id }) => id);
  return patternCells(project, trackId).map((cell, bar) =>
    !cell ? '-' : cell.start === bar ? String(bank.indexOf(cell.patternId) + 1) : '+',
  );
};
const place = (project: Project, bar: number, patternId: string | null) =>
  edit(project, { type: 'place-pattern', trackId: 'bass', startTick: (bar - 1) * BAR, patternId });

describe('pattern workflow', () => {
  it('shows Random Acid as numbered banks and the original order', () => {
    const source = writeAcid(303);
    expect(song.tracks.map(({ workflow }) => workflow)).toEqual(['pattern', 'pattern', 'pattern']);
    for (const id of ['drums', 'bass', 'lead'] as const) {
      expect(patternBank(song, id)).toHaveLength(source.patterns[id].length);
      expect(order(song, id)).toEqual(
        source.order[id].map((number) => (number < 0 ? '-' : String(number + 1))),
      );
    }
  });

  it('replaces, clears and restores single bars without moving the others', () => {
    const before = order(song, 'bass');
    const replaced = place(song, 10, 'pattern-bass-9');
    expect(order(replaced, 'bass')).toEqual(before.map((cell, bar) => (bar === 9 ? '9' : cell)));
    const cleared = place(replaced, 10, null);
    expect(order(cleared, 'bass')).toEqual(before.map((cell, bar) => (bar === 9 ? '-' : cell)));
    const restored = place(cleared, 10, 'pattern-bass-2');
    expect(order(restored, 'bass')).toEqual(before);
    expect(compileProject(restored).tracks).toEqual(compileProject(song).tracks);
    expect(parseProjectJson(serializeProject(replaced))).toEqual(replaced);
    expect(compileProject(place(song, 1, null))).toEqual(compileProject(song));
  });

  it('handles patterns that are longer than a bar', () => {
    const long = edit(song, {
      type: 'add-pattern',
      pattern: { id: 'long', lengthTicks: 2 * BAR, type: 'mono', trackId: 'bass', notes: [] },
    });
    let next = place(place(long, 1, 'long'), 3, 'long');
    expect(order(next, 'bass').slice(0, 5)).toEqual(['11', '+', '11', '+', '1']);
    next = place(next, 2, 'pattern-bass-4');
    expect(order(next, 'bass').slice(0, 5)).toEqual(['11', '4', '11', '+', '1']);
    next = place(next, 4, null);
    expect(order(next, 'bass').slice(0, 5)).toEqual(['11', '4', '-', '-', '1']);
  });

  it('keeps unplaced patterns in the bank and edits a pattern everywhere it plays', () => {
    const [first] = song.clips.filter(({ trackId }) => trackId === 'bass');
    const note = song.patterns.find(({ id }) => id === first.patternId)!.notes[0];
    const changed = edit(song, {
      type: 'edit-notes',
      patternId: first.patternId,
      source: 'user',
      changes: [{ type: 'update', noteId: note.id, fields: { pitch: 50 } }],
    });
    expect(changed.patterns).toHaveLength(song.patterns.length);
    expect(changed.clips).toEqual(song.clips);
    const removed = edit(changed, { type: 'delete-pattern', patternId: first.patternId });
    expect(removed.clips.some(({ patternId }) => patternId === first.patternId)).toBe(false);

    const legacy = {
      ...song,
      patterns: song.patterns.map((pattern) => ({ ...pattern, trackId: undefined })),
      clips: [first],
      sections: [],
    };
    const emptied = place(legacy, first.startTick / BAR + 1, null);
    expect(patternBank(emptied, 'bass').map(({ id }) => id)).toEqual([first.patternId]);
  });

  it('protects locked tracks and rejects invalid placements', () => {
    const locked = edit(song, { type: 'set-track-lock', trackId: 'bass', locked: true });
    expect(() => place(locked, 1, 'pattern-bass-1')).toThrow(/locked track/);
    expect(() => edit(locked, { type: 'delete-pattern', patternId: 'pattern-bass-10' })).toThrow(
      /locked track/,
    );
    expect(() => place(song, 1, 'pattern-drums-1')).toThrow(/pattern and track type/);
    expect(() => place(song, 1000, 'pattern-bass-1')).toThrow(/start at a bar/);
    expect(() => place(song, 1, 'missing')).toThrow(/Unknown pattern/);
  });

  it('switches the workflow of one track without changing the music', () => {
    const timeline = edit(song, {
      type: 'set-track-workflow',
      trackId: 'bass',
      workflow: 'timeline',
    });
    expect(timeline.tracks.map(({ workflow }) => workflow)).toEqual([
      'pattern',
      'timeline',
      'pattern',
    ]);
    expect(parseProjectJson(serializeProject(timeline))).toEqual(timeline);
    expect(compileProject(timeline)).toEqual(compileProject(song));
  });

  it('repeats a pattern over the next bars and shortens it again', () => {
    const start = place(place(song, 1, 'pattern-bass-4'), 2, null);
    const repeat = (project: Project, repeats: number) =>
      edit(project, {
        type: 'repeat-pattern',
        clipId: project.clips.find((clip) => clip.trackId === 'bass' && clip.startTick === 0)!.id,
        repeats,
      });
    const longer = repeat(start, 6);
    expect(order(longer, 'bass').slice(0, 8)).toEqual(['4', '4', '4', '4', '4', '4', '1', '1']);
    expect(order(longer, 'bass').slice(6)).toEqual(order(start, 'bass').slice(6));
    expect(order(repeat(longer, 2), 'bass').slice(0, 8)).toEqual([
      '4',
      '4',
      '-',
      '-',
      '-',
      '-',
      '1',
      '1',
    ]);
    expect(order(repeat(start, 1000), 'bass').every((cell) => cell === '4')).toBe(true);
    expect(() => repeat(start, 0)).toThrow(/at least once/);
    const long = edit(song, {
      type: 'place-pattern',
      trackId: 'bass',
      startTick: 0,
      patternId: 'long',
      pattern: { id: 'long', lengthTicks: 2 * BAR, type: 'mono', trackId: 'bass', notes: [] },
    });
    expect(order(repeat(long, 2), 'bass').slice(0, 5)).toEqual(['11', '+', '11', '+', '1']);
  });

  it('keeps the numbers of the other patterns when one is deleted', () => {
    const before = patternNumbers(patternBank(song, 'bass'));
    const deleted = edit(song, { type: 'delete-pattern', patternId: 'pattern-bass-2' });
    const after = patternNumbers(patternBank(deleted, 'bass'));
    expect([...after]).toEqual([...before].filter(([id]) => id !== 'pattern-bass-2'));
    expect(parseProjectJson(serializeProject(deleted))).toEqual(deleted);
    const add = (project: Project, id: string) =>
      edit(project, {
        type: 'add-pattern',
        pattern: { id, lengthTicks: BAR, type: 'mono', trackId: 'bass', notes: [] },
      });
    const added = patternNumbers(patternBank(add(add(deleted, 'new'), 'newer'), 'bass'));
    expect([added.get('new'), added.get('newer')]).toEqual([2, before.size + 1]);
  });

  it('plays a short pattern round until its run ends', () => {
    const STEP = BAR / 16;
    const id = 'pattern-bass-4';
    const run = place(place(place(song, 1, id), 2, id), 3, null);
    const shorten = (project: Project, steps: number, restored?: Project['patterns'][0]['notes']) =>
      edit(project, {
        type: 'set-pattern-length',
        patternId: id,
        lengthTicks: steps * STEP,
        ...(restored && { restored }),
      });
    const short = shorten(run, 12);
    expect(order(short, 'bass')).toEqual(order(run, 'bass'));
    const starts = (project: Project, end = 2 * BAR) =>
      compileProject(project)
        .tracks[1].notes.map(({ tick }) => tick)
        .filter((tick) => tick < end);
    const pattern = run.patterns.find((item) => item.id === id)!;
    const kept = pattern.notes.map(({ startTick }) => startTick).filter((t) => t < 12 * STEP);
    const expected = [0, 1, 2]
      .flatMap((round) => kept.map((tick) => tick + round * 12 * STEP))
      .filter((tick) => tick < 2 * BAR);
    expect(starts(short)).toEqual(expected);
    // The second bar shows where the pattern has got to.
    expect(patternCells(short, 'bass')[1]).toMatchObject({ start: 1, played: BAR });
    expect(starts(place(place(short, 2, null), 2, id))).toEqual(expected);

    const alone = place(short, 3, id);
    expect(order(alone, 'bass').slice(0, 4)).toEqual(['4', '4', '4', order(run, 'bass')[3]]);
    const back = shorten(short, 16, pattern.notes);
    expect(starts(back)).toEqual(starts(run));
    expect(back.patterns.find((item) => item.id === id)!.notes).toHaveLength(pattern.notes.length);
    expect(parseProjectJson(serializeProject(short))).toEqual(short);
    expect(() => shorten(run, 0)).toThrow(/pattern length/);
    const locked = edit(run, { type: 'set-track-lock', trackId: 'bass', locked: true });
    expect(() => shorten(locked, 12)).toThrow(/locked track/);
  });

  it('gives a pattern that grows over its bars the free bars after its placements', () => {
    const id = 'pattern-bass-4';
    const length = (project: Project, bars: number) =>
      edit(project, { type: 'set-pattern-length', patternId: id, lengthTicks: bars * BAR });
    const clipsOf = (project: Project) =>
      project.clips
        .filter((clip) => clip.trackId === 'bass' && clip.patternId === id)
        .map(({ startTick, durationTicks }) => [startTick / BAR + 1, durationTicks / BAR]);
    // Bar 1 has the pattern and bars 2 and 3 are free.
    const alone = place(place(place(song, 1, id), 2, null), 3, null);
    const others = alone.clips.filter((clip) => clip.patternId !== id);
    const two = length(alone, 2);
    expect(two.patterns.find((item) => item.id === id)!.lengthTicks).toBe(2 * BAR);
    expect(clipsOf(two).find(([bar]) => bar === 1)).toEqual([1, 2]);
    expect(order(two, 'bass').slice(0, 3)).toEqual(['4', '+', '-']);
    // The placements of the other patterns stay where they were.
    expect(two.clips.filter((clip) => clip.patternId !== id)).toEqual(others);
    // A pattern on the next bar stops the growth, and the longer pattern plays its first bar.
    const tight = length(place(alone, 2, 'pattern-bass-9'), 2);
    expect(clipsOf(tight).find(([bar]) => bar === 1)).toEqual([1, 1]);
    expect(tight.clips.filter((clip) => clip.patternId !== id)).toEqual(
      place(alone, 2, 'pattern-bass-9').clips.filter((clip) => clip.patternId !== id),
    );
    // Back to one bar: the placement keeps its two bars and plays the pattern twice.
    const back = length(two, 1);
    expect(clipsOf(back).find(([bar]) => bar === 1)).toEqual([1, 2]);
    expect(parseProjectJson(serializeProject(two))).toEqual(two);
  });

  it('keeps patterns of a bar and a half on whole bars', () => {
    const long = edit(song, {
      type: 'place-pattern',
      trackId: 'bass',
      startTick: 0,
      patternId: 'long',
      pattern: { id: 'long', lengthTicks: 1.5 * BAR, type: 'mono', trackId: 'bass', notes: [] },
    });
    expect(order(long, 'bass')).toEqual(['11', '+', ...order(song, 'bass').slice(2)]);
    expect(long.clips.find(({ patternId }) => patternId === 'long')).toMatchObject({
      durationTicks: 2 * BAR,
      repeat: true,
    });
  });

  it('stores the color of a track', () => {
    const colored = edit(song, { type: 'set-track-color', trackId: 'bass', color: 11 });
    expect(colored.tracks.map(({ color }) => color)).toEqual([undefined, 11, undefined]);
    expect(parseProjectJson(serializeProject(colored))).toEqual(colored);
    for (const color of [-1, 1.5, 12])
      expect(() => edit(song, { type: 'set-track-color', trackId: 'bass', color })).toThrow(
        /track color/,
      );
  });

  it('stores the volumes of drum sounds', () => {
    const set = (levels: Record<string, number>) =>
      edit(song, { type: 'set-drum-levels', trackId: 'drums', levels });
    const quiet = set({ 36: 0.5, 42: 2 });
    expect(quiet.tracks[0].drumLevels).toEqual({ 36: 0.5, 42: 2 });
    expect(parseProjectJson(serializeProject(quiet))).toEqual(quiet);
    const wrong: Record<string, number>[] = [{ 36: 2.1 }, { 36: -1 }, { 128: 1 }, { '036': 1 }];
    for (const levels of wrong) expect(() => set(levels)).toThrow(/drum volume/);
  });

  it('stores the controls of the kick, the snare and the hi-hats', () => {
    const set = (shapes: unknown) =>
      edit(song, { type: 'set-drum-shapes', trackId: 'drums', shapes: shapes as DrumShapes });
    const shapes = {
      36: { tune: -2.5, length: 2, body: 3.5, fall: 2.75 },
      38: { tune: 12, length: 0.25 },
      42: { tune: 2, length: 0.5, tone: 4.5 },
      46: { length: 4, tone: -12 },
    };
    const shaped = set(shapes);
    expect(shaped.tracks[0].drumShapes).toEqual(shapes);
    expect(shaped.schemaVersion).toBe(song.schemaVersion);
    expect(parseProjectJson(serializeProject(shaped))).toEqual(shaped);
    // What changes nothing is not stored, so a project without turned controls is as before.
    expect(set({ 36: { tune: 0, length: 1.5 }, 38: { length: 1 } }).tracks[0].drumShapes).toEqual({
      36: { length: 1.5 },
    });
    expect(set({ 36: { tune: 0, body: 0, fall: 1 } }).tracks).toEqual(song.tracks);
    expect(serializeProject(song)).not.toContain('drumShapes');
    const wrong: unknown[] = [
      { 36: { tune: 12.1 } },
      { 36: { tune: -13 } },
      { 36: { length: 0.2 } },
      { 36: { length: 4.5 } },
      { 36: { body: 13 } },
      { 36: { fall: 5 } },
      { 36: { length: 'long' } },
      { 36: { decay: 1 } },
      { 38: { body: 3 } },
      { 35: { tune: 1 } },
      { 36: { tone: 1 } },
      { 39: { tune: 1 } },
      { 42: { body: 1 } },
      { 44: { tune: 1 } },
      { 46: { tone: 12.5 } },
      { toString: { tune: 1 } },
      { 36: 2 },
    ];
    for (const shape of wrong)
      expect(() => set(shape), JSON.stringify(shape)).toThrow(
        /drum (shape|control|tune|length|body|fall|tone)/,
      );
    const locked = edit(song, { type: 'set-track-lock', trackId: 'drums', locked: true });
    expect(() => edit(locked, { type: 'set-drum-shapes', trackId: 'drums', shapes })).toThrow(
      /locked/,
    );
  });

  it('plays one pattern alone from the start', () => {
    const pattern = song.patterns.find(({ id }) => id === 'pattern-bass-3')!;
    const alone = patternSong(song, 'bass', pattern.id)!;
    expect(alone.duration).toBe(pattern.lengthTicks);
    expect(alone.tracks.map(({ id }) => id)).toEqual(song.tracks.map(({ id }) => id));
    expect(alone.tracks.map(({ notes }) => notes.length > 0)).toEqual([false, true, false]);
    expect(alone.tracks[1].notes[0].tick).toBe(
      Math.min(...pattern.notes.map(({ startTick }) => startTick)),
    );
    expect(patternSong(song, 'bass', 'missing')).toBeUndefined();
  });

  it('writes random patterns in the key of the project', () => {
    const key = { root: 9, mode: 'minor' } as const;
    for (let seed = 0; seed < 50; seed++) {
      const bass = randomAcidNotes('bass', seed, key, 480);
      expect(bass).toEqual(randomAcidNotes('bass', seed, key, 480));
      expect(bass.length).toBeGreaterThan(0);
      for (const { pitch } of bass)
        expect([0, 1, 2, 3, 5, 7, 8, 10]).toContain((pitch - key.root) % 12);
      const wide = randomAcidNotes('bass', seed, key, 960);
      expect(wide.map(({ startTick }) => startTick)).toEqual(
        bass.map(({ startTick }) => startTick * 2),
      );
      for (const note of randomAcidNotes('drums', seed, key, 480))
        expect(note.startTick + note.durationTicks).toBeLessThanOrEqual(BAR);
    }
  });
});
