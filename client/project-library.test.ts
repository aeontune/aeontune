import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import {
  createProjectLibrary,
  MAX_PROJECT_FILE_BYTES,
  ProjectConflict,
  PROJECT_FILE_EXTENSION,
  projectFileJson,
  readProjectFile,
} from './project-library.js';

function lockedProject() {
  const project = composeProject(DEFAULT_BRIEF, 'project-fixture');
  const clip = project.clips[0];
  const note = project.patterns.find(({ id }) => id === clip.patternId)!.notes[0];
  return applyProjectEdit(
    applyProjectEdit(project, {
      type: 'edit-notes',
      expectedRevision: 0,
      clipId: clip.id,
      source: 'user',
      changes: [{ type: 'set-note-lock', noteId: note.id, locked: true }],
    }),
    { type: 'set-track-lock', expectedRevision: 1, trackId: clip.trackId, locked: true },
  );
}

describe('native project files', () => {
  it.each([PROJECT_FILE_EXTENSION, '.aeontune.json', '.json'])(
    'round-trips the exact identity, revision and locks through %s',
    async (extension) => {
      const source = lockedProject();
      const file = new File([projectFileJson(source)], 'afterglow' + extension);
      await expect(readProjectFile(file)).resolves.toEqual(source);
    },
  );

  it('rejects malformed, unsupported and oversized files', async () => {
    await expect(readProjectFile(new File(['{'], 'malformed.json'))).rejects.toThrow(SyntaxError);
    await expect(readProjectFile(new File(['{"schemaVersion":2}'], 'future.json'))).rejects.toThrow(
      'Invalid project schema version',
    );
    const oversized = new File([], 'oversized.json');
    Object.defineProperty(oversized, 'size', { value: MAX_PROJECT_FILE_BYTES + 1 });
    await expect(readProjectFile(oversized)).rejects.toThrow('64 MB');
  });
});

describe('browser project library', () => {
  it('reopens multiple projects after reconnecting and isolates both accounts and offline mode', async () => {
    const factory = new IDBFactory();
    const first = createProjectLibrary(['account', 'one'], factory);
    const second = createProjectLibrary(['account', 'two'], factory);
    const offline = createProjectLibrary(['offline'], factory);
    const original = lockedProject();
    await first.save(original, null);
    await first.save({ ...original, projectId: 'separate-project' }, null);
    expect(await second.list()).toEqual([]);
    expect(await offline.list()).toEqual([]);
    await expect(second.open(original.projectId)).rejects.toThrow('not found');
    const differentAccount = { ...original, title: 'Second account' };
    await second.save(differentAccount, null);

    const reopened = createProjectLibrary(['account', 'one'], factory);
    expect((await reopened.list()).map(({ projectId }) => projectId)).toHaveLength(2);
    expect((await reopened.open(original.projectId)).project).toEqual(original);
    expect((await second.open(original.projectId)).project).toEqual(differentAccount);
  });

  it('requires the current saved snapshot before replacing an existing project', async () => {
    const factory = new IDBFactory();
    const first = createProjectLibrary(['account', 'one'], factory);
    const otherTab = createProjectLibrary(['account', 'one'], factory);
    const original = lockedProject();
    const imported = { ...original, title: 'Imported project' };
    const firstJson = await first.save(original, null);
    await expect(otherTab.save(original, null)).resolves.toBe(firstJson);
    await expect(otherTab.save(imported, null)).rejects.toBeInstanceOf(ProjectConflict);
    expect((await first.open(original.projectId)).project).toEqual(original);

    const results = await Promise.allSettled([
      otherTab.save(imported, firstJson),
      first.save({ ...original, title: 'Concurrent overwrite' }, firstJson),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    const [saved] = await first.list();
    expect((await first.open(original.projectId)).project.title).toBe(saved.title);
  });
});
