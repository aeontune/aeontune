import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { applyProjectEdit } from './project-edits.js';
import { commitProjectEdit, createProjectHistory, undoProjectEdit } from './project-edits.js';
import type { ProjectChange } from './project-edits.js';
import { compileProject, parseProjectJson, serializeProject, validateProject } from './project.js';
import type { Project } from './project.js';
import { createEditRequest } from './ai-edit.js';
import {
  evenSlices,
  guessBeats,
  LOOP_PPQ,
  loopBpm,
  loopPattern,
  MAX_LOOPS,
  MAX_SLICES,
  recutLoop,
  resizedLoop,
  slicesAt,
  trackLoops,
} from './sampler.js';
import type { SamplerLoop } from './sampler.js';
import { transients } from './transients.js';

const RATE = 44_100;
const FRAMES = 88_200;
const asset = {
  id: 'audio-1',
  name: 'Loop',
  file: { sha256: 'a'.repeat(64), bytes: 1000, format: 'wav' as const },
  frames: FRAMES,
  sampleRate: RATE,
  channels: 1,
  peaks: [9],
};
const loop: SamplerLoop = {
  audioId: 'audio-1',
  start: 0,
  frames: FRAMES,
  lengthTicks: 4 * LOOP_PPQ,
  source: 'transients',
  sensitivity: 0.7,
  slices: slicesAt([0, 22_050, 44_100, 55_125], FRAMES, 4 * LOOP_PPQ),
};
let ids = 0;
const newId = (kind: string) => `${kind}-new-${ids++}`;
const edit = (project: Project, change: ProjectChange) =>
  applyProjectEdit(project, { expectedRevision: project.revisionId, ...change });

function samplerProject() {
  const project = composeProject({ ...DEFAULT_BRIEF, bpm: 120 }, 'song');
  return edit(project, {
    type: 'add-track',
    track: {
      id: 'sampler',
      name: 'Loop',
      kind: 'midi',
      role: 'instrument',
      editor: 'piano',
      presetId: 'sampo',
      channel: 0,
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
      locked: false,
    },
  });
}
const loaded = (project = samplerProject()) =>
  edit(project, {
    type: 'set-track-sampler',
    trackId: 'sampler',
    sampler: loop,
    audio: asset,
    place: { pattern: loopPattern(loop, project, 'sampler', newId), startTick: 0 },
  });
const pattern = (project: Project) =>
  project.patterns.find(({ trackId }) => trackId === 'sampler')!;
const track = (project: Project) => project.tracks.find(({ id }) => id === 'sampler')!;

describe('slices of a loop', () => {
  it('end where the next one starts and keep their share of the length', () => {
    expect(loop.slices.map(({ frames }) => frames)).toEqual([22_050, 22_050, 11_025, 33_075]);
    expect(loop.slices.map(({ tick }) => tick / LOOP_PPQ)).toEqual([0, 1, 2, 2.5]);
    expect(resizedLoop(loop, 8 * LOOP_PPQ).slices.map(({ tick }) => tick / LOOP_PPQ)).toEqual([
      0, 2, 4, 5,
    ]);
    expect(loopBpm(loop, RATE)).toBe(120);
  });

  it('can be even, with no more slices than keys', () => {
    expect(evenSlices(FRAMES, 4 * LOOP_PPQ, 8)).toHaveLength(8);
    expect(evenSlices(FRAMES, 3.5 * LOOP_PPQ, 4).at(-1)).toMatchObject({ tick: 3 * LOOP_PPQ });
    expect(evenSlices(FRAMES * 8, 32 * LOOP_PPQ, 16)).toHaveLength(MAX_SLICES);
  });

  it('keep their settings where a new cut starts at the same place', () => {
    const set = {
      ...loop,
      slices: loop.slices.map((slice, index) => (index === 1 ? { ...slice, pitch: 7 } : slice)),
    };
    const cut = recutLoop(set, '1/8', 0.7, []);
    expect(cut.source).toBe('1/8');
    expect(cut.slices.map(({ pitch }) => pitch)).toEqual([
      undefined,
      undefined,
      7,
      ...new Array(5).fill(undefined),
    ]);
  });

  it('guesses a length that is close to the tempo of the project', () => {
    expect(guessBeats(2, 120)).toBe(4);
    expect(guessBeats(2.2, 128)).toBe(4);
    expect(guessBeats(7.5, 125)).toBe(16);
    expect(guessBeats(0.01, 120)).toBe(1);
    expect(guessBeats(110, 180)).toBe(64);
  });
});

