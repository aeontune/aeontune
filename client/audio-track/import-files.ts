import type { AudioStore } from './store.js';

/** A file that did not become a recording */
export interface FailedFile {
  name: string;
  reason: string;
}

/** What an import of files is at */
export interface ImportProgress {
  trackId: string;
  /** The number of the file from 1, and of how many */
  file: number;
  files: number;
  name: string;
}

/** Files in the order of their names, with 2 before 10. The browser gives them in any order. */
export const inNameOrder = <T extends { name: string }>(files: readonly T[]) =>
  [...files].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }),
  );

/**
 * Read files one after the other, so that only one of them is in memory as a file and as sound at
 * the same time. A file that fails is named with its reason, and the others are still read.
 */
export async function readFiles<F extends { name: string }, T>(
  files: readonly F[],
  read: (file: F) => Promise<T>,
  progress: (file: number, name: string) => void = () => undefined,
  /** Asked before each file. The rest is left when it says no. */
  goOn: () => boolean = () => true,
): Promise<{ recordings: T[]; failed: FailedFile[] }> {
  const recordings: T[] = [];
  const failed: FailedFile[] = [];
  for (const [index, file] of files.entries()) {
    if (!goOn()) break;
    progress(index + 1, file.name);
    try {
      recordings.push(await read(file));
    } catch (error) {
      failed.push({
        name: file.name,
        reason: error instanceof Error ? error.message : 'The file could not be imported.',
      });
    }
  }
  return { recordings, failed };
}

/**
 * Store files again that left the storage while an import ran. Until its last step no project names
 * the sounds of an import, so a removal of unused sounds takes them.
 */
export async function keepStored(
  store: Pick<AudioStore, 'has' | 'put'>,
  files: ReadonlyMap<string, Pick<File, 'arrayBuffer'>>,
) {
  for (const [sha256, file] of files)
    if (!(await store.has(sha256))) await store.put({ sha256, bytes: await file.arrayBuffer() });
}

/** What did not go as the user may expect, or '' when every file came in whole */
export function importReport(files: number, failed: readonly FailedFile[], cut: number) {
  const parts: string[] = [];
  if (failed.length) {
    const came = files - failed.length;
    parts.push(
      `${came ? `${came} of ${files} files came in.` : 'None of the files came in.'} Left out: ` +
        failed.map(({ name, reason }) => `${name} (${reason.replace(/\.$/, '')})`).join(', ') +
        '.',
    );
  }
  if (cut)
    parts.push(
      `${cut === 1 ? 'One clip is' : `${cut} clips are`} cut at the end of the project. ` +
        'To keep the whole sound, undo, move the end of the song and import again.',
    );
  return parts.join(' ');
}
