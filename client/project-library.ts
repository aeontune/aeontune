import { parseProjectJson } from '../shared/project.js';
import type { AudioAsset, Project } from '../shared/project.js';
import { ProjectFileError, projectJson, soundFiles } from '../shared/project-file.js';
import type { OpenedProjectFile } from '../shared/project-file.js';
import type { AudioStore } from './audio-track/store.js';

const databaseName = 'aeontune-projects';
const storeName = 'projects';

export type ProjectScope = readonly ['offline'] | readonly ['account', subject: string];

export interface SavedProject {
  projectId: string;
  title: string;
  savedAt: number;
}

interface StoredProject extends SavedProject {
  scope: string;
  json: string;
}

export class ProjectConflict extends Error {
  constructor(readonly current: string) {
    super('A different version of this project is already saved.');
  }
}

/**
 * Keep the sounds of an imported project in this browser, and return the recordings whose sound is
 * neither in the file nor here. Where it fails or is aborted, the sounds that it added go again.
 */
export async function keepSounds(
  { project, sounds }: OpenedProjectFile,
  store: AudioStore,
  signal?: AbortSignal,
): Promise<AudioAsset[]> {
  const wanted = new Set<string>();
  const added: string[] = [];
  try {
    for (const { sha256 } of soundFiles(project))
      if (!(await store.has(sha256))) wanted.add(sha256);
    for await (const sound of sounds(new Set(wanted))) {
      signal?.throwIfAborted();
      await store.put(sound);
      added.push(sound.sha256);
      wanted.delete(sound.sha256);
    }
    signal?.throwIfAborted();
  } catch (error) {
    await Promise.allSettled(added.map((sha256) => store.remove(sha256)));
    if (error instanceof ProjectFileError || signal?.aborted) throw error;
    throw new ProjectFileError(
      'This browser could not store the sounds of the project. Its storage may be full.',
    );
  }
  return (project.audio ?? []).filter(({ file }) => wanted.has(file.sha256));
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Project storage aborted.'));
  });
}

async function withProjects<T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const request = factory.open(databaseName, 1);
  request.onupgradeneeded = () => {
    const store = request.result.createObjectStore(storeName, {
      keyPath: ['scope', 'projectId'],
    });
    store.createIndex('by-scope', 'scope');
  };
  const db = await result(request);
  try {
    const tx = db.transaction(storeName, mode);
    const done = completion(tx);
    const [value] = await Promise.all([operation(tx.objectStore(storeName)), done]);
    return value;
  } finally {
    db.close();
  }
}

/**
 * The hashes of the sounds that the saved projects of every account name. Whatever looks like a
 * hash counts, so that a project which this version cannot read keeps its sounds too.
 */
export function savedSoundHashes(factory = globalThis.indexedDB): Promise<Set<string>> {
  return withProjects(factory, 'readonly', async (store) => {
    const saved: StoredProject[] = await result(store.getAll());
    return new Set(saved.flatMap(({ json }) => json.match(/[0-9a-f]{64}/g) ?? []));
  });
}

export function createProjectLibrary(scope: ProjectScope, factory = globalThis.indexedDB) {
  const namespace = JSON.stringify(scope);
  const withStore = <T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => Promise<T>,
  ) => withProjects(factory, mode, operation);

  return {
    list(): Promise<SavedProject[]> {
      return withStore('readonly', async (store) => {
        const saved: StoredProject[] = await result(store.index('by-scope').getAll(namespace));
        return saved
          .map(({ projectId, title, savedAt }) => ({ projectId, title, savedAt }))
          .sort((a, b) => b.savedAt - a.savedAt || a.title.localeCompare(b.title));
      });
    },
    open(projectId: string) {
      return withStore('readonly', async (store) => {
        const saved: StoredProject | undefined = await result(store.get([namespace, projectId]));
        if (!saved) throw new Error('Saved project was not found.');
        const project = parseProjectJson(saved.json);
        if (project.projectId !== projectId) throw new Error('Saved project identity differs.');
        return { project, json: saved.json };
      });
    },
    async save(project: Project, expected: string | null): Promise<string> {
      const json = projectJson(project);
      return withStore(
        'readwrite',
        (store) =>
          new Promise((resolve, reject) => {
            const request = store.get([namespace, project.projectId]);
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const saved = request.result as StoredProject | undefined;
              if (saved?.json === json) {
                resolve(json);
              } else if (saved && saved.json !== expected) {
                reject(new ProjectConflict(saved.json));
              } else {
                const record: StoredProject = {
                  scope: namespace,
                  projectId: project.projectId,
                  title: project.title,
                  savedAt: Date.now(),
                  json,
                };
                const write = store.put(record);
                write.onsuccess = () => resolve(json);
                write.onerror = () => reject(write.error);
              }
            };
          }),
      );
    },
  };
}
