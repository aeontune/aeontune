import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { applyProjectEdit } from './project-edits.js';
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
  MAX_SLICES,
  recutLoop,
  resizedLoop,
  slicesAt,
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
