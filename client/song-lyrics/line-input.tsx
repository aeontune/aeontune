import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { MAX_LINE_LENGTH } from '../../shared/song-lyrics.js';
import type { LyricLine } from '../../shared/song-lyrics.js';
import type { SongLyrics } from './use-song-lyrics.js';

/**
 * The words of a line while they are written. Enter keeps them, Escape leaves them as they were,
 * and Control or Command with Enter splits the line at the caret.
 */
export function LineInput({
  text,
  label,
  commit,
  cancel,
  split,
}: {
  text: string;
  label: string;
  /** `leave` tells that the focus has already gone elsewhere. */
  commit: (text: string, leave: boolean) => void;
  cancel: () => void;
  split?: (caret: number, text: string) => void;
}) {
  const [draft, setDraft] = useState(text);
  const input = useRef<HTMLInputElement>(null);
  // The input goes away after a key, and its blur must not write the words a second time.
  const done = useRef(false);
  useEffect(() => input.current?.focus(), []);
  return (
    <input
      ref={input}
      type="text"
      className="lyric-input"
      aria-label={label}
      value={draft}
      maxLength={MAX_LINE_LENGTH}
      autoComplete="off"
      placeholder="Words of the line"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (!done.current) commit(draft, true);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          done.current = true;
          cancel();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          if (split && (event.ctrlKey || event.metaKey)) {
            const caret = event.currentTarget.selectionStart ?? 0;
            if (!draft.slice(0, caret).trim() || !draft.slice(caret).trim()) return;
            done.current = true;
            split(caret, draft);
          } else {
            done.current = true;
            commit(draft, false);
          }
        }
      }}
    />
  );
}

/** Move the focus to a line of a list or a lane once the change is drawn. */
export function focusLine(root: RefObject<HTMLElement | null>, id: string | undefined) {
  if (id === undefined) return;
  requestAnimationFrame(() =>
    root.current?.querySelector<HTMLElement>(`[data-lyric="${id}"]`)?.focus(),
  );
}

/** The step of a line that moves by the keyboard or by a drag: a sixteenth */
export const lyricStep = (ppq: number) => ppq / 4;

/** The keys of a line that has the focus, in the lane and in the panel */
export function lineKeys(
  event: KeyboardEvent<HTMLElement>,
  line: LyricLine,
  {
    lyrics,
    root,
    ppq,
    following = false,
    write,
  }: {
    lyrics: SongLyrics;
    root: RefObject<HTMLElement | null>;
    ppq: number;
    following?: boolean;
    write: () => void;
  },
) {
  const { key, altKey, shiftKey } = event;
  if (event.ctrlKey || event.metaKey) return;
  if (altKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    event.preventDefault();
    const step = shiftKey ? ppq : lyricStep(ppq);
    lyrics.move(line, key === 'ArrowLeft' ? -step : step, following);
  } else if (altKey) return;
  else if (key === 'Enter' || key === 'F2') {
    event.preventDefault();
    write();
  } else if (key === 'Delete' || key === 'Backspace') {
    event.preventDefault();
    focusLine(root, lyrics.remove(line));
  } else if (key.toLowerCase() === 's') {
    event.preventDefault();
    lyrics.split(line);
  }
}
