import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../../shared/music.js';
import type { Project } from '../../shared/project.js';
import { sha256 } from '../../shared/project-file.js';
import { createProjectLibrary, savedSoundHashes } from '../project-library.js';
import { createAudioStore } from './store.js';
import { createSoundUse } from './unused-sounds.js';

/** The locks of one browser, shared by its tabs: as much of the Web Locks API as is used here */
function browserLocks() {
  type Mode = 'shared' | 'exclusive';
  const held: Mode[] = [];
  let queue: { mode: Mode; grant: () => void }[] = [];
  const free = (mode: Mode) =>
    mode === 'shared' ? !held.includes('exclusive') : held.length === 0;
  const next = () => {
    while (queue.length && free(queue[0].mode)) queue.shift()!.grant();
  };
  async function request(
    _name: string,
    options: { mode?: Mode; ifAvailable?: boolean; signal?: AbortSignal },
    work: (lock: object | null) => unknown,
  ) {
    const mode = options.mode ?? 'exclusive';
    if (queue.length || !free(mode)) {
      if (options.ifAvailable) return work(null);
      await new Promise<void>((resolve, reject) => {
        const entry = { mode, grant: resolve };
        queue.push(entry);
        options.signal?.addEventListener('abort', () => {
          queue = queue.filter((item) => item !== entry);
          reject(new DOMException('', 'AbortError'));
        });
      });
    }
    held.push(mode);
    try {
      return await work({});
    } finally {
      held.splice(held.indexOf(mode), 1);
      next();
    }
  }
  const query = async () => ({ held: [], pending: queue.map(() => ({ name: 'aeontune-sounds' })) });
  return { request, query } as unknown as LockManager;
}

async function browser() {
  const factory = new IDBFactory();
  const store = createAudioStore(factory);
  const hashes = new Map<string, string>();
  for (const name of ['mine', 'theirs', 'undo', 'open', 'loose', 'spare']) {
    const bytes = new TextEncoder().encode(name.repeat(10)).buffer;
    hashes.set(name, await sha256(bytes));
    await store.put({ sha256: hashes.get(name)!, bytes });
  }
  const project = (id: string, ...sounds: string[]): Project => ({
    ...composeProject(DEFAULT_BRIEF, id),
    audio: sounds.map((name) => ({
      id: `audio-${name}`,
      name,
      file: { sha256: hashes.get(name)!, bytes: name.length * 10, format: 'wav' },
      frames: 1,
      sampleRate: 48_000,
      channels: 1,
      peaks: [0],
    })),
  });
  const left = async () => {
    const names: string[] = [];
    for (const [name, hash] of hashes) if (await store.has(hash)) names.push(name);
    return names;
  };
  const saved = () => savedSoundHashes(factory);
  return { factory, store, hashes, project, left, saved };
}
const yes = () => true;

describe('removing sounds that nothing uses', () => {
  it('keeps those of every account, the open project and its Undo', async () => {
    const { factory, store, project, left, saved } = await browser();
    await createProjectLibrary(['offline'], factory).save(project('a', 'mine'), null);
    await createProjectLibrary(['account', 'x'], factory).save(
      project('b', 'theirs', 'mine'),
      null,
    );
    const use = createSoundUse(browserLocks());
    use.enter();
    const confirm = vi.fn(yes);
    const open = () => [project('c', 'open'), project('c', 'undo', 'open')];
    expect(await use.removeUnused(store, { saved, open }, confirm)).toEqual({
      type: 'removed',
      count: 2,
      bytes: 100,
    });
    expect(confirm).toHaveBeenCalledExactlyOnceWith(2, 100);
    expect(await left()).toEqual(['mine', 'theirs', 'undo', 'open']);
    expect(await use.removeUnused(store, { saved, open }, confirm)).toEqual({ type: 'none' });
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('keeps the sounds of a saved project that this version cannot read', async () => {
    const { factory, store, hashes, project, left } = await browser();
    await createProjectLibrary(['offline'], factory).save(project('a'), null);
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = factory.open('aeontune-projects', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction('projects', 'readwrite');
    const json = JSON.stringify({ schemaVersion: 99, sounds: { new: hashes.get('mine') } });
    tx.objectStore('projects').put({ scope: 'other', projectId: 'new', json });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
    const saved = () => savedSoundHashes(factory);
    await createSoundUse(browserLocks()).removeUnused(store, { saved, open: () => [] }, yes);
    expect(await left()).toEqual(['mine']);
  });

  it('removes nothing when the user declines or a store cannot be read', async () => {
    const { store, left, saved } = await browser();
    const use = createSoundUse(browserLocks());
    const open = () => [];
    expect(await use.removeUnused(store, { saved, open }, () => false)).toMatchObject({
      type: 'declined',
    });
    const broken = () => Promise.reject(new Error('unreadable'));
    await expect(use.removeUnused(store, { saved: broken, open }, yes)).rejects.toThrow(
      'unreadable',
    );
    await expect(
      createSoundUse(undefined).removeUnused(store, { saved, open }, yes),
    ).rejects.toThrow('another tab');
    expect(await left()).toHaveLength(6);
  });

  it('waits until no other tab is open, also one that opens during the question', async () => {
    const { store, left, saved } = await browser();
    const locks = browserLocks();
    const [here, there] = [createSoundUse(locks), createSoundUse(locks)];
    const none = { saved, open: () => [] };
    here.enter();
    const close = there.enter();
    expect(await here.removeUnused(store, none, yes)).toEqual({ type: 'other-tab' });
    // This tab says again that it is open, so the other one cannot remove its sounds either.
    expect(await there.removeUnused(store, none, yes)).toEqual({ type: 'other-tab' });
    close();
    const opening = () => {
      there.enter();
      return true;
    };
    expect(await here.removeUnused(store, none, opening)).toEqual({ type: 'other-tab' });
    expect(await left()).toHaveLength(6);
  });

  it('keeps a sound that came into use during the question', async () => {
    const { store, project, left, saved } = await browser();
    let open: Project[] = [];
    const confirm = () => {
      open = [project('a', 'loose')];
      return true;
    };
    const use = createSoundUse(browserLocks());
    await use.removeUnused(store, { saved, open: () => open }, confirm);
    expect(await left()).toEqual(['loose']);
  });

  it('removes the recordings of old versions, which no project can name', async () => {
    const factory = new IDBFactory();
    await new Promise<void>((resolve) => {
      const request = factory.open('aeontune-audio', 1);
      request.onupgradeneeded = () => {
        const old = request.result.createObjectStore('recordings', { keyPath: 'id' });
        old.put({ id: 'take', bytes: new ArrayBuffer(70) });
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    const store = createAudioStore(factory);
    const unused = await store.unused(new Set());
    expect(unused).toEqual({ hashes: [], count: 1, bytes: 70 });
    await store.removeUnused(unused);
    expect(await store.unused(new Set())).toEqual({ hashes: [], count: 0, bytes: 0 });
  });
});
