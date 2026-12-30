/**
 * The sound of the recordings of the audio tracks. It stays in this browser: a project names a
 * recording by its ID, and nothing here is sent to a server.
 */
const databaseName = 'aeontune-audio';
const storeName = 'recordings';

export interface StoredAudio {
  id: string;
  /** The file as it was imported, or a recording as a WAV file */
  bytes: ArrayBuffer;
  /** Its media type, where the browser told one */
  type: string;
  name: string;
  savedAt: number;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createAudioStore(factory: IDBFactory | undefined = globalThis.indexedDB) {
  async function withStore<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    if (!factory) throw new Error('This browser has no storage for recordings.');
    const request = factory.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'id' });
    };
    const db = await result(request);
    try {
      const tx = db.transaction(storeName, mode);
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('Storage of recordings aborted.'));
      });
      const [value] = await Promise.all([result(operation(tx.objectStore(storeName))), done]);
      return value;
    } finally {
      db.close();
    }
  }

  return {
    async put(audio: Omit<StoredAudio, 'savedAt'>): Promise<void> {
      await withStore('readwrite', (store) => store.put({ ...audio, savedAt: Date.now() }));
    },
    /** The recording, or undefined where this browser does not have it */
    get(id: string): Promise<StoredAudio | undefined> {
      return withStore<StoredAudio | undefined>('readonly', (store) => store.get(id));
    },
    async remove(id: string): Promise<void> {
      await withStore('readwrite', (store) => store.delete(id));
    },
  };
}

export type AudioStore = ReturnType<typeof createAudioStore>;
