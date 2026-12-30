/**
 * The sounds of the recordings and loops, as the files that were imported or recorded. They stay
 * in this browser and in the .aeon files that the user exports, and nothing here is sent to a
 * server. A project names a sound by the SHA-256 of its bytes, so one that several projects or
 * recordings use is here once, and an import cannot replace another sound.
 */
const databaseName = 'aeontune-audio';
const storeName = 'sounds';
/** Recordings of versions before 0.1.83, under random IDs. No project that opens names them. */
const oldStoreName = 'recordings';

export interface StoredSound {
  sha256: string;
  bytes: ArrayBuffer;
  savedAt: number;
}

export interface UnusedSounds {
  hashes: readonly string[];
  /** All of them together, with the recordings of old versions */
  count: number;
  bytes: number;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const size = (sound: { bytes?: ArrayBuffer } | undefined) => sound?.bytes?.byteLength ?? 0;

export function createAudioStore(factory: IDBFactory | undefined = globalThis.indexedDB) {
  async function withStore<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    return withStores(mode, [storeName], ([store]) => result(operation(store!)));
  }

  /** Work on several stores in one transaction. A store that this browser never had is undefined. */
  async function withStores<T>(
    mode: IDBTransactionMode,
    names: readonly string[],
    operation: (stores: (IDBObjectStore | undefined)[]) => Promise<T>,
  ): Promise<T> {
    if (!factory) throw new Error('This browser has no storage for recordings.');
    const request = factory.open(databaseName, 2);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'sha256' });
    };
    const db = await result(request);
    try {
      const here = names.filter((name) => db.objectStoreNames.contains(name));
      const tx = db.transaction(here, mode);
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('Storage of recordings aborted.'));
      });
      const stores = names.map((name) => (here.includes(name) ? tx.objectStore(name) : undefined));
      const [value] = await Promise.all([operation(stores), done]);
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
    /** What can go when only the given sounds are in use */
    unused(used: ReadonlySet<string>): Promise<UnusedSounds> {
      return withStores('readonly', [storeName, oldStoreName], async ([sounds, old]) => {
        const keys = (await result(sounds!.getAllKeys())) as string[];
        const hashes = keys.filter((sha256) => !used.has(sha256));
        const oldKeys = old ? await result(old.getAllKeys()) : [];
        // One at a time, because together they may be larger than the memory.
        let bytes = 0;
        for (const key of hashes) bytes += size(await result(sounds!.get(key)));
        for (const key of oldKeys) bytes += size(await result(old!.get(key)));
        return { hashes, count: hashes.length + oldKeys.length, bytes };
      });
    },
    async removeUnused({ hashes }: UnusedSounds): Promise<void> {
      await withStores('readwrite', [storeName, oldStoreName], async ([sounds, old]) => {
        for (const sha256 of hashes) sounds!.delete(sha256);
        old?.clear();
      });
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
