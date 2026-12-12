import { describe, expect, it } from 'vitest';
import { exportMidi } from './midi.js';
import { compose, composeProject, DEFAULT_BRIEF, GENRES } from './music.js';
import { compileProject, parseProjectJson, serializeProject, validateProject } from './project.js';
import type { Project, ProjectTrack } from './project.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  redoProjectEdit,
  undoProjectEdit,
} from './project-edits.js';
import type { ProjectEdit } from './project-edits.js';

function projectFixture(): Project {
  const track = (id: string, channel: number): ProjectTrack => ({
    id,
    channel,
    name: id,
    kind: 'midi',
    role: 'bass',
    presetId: null,
    muted: false,
    solo: false,
    gain: 1,
    pan: 0,
    locked: false,
  });
  return {
    projectId: 'fixture',
    schemaVersion: 1,
    revisionId: 0,
    title: 'Fixture',
    durationTicks: 1_920,
    ppq: 480,
    tempoMap: [{ startTick: 0, bpm: 124 }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: { root: 5, mode: 'minor' },
    tracks: [track('track-a', 0), track('track-b', 9)],
    harmony: [
      {
        id: 'chord-a',
        startTick: 0,
        durationTicks: 480,
        root: 5,
        quality: 'minor',
        extensions: [],
        inversion: 0,
      },
    ],
    sections: [
      {
        id: 'section-a',
        label: 'Intro',
        role: 'intro',
        startTick: 0,
        durationTicks: 960,
        energy: 0.5,
        chordIds: ['chord-a'],
      },
    ],
    patterns: [
      {
        id: 'pattern-a',
        lengthTicks: 480,
        notes: [
          {
            id: 'note-a',
            pitch: 60,
            velocity: 100,
            startTick: 0,
            durationTicks: 120,
            origin: 'generated',
            locked: false,
          },
          {
            id: 'note-b',
            pitch: 61,
            velocity: 80,
            startTick: 420,
            durationTicks: 60,
            origin: 'user',
            locked: true,
          },
        ],
      },
    ],
    clips: [
      {
        id: 'clip-a',
        trackId: 'track-a',
        patternId: 'pattern-a',
        startTick: 240,
        durationTicks: 550,
        repeat: true,
        transpose: 2,
      },
      {
        id: 'clip-b',
        trackId: 'track-b',
        patternId: 'pattern-a',
        startTick: 960,
        durationTicks: 960,
        repeat: false,
        transpose: 0,
      },
    ],
  };
}

const noteEdit = {
  type: 'edit-notes',
  expectedRevision: 0,
  clipId: 'clip-a',
  source: 'user',
  changes: [{ type: 'update', noteId: 'note-a', fields: { pitch: 65 } }],
} satisfies ProjectEdit;

describe('versioned projects', () => {
  it('round-trips the native JSON and preserves stable identities', () => {
    const project = projectFixture();
    const json = serializeProject(project);
    expect(parseProjectJson(json)).toEqual(project);
    expect(serializeProject(parseProjectJson(json))).toBe(json);
    const generated = composeProject(DEFAULT_BRIEF, 'realized');
    expect(composeProject(DEFAULT_BRIEF, 'realized')).toEqual(generated);
    expect(parseProjectJson(serializeProject(generated))).toEqual(generated);
    expect(generated.sections[0].chordIds[0]).toBe(generated.harmony[0].id);
  });

  it('rejects unknown schema versions and non-integer placement', () => {
    const project = projectFixture();
    expect(() => parseProjectJson('{')).toThrow();
    expect(() => validateProject({ ...project, schemaVersion: 2 })).toThrow(/schema version/);
    expect(() => validateProject({ ...project, durationTicks: 1.5 })).toThrow(/duration/);
    expect(() => validateProject({ ...project, tempoMap: [] })).toThrow(/tempo/);
    expect(() =>
      validateProject({ ...project, meterMap: [{ startTick: 0, numerator: 3, denominator: 4 }] }),
    ).toThrow(/meter/);
    expect(() =>
      validateProject({ ...project, clips: [{ ...project.clips[0], startTick: 0.5 }] }),
    ).toThrow(/clip start/);
  });

  it('rejects broken references, duplicate IDs and invalid note and clip boundaries', () => {
    const project = projectFixture();
    const validateClip = (clip: object) =>
      validateProject({ ...project, clips: [{ ...project.clips[0], ...clip }] });
    expect(() => validateClip({ trackId: 'missing' })).toThrow(/clip reference/);
    expect(() => validateClip({ patternId: 'missing' })).toThrow(/clip reference/);
    expect(() => validateClip({ id: project.tracks[0].id })).toThrow(/duplicate ID/);
    expect(() => validateClip({ durationTicks: project.durationTicks })).toThrow(/clip duration/);
    expect(() => validateClip({ transpose: 70 })).toThrow(/transposed pitch/);
    const validateNote = (note: object) =>
      validateProject({
        ...project,
        patterns: [
          { ...project.patterns[0], notes: [{ ...project.patterns[0].notes[0], ...note }] },
        ],
      });
    expect(() => validateNote({ pitch: 128 })).toThrow(/pitch/);
    expect(() => validateNote({ velocity: 0 })).toThrow(/velocity/);
    expect(() => validateNote({ startTick: 479, durationTicks: 2 })).toThrow(/note duration/);
    expect(() =>
      validateProject({
        ...project,
        sections: [{ ...project.sections[0], chordIds: ['missing'] }],
      }),
    ).toThrow(/section chord reference/);
    expect(() =>
      validateProject({ ...project, harmony: [{ ...project.harmony[0], startTick: 900 }] }),
    ).toThrow(/section chord reference/);
  });

  it('expands reusable patterns, clips repeated note tails and transposes without changing the source', () => {
    const project = projectFixture();
    const before = serializeProject(project);
    const output = compileProject(project);
    expect(output.tracks[0].notes).toEqual([
      { pitch: 62, velocity: 100, tick: 240, duration: 120 },
      { pitch: 63, velocity: 80, tick: 660, duration: 60 },
      { pitch: 62, velocity: 100, tick: 720, duration: 70 },
    ]);
    expect(output.tracks[1].notes.map(({ tick }) => tick)).toEqual([960, 1_380]);
    expect(output.sections[0]).toEqual({ id: 'section-a', name: 'Intro', tick: 0, duration: 960 });
    expect(serializeProject(project)).toBe(before);
  });

  it.each(GENRES)('keeps existing Standard MIDI bytes for %s', (genre) => {
    for (const barsPerSection of [8, 16, 32] as const) {
      const brief = { ...DEFAULT_BRIEF, genre, barsPerSection, root: 11 };
      expect(
        Buffer.from(exportMidi(composeProject(brief, 'legacy-parity'))).equals(
          exportMidi(compose(brief)),
        ),
      ).toBe(true);
    }
  });
});

describe('project transactions', () => {
  it('forks a shared pattern by default and preserves unrelated tracks and source identities', () => {
    const project = projectFixture();
    const before = serializeProject(project);
    const edited = applyProjectEdit(project, noteEdit);
    expect(applyProjectEdit(project, noteEdit)).toEqual(edited);
    expect(edited.revisionId).toBe(1);
    expect(edited.tracks).toEqual(project.tracks);
    expect(edited.clips[1]).toEqual(project.clips[1]);
    expect(edited.patterns[0]).toEqual(project.patterns[0]);
    expect(edited.clips[0].patternId).toBe(edited.patterns[1].id);
    expect(edited.patterns[1].notes[0]).toMatchObject({ pitch: 65, origin: 'user' });
    expect(edited.patterns[1].notes[0].id).not.toBe(project.patterns[0].notes[0].id);
    expect(edited.patterns[1].notes[1]).toMatchObject({ pitch: 61, locked: true, origin: 'user' });
    expect(compileProject(edited).tracks[1]).toEqual(compileProject(project).tracks[1]);
    expect(serializeProject(project)).toBe(before);
  });

  it('edits a shared pattern only by explicit request and protects all locked tracks', () => {
    const project = projectFixture();
    const shared = applyProjectEdit(project, { ...noteEdit, patternMode: 'shared' });
    expect(shared.patterns).toHaveLength(1);
    expect(shared.patterns[0].notes[0].id).toBe('note-a');
    expect(compileProject(shared).tracks[1].notes[0].pitch).toBe(65);
    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId: 'track-b',
      locked: true,
    });
    expect(() =>
      applyProjectEdit(locked, { ...noteEdit, expectedRevision: 1, patternMode: 'shared' }),
    ).toThrow(/locked track/);
    expect(() =>
      applyProjectEdit(locked, { ...noteEdit, expectedRevision: 1, clipId: 'clip-b' }),
    ).toThrow(/locked track/);
    expect(applyProjectEdit(locked, { ...noteEdit, expectedRevision: 1 }).clips[1]).toEqual(
      locked.clips[1],
    );
  });

  it('protects locked notes and protects manual notes from generation after unlock', () => {
    const project = projectFixture();
    const deletion = { type: 'delete', noteId: 'note-b' } as const;
    expect(() => applyProjectEdit(project, { ...noteEdit, changes: [deletion] })).toThrow(
      /protected note/,
    );
    const unlocked = applyProjectEdit(project, {
      ...noteEdit,
      patternMode: 'shared',
      changes: [{ type: 'set-note-lock', noteId: 'note-b', locked: false }],
    });
    expect(() =>
      applyProjectEdit(unlocked, {
        ...noteEdit,
        expectedRevision: 1,
        source: 'generator',
        changes: [deletion],
      }),
    ).toThrow(/protected note/);
    expect(
      applyProjectEdit(unlocked, {
        ...noteEdit,
        expectedRevision: 1,
        patternMode: 'shared',
        changes: [deletion],
      }).patterns[0].notes.map(({ id }) => id),
    ).toEqual(['note-a']);
  });

  it('rejects stale edits and rolls back an invalid operation atomically', () => {
    const project = projectFixture();
    const before = serializeProject(project);
    expect(() => applyProjectEdit(project, { ...noteEdit, expectedRevision: 1 })).toThrow(
      /revision conflict/,
    );
    expect(() =>
      applyProjectEdit(project, {
        ...noteEdit,
        changes: [
          ...noteEdit.changes,
          {
            type: 'add',
            id: 'new-note',
            fields: { pitch: 60, velocity: 100, startTick: 480, durationTicks: 1 },
          },
        ],
      }),
    ).toThrow(/note start/);
    expect(serializeProject(project)).toBe(before);
  });

  it('undoes and redoes changes without reusing revisions and clears redo after a new edit', () => {
    const initial = createProjectHistory(projectFixture());
    const changed = commitProjectEdit(initial, noteEdit);
    const undone = undoProjectEdit(changed, 1);
    expect(undone.current).toEqual({ ...initial.current, revisionId: 2 });
    expect(() => redoProjectEdit(undone, 1)).toThrow(/revision conflict/);
    const redone = redoProjectEdit(undone, 2);
    expect(redone.current).toEqual({ ...changed.current, revisionId: 3 });
    const newEdit = commitProjectEdit(undone, { ...noteEdit, expectedRevision: 2 });
    expect(newEdit.future).toEqual([]);
    expect(() => redoProjectEdit(newEdit, 3)).toThrow(/No project edit/);
  });
});
