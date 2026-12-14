import { parseProjectJson, serializeProject } from '../shared/project.js';
import type { Project } from '../shared/project.js';

export const PROJECT_FILE_EXTENSION = '.aeon';
export const MAX_PROJECT_FILE_BYTES = 64 * 1024 * 1024;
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

export function projectFileJson(project: Project): string {
  const json = serializeProject(project);
  if (new Blob([json]).size > MAX_PROJECT_FILE_BYTES) {
    throw new Error('Project exceeds the 64 MB file limit.');
  }
  return json;
}

export async function readProjectFile(file: File): Promise<Project> {
  if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error('Project exceeds the 64 MB file limit.');
  return parseProjectJson(await file.text());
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

export function createProjectLibrary(scope: ProjectScope, factory = globalThis.indexedDB) {
  const namespace = JSON.stringify(scope);

  async function withStore<T>(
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
      const json = projectFileJson(project);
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
