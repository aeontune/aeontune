import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { lineIndexAt } from '../../shared/song-lyrics.js';
import type { LyricsAudio, SongLyrics } from './use-song-lyrics.js';

/**
 * The place in the list of the line that the listener hears, or -1 between lines. A frame only
 * asks the audio clock where the song is, and the list is drawn again when the line changes.
 */
export function useHeardLine(lyrics: SongLyrics, audio: LyricsAudio) {
  const [heard, setHeard] = useState<number>();
  const latest = useRef(lyrics);
  useEffect(() => {
    latest.current = lyrics;
  });
  const moving = audio.playing && !audio.previewing && lyrics.lines.length > 0;
  useEffect(() => {
    if (!moving) return;
    let frame = requestAnimationFrame(function draw() {
      const { lines, marker } = latest.current;
      setHeard(lineIndexAt(lines, marker()));
      frame = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(frame);
      setHeard(undefined);
    };
  }, [moving]);
  return moving && heard !== undefined ? heard : lineIndexAt(lyrics.lines, lyrics.marker());
}

/** Keep a row in the middle of its list. Only the list scrolls, and never the page. */
export function useCenteredRow(list: RefObject<HTMLElement | null>, row: number) {
  useEffect(() => {
    const element = list.current;
    const target = element?.children[row];
    // A list does not run away from words that are being written.
    if (!element || !(target instanceof HTMLElement) || element.querySelector('input:focus'))
      return;
    element.scrollTo({
      top: target.offsetTop - (element.clientHeight - target.offsetHeight) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [list, row]);
}