describe('transients', () => {
  const hits = [0, 11_025, 22_050, 38_000, 60_000];
  const drums = Float32Array.from({ length: FRAMES }, (_, frame) => {
    const at = hits.filter((hit) => hit <= frame).at(-1)!;
    const level = hits.indexOf(at) % 2 ? 0.3 : 0.9;
    return level * Math.sin((frame - at) * 0.3) * Math.exp(-(frame - at) / 2500);
  });

  it('finds the hits of a loop within two milliseconds', () => {
    const found = transients([drums], RATE, 0.7);
    expect(found).toHaveLength(hits.length);
    found.forEach((frame, index) => expect(Math.abs(frame - hits[index])).toBeLessThan(88));
  });

  it('finds the hits of one side, and one slice in silence or without sensitivity', () => {
    const silent = new Float32Array(FRAMES);
    expect(transients([silent, drums], RATE, 0.7)).toHaveLength(hits.length);
    expect(transients([silent], RATE, 1)).toEqual([0]);
    expect(transients([drums], RATE, 0)).toEqual([0]);
  });
});

describe('a sampler in a project', () => {
  it('takes its loop, the recording and a pattern in one edit', () => {
    const before = samplerProject();
    const project = loaded(before);
    expect(project.revisionId).toBe(before.revisionId + 1);
    expect(project.audio).toEqual([asset]);
    const { ppq } = project;
    const notes = compileProject(project).tracks.find(({ id }) => id === 'sampler')!.notes;
    expect(notes.map(({ pitch, tick, duration }) => [pitch, tick / ppq, duration / ppq])).toEqual([
      [36, 0, 1],
      [37, 1, 1],
      [38, 2, 0.5],
      [39, 2.5, 1.5],
    ]);
    expect(parseProjectJson(serializeProject(project))).toEqual(project);
  });

  it('writes an untouched pattern again when the slices or the length change', () => {
    const project = loaded();
    const next = edit(project, {
      type: 'set-track-sampler',
      trackId: 'sampler',
      sampler: recutLoop(loop, '1/8', 0.7, []),
    });
    expect(pattern(next).notes).toHaveLength(8);
    const long = edit(project, {
      type: 'set-track-sampler',
      trackId: 'sampler',
      sampler: resizedLoop(loop, 8 * LOOP_PPQ),
    });
    expect(pattern(long).lengthTicks).toBe(8 * project.ppq);
    expect(pattern(long).notes.map(({ startTick }) => startTick / project.ppq)).toEqual([
      0, 2, 4, 5,
    ]);
  });

  it('leaves a pattern that the user changed or locked', () => {
    const project = loaded();
    const { id, notes: written } = pattern(project);
    for (const change of [
      { type: 'delete', noteId: written[1].id } as const,
      { type: 'set-note-lock', noteId: written[1].id, locked: true } as const,
    ]) {
      const touched = edit(project, {
        type: 'edit-notes',
        patternId: id,
        source: 'user',
        changes: [change],
      });
      const next = edit(touched, {
        type: 'set-track-sampler',
        trackId: 'sampler',
        sampler: recutLoop(loop, '1/8', 0.7, []),
      });
      expect(next.patterns).toEqual(touched.patterns);
    }
  });

  it('drops the loop and its recording with the instrument or the track', () => {
    const project = loaded();
    const synth = edit(project, { type: 'set-track-sound', trackId: 'sampler', presetId: 'otava' });
    expect(track(synth).sampler).toBeUndefined();
    expect(synth.audio).toBeUndefined();
    expect(edit(project, { type: 'delete-track', trackId: 'sampler' }).audio).toBeUndefined();
    // Another sound of the same instrument keeps it.
    const same = edit(project, {
      type: 'set-track-patch',
      trackId: 'sampler',
      patch: { program: 'tight', values: {} },
    });
    expect(track(same).sampler).toEqual(loop);
  });

  it('refuses locked tracks, unknown recordings and slices outside them', () => {
    const project = loaded();
    const locked = edit(project, { type: 'set-track-lock', trackId: 'sampler', locked: true });
    const set = (sampler: SamplerLoop): ProjectChange => ({
      type: 'set-track-sampler',
      trackId: 'sampler',
      sampler,
    });
    expect(() => edit(locked, set(loop))).toThrow('locked');
    expect(() => edit(project, set({ ...loop, audioId: 'other' }))).toThrow('recording');
    expect(() => edit(project, set({ ...loop, slices: [] }))).toThrow('slices');
    expect(() =>
      edit(project, set({ ...loop, slices: [{ start: FRAMES - 1, frames: 2, tick: 0 }] })),
    ).toThrow('slice outside');
    expect(() =>
      validateProject({
        ...project,
        tracks: project.tracks.map((item) =>
          item.id === 'sampler' ? { ...item, presetId: 'otava' } : item,
        ),
      }),
    ).toThrow('sampler track');
  });

  it('is not offered to the assistant', () => {
    const project = loaded();
    const scope = {
      trackIds: ['sampler'],
      startTick: 0,
      durationTicks: project.ppq * 4,
      chords: false,
    };
    expect(() => createEditRequest(project, scope, 'More hats')).toThrow('slice sampler');
  });
});

