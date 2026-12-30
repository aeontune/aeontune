/**
 * The sounds of the recordings and loops, as the files that were imported or recorded. They stay
 * in this browser and in the .aeon files that the user exports, and nothing here is sent to a
 * server. A project names a sound by the SHA-256 of its bytes, so one that several projects or
 * recordings use is here once, and an import cannot replace another sound.
 */
const databaseName = 'aeontune-audio';
const storeName = 'sounds';

export interface StoredSound {
  sha256: string;
  bytes: ArrayBuffer;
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
    // Version 1 kept recordings under random IDs in a store that nothing reads any more.
    const request = factory.open(databaseName, 2);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'sha256' });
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
    async put(sound: Omit<StoredSound, 'savedAt'>): Promise<void> {
      await withStore('readwrite', (store) => store.put({ ...sound, savedAt: Date.now() }));
    },
    /** The sound, or undefined where this browser does not have it */
    get(sha256: string): Promise<StoredSound | undefined> {
      return withStore<StoredSound | undefined>('readonly', (store) => store.get(sha256));
    },
    async has(sha256: string): Promise<boolean> {
      return (await withStore('readonly', (store) => store.count(sha256))) > 0;
    },
    async remove(sha256: string): Promise<void> {
      await withStore('readwrite', (store) => store.delete(sha256));
    },
  };
}

export type AudioStore = ReturnType<typeof createAudioStore>;

let shared: AudioStore | undefined;
/** The sounds of this browser */
export function browserSounds() {
  shared ??= createAudioStore();
  return shared;
}
