import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { applyProjectEdit } from '../shared/project-edits.js';
import type { AudioAsset } from '../shared/project.js';
import { openProjectFile, packProject } from '../shared/project-file.js';
import { createAudioStore } from './audio-track/store.js';
import { createProjectLibrary, keepSounds, ProjectConflict } from './project-library.js';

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

describe('the sounds of an imported project', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
  const recording = (id: string, data: Uint8Array): AudioAsset => ({
    id,
    name: id,
    file: { sha256: hash(data), bytes: data.length, format: 'wav' },
    frames: 100,
    sampleRate: 48_000,
    channels: 1,
    peaks: [1],
  });
  const kick = bytes('the kick');
  const snare = bytes('a snare drum');
  const project = {
    ...lockedProject(),
    audio: [recording('Kick', kick), recording('Snare', snare)],
  };
  const packed = async (sounds: Uint8Array[]) => {
    const { file } = await packProject(project, async ({ sha256 }) =>
      sounds.find((data) => hash(data) === sha256),
    );
    return openProjectFile(file);
  };

  it('moves them into a browser that has none of them', async () => {
    const store = createAudioStore(new IDBFactory());
    const opened = await packed([kick, snare]);
    expect(await keepSounds(opened, store)).toEqual([]);
    expect(opened.project).toEqual(project);
    expect(new Uint8Array((await store.get(hash(kick)))!.bytes)).toEqual(kick);
    expect(new Uint8Array((await store.get(hash(snare)))!.bytes)).toEqual(snare);
  });

  it('names the sounds that are neither in the file nor in the browser', async () => {
    const store = createAudioStore(new IDBFactory());
    const missing = await keepSounds(await packed([kick]), store);
    expect(missing.map(({ name }) => name)).toEqual(['Snare']);
    await store.put({ sha256: hash(snare), bytes: snare.buffer });
    expect(await keepSounds(await packed([]), store)).toEqual([]);
  });

  it('takes back what it stored when the storage fails or the import is aborted', async () => {
    const store = createAudioStore(new IDBFactory());
    await store.put({ sha256: hash(kick), bytes: kick.buffer });
    const failing = {
      ...store,
      put: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
    };
    await expect(keepSounds(await packed([kick, snare]), failing)).rejects.toThrow(
      'could not store',
    );

    const controller = new AbortController();
    const aborting = {
      ...store,
      async put(sound: Parameters<typeof store.put>[0]) {
        await store.put(sound);
        controller.abort();
      },
    };
    await expect(
      keepSounds(await packed([kick, snare]), aborting, controller.signal),
    ).rejects.toThrow();
    expect(await store.has(hash(snare))).toBe(false);
    // A sound that was here before the import stays.
    expect(await store.has(hash(kick))).toBe(true);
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
