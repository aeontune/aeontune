import { describe, expect, it } from 'vitest';
import { automationValue, mergeAutomation } from './automation.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import { compileProject, validateProject } from './project.js';
import type { Pattern } from './project.js';

describe('timeline patterns and track automation', () => {
  const song = composeProject(DEFAULT_BRIEF, 'timeline-fixture');
  const bass = song.tracks[3];
  const clip = song.clips.find((clip) => clip.trackId === bass.id)!;

  it('renames a track without changing clip references and supports undo', () => {
    const edited = commitProjectEdit(createProjectHistory(song), {
      type: 'rename-track',
      trackId: bass.id,
      name: 'Warehouse bass',
      expectedRevision: song.revisionId,
    });
    expect(edited.current.tracks[3].name).toBe('Warehouse bass');
    expect(edited.current.clips).toEqual(song.clips);
    expect(undoProjectEdit(edited, edited.current.revisionId).current.tracks[3].name).toBe(
      bass.name,
    );
    const locked = applyProjectEdit(song, {
      type: 'set-track-lock',
      trackId: bass.id,
      locked: true,
      expectedRevision: song.revisionId,
    });
    expect(() =>
      applyProjectEdit(locked, {
        type: 'rename-track',
        trackId: bass.id,
        name: 'New',
        expectedRevision: locked.revisionId,
      }),
    ).toThrow(/locked track/);
  });

  it('round-trips saved sounds and automation and undoes a recording', () => {
    const history = createProjectHistory(song);
    const sound = commitProjectEdit(history, {
      type: 'set-track-sound',
      trackId: bass.id,
      presetId: 'acid',
      expectedRevision: song.revisionId,
    });
    const automation = {
      cutoff: [
        { tick: 120, value: 0.2 },
        { tick: 480, value: 0.75 },
      ],
    };
    const recorded = commitProjectEdit(sound, {
      type: 'set-track-automation',
      trackId: bass.id,
      automation,
      expectedRevision: sound.current.revisionId,
    });
    const parsed = validateProject(JSON.parse(JSON.stringify(recorded.current)));
    expect(parsed.tracks[3]).toMatchObject({ presetId: 'acid', automation });
    expect(
      undoProjectEdit(recorded, recorded.current.revisionId).current.tracks[3].automation,
    ).toBeUndefined();
    expect(() =>
      validateProject({
        ...parsed,
        tracks: [
          {
            ...bass,
            automation: {
              cutoff: [
                { tick: 2, value: 0 },
                { tick: 2, value: 1 },
              ],
            },
          },
          ...parsed.tracks.filter((track) => track.id !== bass.id),
        ],
      }),
    ).toThrow('automation tick');
  });

  it('rejects cross-type placements and changes to locked tracks', () => {
    const pattern: Pattern = { id: 'test-mono', type: 'mono', lengthTicks: 480, notes: [] };
    expect(() =>
      applyProjectEdit(song, {
        type: 'add-clip',
        expectedRevision: song.revisionId,
        pattern,
        clip: {
          ...clip,
          id: 'test-placement',
          patternId: pattern.id,
          trackId: song.tracks[0].id,
        },
      }),
    ).toThrow('pattern and track type');
    const locked = applyProjectEdit(song, {
      type: 'set-track-lock',
      trackId: bass.id,
      locked: true,
      expectedRevision: song.revisionId,
    });
    expect(() =>
      applyProjectEdit(locked, {
        type: 'set-track-automation',
        trackId: bass.id,
        automation: {},
        expectedRevision: locked.revisionId,
      }),
    ).toThrow(/locked track/);
  });

  it('compiles mono notes with no overlap without rewriting their source', () => {
    const pattern: Pattern = {
      id: 'test-mono',
      type: 'mono',
      lengthTicks: 480,
      notes: [
        {
          id: 'note-left',
          pitch: 40,
          velocity: 100,
          origin: 'user',
          locked: false,
          startTick: 0,
          durationTicks: 240,
        },
        {
          id: 'note-right',
          pitch: 45,
          velocity: 100,
          origin: 'user',
          locked: false,
          startTick: 120,
          durationTicks: 240,
        },
      ],
    };
    const edited = validateProject({
      ...song,
      patterns: [pattern],
      clips: [
        {
          ...clip,
          startTick: 0,
          patternId: pattern.id,
          durationTicks: 480,
          repeat: false,
          transpose: 0,
        },
      ],
    });
    expect(
      compileProject(edited).tracks[3].notes.map((n) => [n.pitch, n.duration, n.slideFrom]),
    ).toEqual([
      [40, 120, undefined],
      [45, 240, 40],
    ]);
    expect(edited.patterns[0].notes[0].durationTicks).toBe(240);
  });

  it('merges takes by tick and interpolates between points', () => {
    const points = mergeAutomation(
      [
        { tick: 480, value: 0.2 },
        { tick: 900, value: 0.8 },
      ],
      new Map([
        [120, 0.2],
        [480, 0.6],
      ]),
    );
    expect(points).toEqual([
      { tick: 120, value: 0.2 },
      { tick: 480, value: 0.6 },
      { tick: 900, value: 0.8 },
    ]);
    expect(automationValue(points, 100, 1)).toBe(1);
    expect(automationValue(points, 300, 1)).toBeCloseTo(0.4);
    expect(automationValue(points, 1000, 1)).toBe(0.8);
  });
});
