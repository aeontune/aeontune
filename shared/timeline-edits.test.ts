import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { compileProject, parseProjectJson, serializeProject } from './project.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';

const project = composeProject(DEFAULT_BRIEF, 'timeline-edit-fixture');
const first = project.clips[0];
const pattern = project.patterns.find(({ id }) => id === first.patternId)!;

describe('direct timeline edits', () => {
  it('uses the song end for playback and export without removing arranged clips', () => {
    const tick = project.ppq * 4;
    const shortened = applyProjectEdit(project, {
      type: 'set-song-end',
      tick,
      expectedRevision: 0,
    });
    expect(shortened.clips).toEqual(project.clips);
    const compiled = compileProject(parseProjectJson(serializeProject(shortened)));
    expect(compiled.duration).toBe(tick);
    expect(compiled.tracks[0].notes).toHaveLength(4);
    expect(
      compiled.tracks.every((track) =>
        track.notes.every((note) => note.tick + note.duration <= tick),
      ),
    ).toBe(true);
    const extended = applyProjectEdit(shortened, {
      type: 'set-song-end',
      tick: project.durationTicks + tick,
      expectedRevision: 1,
    });
    expect(compileProject(extended).duration).toBe(project.durationTicks + tick);
  });

  it('recomputes section spans and leaves chord data intact when editing markers', () => {
    const tick = project.ppq * 4;
    const added = applyProjectEdit(project, {
      type: 'set-section-marker',
      id: 'extra-section',
      label: 'Build',
      tick,
      expectedRevision: 0,
    });
    expect(added.sections[0].durationTicks).toBe(tick);
    expect(added.sections[1]).toMatchObject({
      label: 'Build',
      startTick: tick,
      chordIds: expect.arrayContaining(['chord-2']),
    });
    const removed = applyProjectEdit(added, {
      type: 'remove-section-marker',
      id: 'extra-section',
      expectedRevision: 1,
    });
    expect(removed.sections).toEqual(project.sections);
    expect(removed.harmony).toEqual(project.harmony);
  });

  it('trims just one shared placement and restores the original on undo', () => {
    const shared = applyProjectEdit(project, {
      type: 'add-clip',
      clip: { ...first, id: 'shared-placement' },
      expectedRevision: 0,
    });
    const durationTicks = project.ppq + 20;
    const history = commitProjectEdit(createProjectHistory(shared), {
      type: 'resize-clip',
      clipId: first.id,
      durationTicks,
      expectedRevision: 1,
    });
    const resized = history.current.clips.find(({ id }) => id === first.id)!;
    const shorter = history.current.patterns.find(({ id }) => id === resized.patternId)!;
    expect(shorter.id).not.toBe(pattern.id);
    expect(shorter.notes).toHaveLength(2);
    expect(shorter.notes[1].durationTicks).toBe(20);
    expect(history.current.patterns.find(({ id }) => id === pattern.id)).toEqual(pattern);
    expect(undoProjectEdit(history, history.current.revisionId).current.clips).toEqual(
      shared.clips,
    );
  });

  it('extends the note grid and duplicates a separate pattern with fresh IDs', () => {
    const expanded = applyProjectEdit(project, {
      type: 'resize-clip',
      clipId: first.id,
      durationTicks: first.durationTicks + project.ppq * 4,
      expectedRevision: 0,
    });
    const editedPattern = expanded.patterns.find(({ id }) => id === pattern.id)!;
    expect(editedPattern.lengthTicks).toBe(first.durationTicks + project.ppq * 4);
    expect(editedPattern.notes).toEqual(pattern.notes);
    const copied = applyProjectEdit(expanded, {
      type: 'duplicate-clip',
      clipId: first.id,
      startTick: 0,
      expectedRevision: 1,
    });
    expect(copied.clips.at(-1)?.patternId).not.toBe(pattern.id);
    expect(copied.patterns.at(-1)?.notes.map(({ pitch }) => pitch)).toEqual(
      pattern.notes.map(({ pitch }) => pitch),
    );
    expect(copied.patterns.at(-1)?.notes[0].id).not.toBe(pattern.notes[0].id);
  });
});
