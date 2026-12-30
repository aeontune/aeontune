import type { Project } from '../../shared/project.js';
import { soundFiles } from '../../shared/project-file.js';
import type { AudioStore } from './store.js';

/*
 * Sounds that nothing uses are removed only when the user asks for it. A tab may have sounds in an
 * unsaved project or in its Undo, which no other tab can see. Every studio therefore holds a
 * shared lock while it is open, and the removal needs the lock for itself. The browser frees the
 * lock of a tab that is closed or crashes.
 */
const LOCK = 'aeontune-sounds';

export type RemovalResult =
  { type: 'removed' | 'declined'; count: number; bytes: number } | { type: 'none' | 'other-tab' };

export interface SoundUse {
  /** Hashes that the saved projects of every account name */
  saved: () => Promise<ReadonlySet<string>>;
  /** The open project, with everything that Undo and Redo bring back */
  open: () => Iterable<Project>;
}

type Locks = Pick<LockManager, 'request' | 'query'>;

export function createSoundUse(locks: Locks | undefined = globalThis.navigator?.locks) {
  let release: (() => Promise<void>) | undefined;
  let working = false;

  function hold() {
    if (!locks || release) return;
    const controller = new AbortController();
    let end!: () => void;
    const ended = new Promise<void>((resolve) => (end = resolve));
    const held = locks
      .request(LOCK, { mode: 'shared', signal: controller.signal }, () => ended)
      // Released before it was granted
      .catch(() => undefined);
    release = async () => {
      release = undefined;
      end();
      controller.abort();
      await held;
    };
  }

  return {
    /** Tell the other tabs that this one is open, until the returned function is called. */
    enter() {
      hold();
      return () => void release?.();
    },

    /** Remove the sounds that nothing uses, if `confirm` agrees to their number and size. */
    async removeUnused(
      store: AudioStore,
      use: SoundUse,
      confirm: (count: number, bytes: number) => boolean,
    ): Promise<RemovalResult> {
      if (!locks) throw new Error('This browser cannot tell whether another tab is open.');
      if (working) return { type: 'none' };
      working = true;
      const entered = !!release;
      const used = async () => {
        const hashes = new Set(await use.saved());
        for (const project of new Set(use.open()))
          for (const { sha256 } of soundFiles(project)) hashes.add(sha256);
        return hashes;
      };
      try {
        await release?.();
        return await locks.request(
          LOCK,
          { ifAvailable: true },
          async (lock): Promise<RemovalResult> => {
            if (!lock) return { type: 'other-tab' };
            const unused = await store.unused(await used());
            if (!unused.count) return { type: 'none' };
            const { count, bytes } = unused;
            if (!confirm(count, bytes)) return { type: 'declined', count, bytes };
            // A tab that was opened during the question waits for the lock.
            const { pending } = await locks.query();
            if (pending?.some(({ name }) => name === LOCK)) return { type: 'other-tab' };
            // Asked again, so that nothing goes that came into use, or that was not in the question.
            const now = await used();
            await store.removeUnused({
              ...unused,
              hashes: unused.hashes.filter((sha256) => !now.has(sha256)),
            });
            return { type: 'removed', count, bytes };
          },
        );
      } finally {
        working = false;
        if (entered) hold();
      }
    },
  };
}

export const soundUse = createSoundUse();
