import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Project } from '../../shared/project.js';
import { readRows, rowsProblem } from '../../shared/song-lyrics.js';
import type { LyricRow } from '../../shared/song-lyrics.js';
import { barPosition, editorId } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import { keepsSpace } from '../space-key.js';
import { useCenteredRow } from './follow.js';
import { SectionsChoice } from './srt-form.js';
import { tapEnd, tapLine, tappedLyrics } from './tapping.js';
import type { Taps } from './tapping.js';
import type { LyricsAudio } from './use-song-lyrics.js';

/**
 * Time a plain text by tapping along: paste it, start the song, and press Enter where each line
 * starts. A tap takes the place of the song that is heard when the key goes down. Nothing changes
 * in the project before the lines are saved, and then it is one edit.
 */
export function TapTiming({
  project,
  audio,
  edit,
  close,
}: {
  project: Project;
  audio: LyricsAudio;
  edit: EditProject;
  close: (status: string) => void;
}) {
  // Lines that the song already has can be timed again.
  const [text, setText] = useState(() =>
    (project.lyrics ?? []).map((line) => line.text).join('\n'),
  );
  const [sheet, setSheet] = useState<{ text: string; rows: readonly LyricRow[] }>();
  const [tapping, setTapping] = useState(false);
  const [taps, setTaps] = useState<Taps>([]);
  const [message, setMessage] = useState('');
  const [withSections, setWithSections] = useState(!project.sections.length);
  const list = useRef<HTMLOListElement>(null);
  const bar = project.ppq * 4;

  const rows = tapping && sheet ? sheet.rows : readRows(text);
  const sung = rows.flatMap((row, index) => (row.heading ? [] : [index]));
  const headings = rows.length - sung.length;
  const next = taps.length;
  const complete = next >= sung.length;
  useCenteredRow(list, tapping ? (sung[Math.min(next, sung.length - 1)] ?? -1) : -1);

  function start() {
    const problem = rowsProblem(rows) ?? (sung.length ? '' : 'Write or paste the lyrics first.');
    setMessage(problem);
    if (problem) return;
    // The taps belong to their text. The same text goes on from where it was.
    const again = sheet?.text === text ? taps : [];
    setSheet({ text, rows });
    setTaps(again);
    setTapping(true);
    goOn(again);
    requestAnimationFrame(() => list.current?.focus({ preventScroll: true }));
  }

  /** Play from a bar before the last tap, or from the play marker when there is none. */
  function goOn(from: Taps) {
    const last = from.at(-1);
    if (last) audio.seek(Math.max(0, last.start - bar));
    audio.playSong();
  }

  function tap(at: number) {
    const tick = audio.playing ? audio.heard(at) : undefined;
    if (tick === undefined) {
      setMessage('Start the song to tap along.');
      return;
    }
    const tapped = tapLine(taps, tick, sung.length);
    setTaps(tapped);
    setMessage(
      tapped === taps && !complete ? 'The song is still before the line that was tapped last.' : '',
    );
  }

  function end(at: number) {
    const tick = audio.playing ? audio.heard(at) : undefined;
    if (tick !== undefined) setTaps(tapEnd(taps, tick));
  }

  /** Forget the taps from a line on, and play from a bar before it. */
  function backTo(line: number) {
    const from = taps[line];
    if (!from) return;
    setTaps(taps.slice(0, line));
    setMessage('');
    audio.seek(Math.max(0, from.start - bar));
    list.current?.focus({ preventScroll: true });
  }

  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      // A text field, a menu and a control that the keyboard moved to keep their keys.
      if (keepsSpace(event.target instanceof Element ? event.target : null)) return;
      if (list.current?.closest('[hidden]')) return;
      const act =
        event.key === 'Enter'
          ? () => tap(event.timeStamp)
          : event.key.toLowerCase() === 'e'
            ? () => end(event.timeStamp)
            : event.key === 'Backspace'
              ? () => backTo(taps.length - 1)
              : undefined;
      if (!act) return;
      event.preventDefault();
      if (!event.repeat) act();
    };
  });
  useEffect(() => {
    if (!tapping) return;
    const down = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [tapping]);

  /** A press counts when it goes down. A click without a pointer comes from the keyboard. */
  const pressed = (act: (at: number) => void) => ({
    onPointerDown: (event: PointerEvent) => {
      if (event.button === 0) act(event.timeStamp);
    },
    onClick: (event: { detail: number; timeStamp: number }) => {
      if (event.detail === 0) act(event.timeStamp);
    },
  });

  if (!tapping)
    return (
      <div className="lyrics-form" role="group" aria-label="Tap timing">
        <label>
          Lyrics, one line on each row
          <textarea
            rows={10}
            value={text}
            placeholder={'[Verse 1]\nThe first line\nThe second line'}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <p>
          {sung.length} {sung.length === 1 ? 'line' : 'lines'}
          {headings > 0 && ` and ${headings} section ${headings === 1 ? 'name' : 'names'}`}. A name
          in square brackets, such as [Chorus], is a section and is not sung.
          {!project.tracks.length && ' Add a track to the song before you tap along.'}
        </p>
        {message && <p role="alert">{message}</p>}
        <div className="editor-actions">
          <button
            type="button"
            className="button-primary"
            disabled={!project.tracks.length}
            onClick={start}
          >
            {taps.length && sheet?.text === text ? 'Go on' : 'Play and tap along'}
          </button>
          <button type="button" onClick={() => close('')}>
            Close
          </button>
        </div>
      </div>
    );

  let line = -1;
  return (
    <div className="lyrics-form" role="group" aria-label="Tap timing">
      <p>
        <kbd>Enter</kbd> starts the next line, <kbd>E</kbd> ends a line before a pause,{' '}
        <kbd>Backspace</kbd> takes the last one back, and <kbd>Space</kbd> pauses. Choose a line to
        time it again from there.
      </p>
      <ol ref={list} className="lyrics-list" tabIndex={-1} aria-label="Lines to time">
        {rows.map((row, index) => {
          if (row.heading)
            return (
              <li key={index} className="lyrics-heading">
                {row.text}
              </li>
            );
          line++;
          const place = line;
          const tapped = taps[place];
          return (
            <li
              key={index}
              data-next={place === next || undefined}
              data-timed={!!tapped || undefined}
            >
              <button
                type="button"
                className="lyrics-row-words"
                disabled={!tapped}
                aria-current={place === next - 1 && tapped?.end === undefined ? 'true' : undefined}
                title={tapped && 'Time again from this line'}
                onClick={() => backTo(place)}
              >
                {row.text}
              </button>
              <span className="lyrics-time">
                {tapped &&
                  barPosition(Math.floor(tapped.start / project.ppq) * project.ppq, project.ppq)}
              </span>
            </li>
          );
        })}
      </ol>
      {message && <p role="alert">{message}</p>}
      <div className="lyrics-tap-actions">
        <button type="button" className="lyrics-tap" disabled={complete} {...pressed(tap)}>
          {complete ? 'All lines have a time' : 'Tap the next line'}
        </button>
        <button type="button" disabled={!next} {...pressed(end)}>
          End the line
        </button>
        <button type="button" disabled={!next} onClick={() => backTo(next - 1)}>
          Take back
        </button>
        {!audio.playing && (
          <button type="button" onClick={() => goOn(taps)}>
            Go on playing
          </button>
        )}
      </div>
      {headings > 0 && (
        <SectionsChoice count={headings} checked={withSections} change={setWithSections} />
      )}
      {next > 0 && !complete && (
        <p>
          {next} of {sung.length} lines have a time. Saving leaves out the others.
        </p>
      )}
      <div className="editor-actions">
        <button
          type="button"
          className="button-primary"
          disabled={!next}
          onClick={() => {
            const { lines, sections } = tappedLyrics(project, rows, taps, editorId);
            const saved = edit({
              type: 'edit-lyrics',
              change: { type: 'replace', lines },
              ...(withSections && { sections }),
            });
            if (!saved) return;
            if (complete) audio.stop();
            close(`Saved ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}.`);
          }}
        >
          Save {next} {next === 1 ? 'line' : 'lines'}
        </button>
        <button type="button" onClick={() => setTapping(false)}>
          Change the text
        </button>
      </div>
    </div>
  );
}