describe('several loops on one track', () => {
  /** A fill of two beats with three slices, cut from the same recording */
  const fill: SamplerLoop = {
    ...loop,
    name: 'Fill',
    start: 44_100,
    frames: 44_100,
    lengthTicks: 2 * LOOP_PPQ,
    slices: slicesAt([0, 11_025, 22_050], 44_100, 2 * LOOP_PPQ).map((slice) => ({
      ...slice,
      start: slice.start + 44_100,
    })),
  };
  const other = { ...asset, id: 'audio-2', name: 'Other' };
  /** The loop at bar 1, the fill at bar 2 and a third loop with another recording at bar 3 */
  function three() {
    let project = loaded();
    for (const [index, [loopId, sampler, audio]] of (
      [
        ['fill', fill, undefined],
        ['third', { ...loop, audioId: 'audio-2' }, other],
      ] as const
    ).entries())
      project = edit(project, {
        type: 'set-track-sampler',
        trackId: 'sampler',
        loopId,
        sampler,
        audio,
        place: {
          pattern: loopPattern(sampler, project, 'sampler', newId, loopId),
          startTick: (index + 1) * 4 * project.ppq,
        },
      });
    return project;
  }
  const bank = (project: Project) =>
    project.patterns.filter(({ trackId }) => trackId === 'sampler');
  const notesOf = (project: Project) =>
    compileProject(project).tracks.find(({ id }) => id === 'sampler')!.notes;
  const played = (project: Project) => notesOf(project).map((note) => note.loop ?? '');
  const clipAt = (project: Project, bar: number) =>
    project.clips.find(
      ({ trackId, startTick }) => trackId === 'sampler' && startTick === bar * 4 * project.ppq,
    )!;

  it('are saved with the project, and each note says which one it plays', () => {
    const project = three();
    expect([...trackLoops(track(project)).keys()]).toEqual(['', 'fill', 'third']);
    expect(track(project).sampler).toEqual(loop);
    expect(project.audio).toEqual([asset, other]);
    expect(bank(project).map(({ loopId }) => loopId)).toEqual([undefined, 'fill', 'third']);
    expect(new Set(played(project))).toEqual(new Set(['', 'fill', 'third']));
    // Every loop starts at the same key.
    expect(notesOf(project).filter(({ pitch }) => pitch === 36).length).toBeGreaterThanOrEqual(3);
    expect(parseProjectJson(serializeProject(project))).toEqual(project);
  });

  it('leave a project with one loop as it was', () => {
    const project = loaded();
    expect(serializeProject(project)).not.toMatch(/moreLoops|loopId/);
    expect(notesOf(project).every((note) => !('loop' in note))).toBe(true);
  });

  it('are followed only by their own patterns', () => {
    const project = three();
    const next = edit(project, {
      type: 'set-track-sampler',
      trackId: 'sampler',
      loopId: 'fill',
      sampler: recutLoop(fill, '1/16', 0.7, []),
    });
    expect(bank(next).map(({ notes }) => notes.length)).toEqual([4, 8, 4]);
    expect(bank(next)[0]).toEqual(bank(project)[0]);
    expect(bank(next)[2]).toEqual(bank(project)[2]);
  });

  it('can be renamed without a change to the notes', () => {
    const project = three();
    const { id, notes } = bank(project)[1];
    const softer = edit(project, {
      type: 'edit-notes',
      patternId: id,
      source: 'user',
      changes: [{ type: 'update', noteId: notes[0].id, fields: { velocity: 40 } }],
    });
    const next = edit(softer, {
      type: 'set-track-sampler',
      trackId: 'sampler',
      loopId: 'fill',
      sampler: { ...fill, name: 'Ending' },
    });
    expect(trackLoops(track(next)).get('fill')!.name).toBe('Ending');
    expect(next.patterns).toEqual(softer.patterns);
  });

  it('stay with a pattern that is copied, resized or cut', () => {
    const project = three();
    const clip = clipAt(project, 1);
    const copy = edit(project, {
      type: 'duplicate-clip',
      clipId: clip.id,
      startTick: 16 * project.ppq,
    });
    expect(copy.patterns.at(-1)).toMatchObject({ loopId: 'fill' });
    const shared = edit(project, {
      type: 'place-pattern',
      trackId: 'sampler',
      startTick: 16 * project.ppq,
      patternId: clip.patternId,
    });
    // Both make a pattern of their own for the clip, because another clip plays it too.
    const long = edit(shared, {
      type: 'resize-clip',
      clipId: clip.id,
      durationTicks: 8 * project.ppq,
    });
    expect(long.patterns.at(-1)).toMatchObject({ loopId: 'fill', lengthTicks: 8 * project.ppq });
    const note = shared.patterns.find(({ id }) => id === clip.patternId)!.notes[0];
    const own = edit(shared, {
      type: 'edit-notes',
      clipId: clip.id,
      source: 'user',
      changes: [{ type: 'delete', noteId: note.id }],
    });
    expect(own.patterns.at(-1)).toMatchObject({ loopId: 'fill' });
    // A range that ends inside a pattern cuts it, and the rest keeps its loop.
    const twoBars = edit(project, {
      type: 'set-pattern-length',
      patternId: clipAt(project, 2).patternId,
      lengthTicks: 8 * project.ppq,
    });
    const cut = edit(twoBars, {
      type: 'replace-range',
      startTick: 8 * project.ppq,
      durationTicks: 4 * project.ppq,
      tracks: [{ trackId: 'sampler', notes: [] }],
    });
    const rest = clipAt(cut, 3);
    expect(cut.patterns.find(({ id }) => id === rest.patternId)).toMatchObject({ loopId: 'third' });
  });

  it('are chosen by a clip or a pattern, whose untouched notes are written again', () => {
    const project = three();
    const clip = clipAt(project, 0);
    const next = edit(project, { type: 'set-pattern-loop', clipId: clip.id, loopId: 'fill' });
    expect(bank(next)[0]).toMatchObject({ id: clip.patternId, loopId: 'fill' });
    expect(bank(next)[0].notes).toHaveLength(3);
    expect(bank(next)[0].lengthTicks).toBe(2 * project.ppq);
    // Back to the first loop
    const back = edit(next, { type: 'set-pattern-loop', patternId: clip.patternId });
    expect(bank(back)[0].loopId).toBeUndefined();
    expect(bank(back)[0].notes).toHaveLength(4);
    expect(() => edit(back, { type: 'set-pattern-loop', patternId: clip.patternId })).toThrow(
      'already',
    );
    expect(() =>
      edit(project, { type: 'set-pattern-loop', clipId: clip.id, loopId: 'none' }),
    ).toThrow('Unknown loop');
  });

  it('are chosen without a change to notes that the user edited, and for one clip alone', () => {
    const project = three();
    const { patternId, id } = clipAt(project, 0);
    const { notes } = bank(project)[0];
    const edited = edit(project, {
      type: 'edit-notes',
      patternId,
      source: 'user',
      changes: [{ type: 'delete', noteId: notes[3].id }],
    });
    const twice = edit(edited, {
      type: 'place-pattern',
      trackId: 'sampler',
      startTick: 16 * project.ppq,
      patternId,
    });
    const next = edit(twice, { type: 'set-pattern-loop', clipId: id, loopId: 'fill' });
    const mine = next.patterns.find((item) => item.id === clipAt(next, 0).patternId)!;
    expect(mine.id).not.toBe(patternId);
    expect(mine.loopId).toBe('fill');
    expect(mine.notes.map(({ pitch }) => pitch)).toEqual([36, 37, 38]);
    expect(clipAt(next, 4).patternId).toBe(patternId);
    expect(next.patterns.find((item) => item.id === patternId)!.loopId).toBeUndefined();
    const locked = edit(project, {
      type: 'edit-notes',
      patternId,
      source: 'user',
      changes: [{ type: 'set-note-lock', noteId: notes[0].id, locked: true }],
    });
    expect(() => edit(locked, { type: 'set-pattern-loop', clipId: id, loopId: 'fill' })).toThrow(
      'locked',
    );
  });

  it('are removed with their patterns only when the edit says so, and come back with undo', () => {
    const project = three();
    const remove = { type: 'remove-track-loop', trackId: 'sampler', loopId: 'third' } as const;
    expect(() => edit(project, remove)).toThrow('still play');
    const history = commitProjectEdit(createProjectHistory(project), {
      ...remove,
      withPatterns: true,
      expectedRevision: project.revisionId,
    });
    const next = history.current;
    expect([...trackLoops(track(next)).keys()]).toEqual(['', 'fill']);
    expect(next.audio).toEqual([asset]);
    expect(clipAt(next, 2)).toBeUndefined();
    expect(bank(next).map(({ id }) => id)).toEqual(
      bank(project)
        .slice(0, 2)
        .map(({ id }) => id),
    );
    const undone = undoProjectEdit(history, next.revisionId).current;
    expect({ ...undone, revisionId: project.revisionId }).toEqual(project);
  });

  it('are removed without a question while no pattern plays them', () => {
    const project = three();
    const free = edit(project, {
      type: 'delete-pattern',
      patternId: clipAt(project, 1).patternId,
    });
    const next = edit(free, { type: 'remove-track-loop', trackId: 'sampler', loopId: 'fill' });
    expect([...trackLoops(track(next)).keys()]).toEqual(['', 'third']);
    expect(next.patterns).toEqual(free.patterns);
  });

  it('give the place of the first loop to the next one', () => {
    const project = three();
    const next = edit(project, {
      type: 'remove-track-loop',
      trackId: 'sampler',
      withPatterns: true,
    });
    expect(track(next).sampler).toEqual(fill);
    expect([...trackLoops(track(next)).keys()]).toEqual(['', 'third']);
    expect(bank(next).map(({ loopId }) => loopId)).toEqual([undefined, 'third']);
    let last = next;
    for (let count = 0; count < 2; count++)
      last = edit(last, { type: 'remove-track-loop', trackId: 'sampler', withPatterns: true });
    expect(track(last).sampler).toBeUndefined();
    expect(last.audio).toBeUndefined();
    expect(bank(last)).toEqual([]);
  });

  it('protect locked notes and locked tracks', () => {
    const project = three();
    const { id, notes } = bank(project)[1];
    const remove = {
      type: 'remove-track-loop',
      trackId: 'sampler',
      loopId: 'fill',
      withPatterns: true,
    } as const;
    const note = edit(project, {
      type: 'edit-notes',
      patternId: id,
      source: 'user',
      changes: [{ type: 'set-note-lock', noteId: notes[0].id, locked: true }],
    });
    expect(() => edit(note, remove)).toThrow('locked notes');
    const locked = edit(project, { type: 'set-track-lock', trackId: 'sampler', locked: true });
    expect(() => edit(locked, remove)).toThrow('locked track');
    expect(() => edit(locked, { type: 'set-pattern-loop', patternId: id })).toThrow('locked track');
  });

  it('leave a pattern that another track plays, which then plays the first loop there', () => {
    const project = three();
    const second = edit(project, {
      type: 'add-track',
      track: { ...track(project), id: 'second', moreLoops: undefined, channel: 1 },
    });
    const { patternId } = clipAt(second, 1);
    const both = edit(second, {
      type: 'add-clip',
      clip: { ...clipAt(second, 1), id: 'clip-second', trackId: 'second' },
    });
    const there = (project: Project) =>
      compileProject(project).tracks.find(({ id }) => id === 'second')!.notes;
    // The clip of a bar plays the pattern of two beats twice.
    expect(there(both)).toHaveLength(6);
    expect(there(both).every(({ loop }) => loop === undefined)).toBe(true);
    for (const change of [
      { type: 'remove-track-loop', trackId: 'sampler', loopId: 'fill', withPatterns: true },
      { type: 'delete-track', trackId: 'sampler' },
      { type: 'set-track-sound', trackId: 'sampler', presetId: 'otava' },
    ] as const) {
      const next = edit(both, change);
      expect(next.patterns.find(({ id }) => id === patternId)!.loopId).toBeUndefined();
      expect(there(next)).toEqual(there(both));
    }
  });

  it('are refused without a first one, without their recording and beyond the limit', () => {
    const project = three();
    const change = (fields: object) => ({
      ...project,
      tracks: project.tracks.map((item) => (item.id === 'sampler' ? { ...item, ...fields } : item)),
    });
    expect(() => validateProject(change({ sampler: undefined }))).toThrow('sampler loops');
    expect(() => validateProject(change({ moreLoops: undefined }))).toThrow('pattern loop');
    expect(() => validateProject({ ...project, audio: [asset] })).toThrow('sampler recording');
    const many = (count: number) =>
      change({
        moreLoops: [
          ...track(project).moreLoops!,
          ...Array.from({ length: count }, (_, index) => ({ ...fill, id: `more-${index}` })),
        ],
      });
    expect(() => validateProject(many(MAX_LOOPS - 3))).not.toThrow();
    expect(() => validateProject(many(MAX_LOOPS - 2))).toThrow('sampler loops');
    expect(() => validateProject(change({ moreLoops: [{ ...fill, id: 'sampler' }] }))).toThrow(
      'duplicate ID',
    );
  });
});
