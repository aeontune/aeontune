import type { NoteChange } from './project-edits.js';
import { MAX_LYRIC_LENGTH } from './project.js';
import type { ProjectNote } from './project.js';

/**
 * Words on notes, as a vocal editor has them: every note that starts a sound carries a piece of
 * the words. A piece is a syllable, a word or several words. A piece that ends in a hyphen is
 * part of a word that the next piece carries on, and a note without a piece holds the vowel
 * before it. Notes that start together are one onset and share their piece.
 *
 * On a line of words, a space starts the piece of the next onset, `_` stands for an onset
 * without a piece and `+` joins words that share an onset.
 */

/** The onset without a piece on a line of words */
export const HELD = '_';
/** Joins the words of one onset on a line of words */
export const JOINED = '+';

type Sung = Pick<ProjectNote, 'id' | 'startTick' | 'lyric' | 'locked'>;

/** The pieces of the onsets in the order they start. An onset without one has an empty piece. */
export function onsetLyrics(notes: readonly Pick<Sung, 'startTick' | 'lyric'>[]) {
  const onsets = new Map<number, string>();
  for (const { startTick, lyric } of notes) {
    if (!onsets.get(startTick)) onsets.set(startTick, lyric?.trim() ?? '');
  }
  return [...onsets].sort(([a], [b]) => a - b).map(([tick, lyric]) => ({ tick, lyric }));
}

/** The words of the notes as one line that `spreadLyrics` puts back on the same onsets */
export function lyricLine(notes: readonly Pick<Sung, 'startTick' | 'lyric'>[]) {
  const pieces = onsetLyrics(notes).map(({ lyric }) => lyric);
  while (pieces.length && !pieces.at(-1)) pieces.pop();
  let line = '';
  pieces.forEach((piece, index) => {
    // The last onset takes every word that is left, so only an earlier one needs them joined.
    const last = index === pieces.length - 1;
    const written = !piece ? HELD : last ? piece : piece.replace(/\s+/g, JOINED);
    line += written;
    if (!last && !(piece.endsWith('-') && pieces[index + 1])) line += ' ';
  });
  return line;
}

/**
 * The note changes that put pieces on the onsets in order. The last onset takes every piece that
 * is left, as a phrase, and onsets past the pieces lose theirs. Locked notes stay as they are.
 */
export function spreadLyrics(notes: readonly Sung[], pieces: readonly string[]): NoteChange[] {
  const onsets = onsetLyrics(notes);
  const spoken = pieces.map((piece) =>
    piece === HELD ? '' : piece.replaceAll(JOINED, ' ').replace(/\s+/g, ' ').trim(),
  );
  const changes: NoteChange[] = [];
  onsets.forEach(({ tick }, index) => {
    const rest = index === onsets.length - 1 ? spoken.slice(index) : [spoken[index] ?? ''];
    // A word that was split for notes that are not there is whole again.
    const lyric = rest
      .reduce(
        (text, piece) => (text.endsWith('-') ? text.slice(0, -1) + piece : `${text} ${piece}`),
        '',
      )
      .trim()
      .slice(0, MAX_LYRIC_LENGTH)
      .trim();
    for (const note of notes) {
      if (note.startTick !== tick || note.locked || (note.lyric ?? '') === lyric) continue;
      changes.push({ type: 'update', noteId: note.id, fields: { lyric } });
    }
  });
  return changes;
}

/** A piece of a word for an instrument: the word with its hyphens, and which piece of it sounds */
export interface SungLyric {
  readonly word: string;
  readonly part: number;
}

/**
 * What every onset says, with the word it belongs to, by the tick of the onset. An instrument
 * needs the whole word to pronounce a piece of it: "chine" alone is not the end of "ma-chine".
 */
export function sungLyrics(notes: readonly { tick: number; lyric?: string }[]) {
  const onsets = onsetLyrics(notes.map(({ tick, lyric }) => ({ startTick: tick, lyric })));
  const sung = new Map<number, SungLyric>();
  let word: { tick: number; piece: string }[] = [];
  const close = () => {
    const whole = word.map(({ piece }) => piece).join('-');
    word.forEach(({ tick }, part) => sung.set(tick, { word: whole, part }));
    word = [];
  };
  for (const { tick, lyric } of onsets) {
    // An onset without a piece holds a vowel inside a word without ending the word.
    if (!lyric) continue;
    const piece = lyric.replace(/-+$/, '');
    if (piece) word.push({ tick, piece });
    if (!lyric.endsWith('-')) close();
  }
  close();
  return sung;
}
