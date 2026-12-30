import { useRef, useState } from 'react';
import type { Project } from '../../shared/project.js';
import { barPosition } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import { Icon } from '../icons.js';
import { useCenteredRow, useHeardLine } from './follow.js';
import { focusLine, lineKeys, LineInput, lyricStep } from './line-input.js';
import { SrtForm } from './srt-form.js';
import { TapTiming } from './tap-timing.js';
import type { LyricsAudio, SongLyrics } from './use-song-lyrics.js';

/**
 * The words of the song. The list follows playback and marks the line that is heard, and the
 * selected line has the tools that correct its time while the song plays.
 */
export function LyricsPanel({
  project,
  lyrics,
  audio,
  edit,
}: {
  project: Project;
  lyrics: SongLyrics;
  audio: LyricsAudio;
  edit: EditProject;
}) {
  const [mode, setMode] = useState<'lines' | 'tap' | 'srt'>('lines');
  const [status, setStatus] = useState('');
  const [writing, setWriting] = useState<string>();
  /** Where a new line is written */
  const [draft, setDraft] = useState<number>();
  const [following, setFollowing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const heard = useHeardLine(lyrics, audio);
  useCenteredRow(list, mode === 'lines' ? heard : -1);
  const { lines, selected } = lyrics;
  const { ppq } = project;
  const step = lyricStep(ppq);

  const close = (message: string) => {
    setMode('lines');
    setStatus(message);
  };
  if (mode === 'tap')
    return <TapTiming project={project} audio={audio} edit={edit} close={close} />;
  if (mode === 'srt') return <SrtForm project={project} edit={edit} close={close} />;

  function open(next: 'tap' | 'srt') {
    setStatus('');
    setDraft(undefined);
    setMode(next);
  }

  /** The start of the selected line at the place that is heard. Its end stays, if it can. */
  function startHere() {
    if (!selected) return;
    const tick = lyrics.marker();
    if (following) {
      lyrics.move(selected, tick - selected.startTick, true);
      return;
    }
    const end = selected.startTick + selected.durationTicks;
    lyrics.change(selected, {
      startTick: tick,
      durationTicks:
        end > tick ? end - tick : Math.min(selected.durationTicks, project.durationTicks - tick),
    });
  }

  function endHere() {
    if (!selected) return;
    const length = lyrics.marker() - selected.startTick;
    if (length > 0) lyrics.change(selected, { durationTicks: length });
    else setStatus('The play marker is before the start of the line.');
  }

  return (
    <div ref={root} className="lyrics-panel">
      <div className="editor-bar">
        <button type="button" onClick={() => setDraft(lyrics.marker())}>
          <Icon name="plus" /> Line at the play marker
        </button>
        <button type="button" onClick={() => open('tap')}>
          Tap timing
        </button>
        <button type="button" onClick={() => open('srt')}>
          SRT file
        </button>
        <span role="status">{status}</span>
      </div>
      {draft !== undefined && (
        <div className="lyrics-draft" key={draft}>
          <LineInput
            text=""
            label={`Words of a new line at ${barPosition(draft, ppq)}`}
            commit={(text) => {
              if (lyrics.add(text, draft)) setDraft(undefined);
            }}
            cancel={() => setDraft(undefined)}
          />
        </div>
      )}
      {selected && (
        <div className="lyrics-tools" role="group" aria-label={`Time of “${selected.text}”`}>
          <button
            type="button"
            className="icon-button"
            aria-label="Play from this line"
            title="Play from this line"
            disabled={!project.tracks.length}
            onClick={() => {
              audio.seek(selected.startTick);
              if (!audio.playing) audio.playSong();
            }}
          >
            <Icon name="play" />
          </button>
          <button type="button" title="Start the line where the song is now" onClick={startHere}>
            Start here
          </button>
          <button type="button" title="End the line where the song is now" onClick={endHere}>
            End here
          </button>
          <div className="button-group" role="group" aria-label="Move the line">
            <button
              type="button"
              className="icon-button"
              aria-label="Earlier by a sixteenth"
              title="Earlier by a sixteenth"
              onClick={() => lyrics.move(selected, -step, following)}
            >
              <Icon name="left" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Later by a sixteenth"
              title="Later by a sixteenth"
              onClick={() => lyrics.move(selected, step, following)}
            >
              <Icon name="right" />
            </button>
          </div>
          <label className="lyrics-check">
            <input
              type="checkbox"
              checked={following}
              onChange={(event) => setFollowing(event.target.checked)}
            />
            Move later lines too
          </label>
          <button type="button" onClick={() => setWriting(selected.id)}>
            Write
          </button>
          <button
            type="button"
            title="Split at the play marker when it is inside the line, or else in the middle"
            onClick={() => {
              if (!lyrics.split(selected)) setStatus('A line of one word cannot be split here.');
            }}
          >
            Split
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Delete the line"
            title="Delete the line"
            onClick={() => lyrics.remove(selected)}
          >
            <Icon name="remove" />
          </button>
        </div>
      )}
      {lines.length ? (
        <ol ref={list} className="lyrics-list" aria-label="Lyrics">
          {lines.map((line, index) => (
            <li key={line.id} data-selected={selected === line || undefined}>
              {writing === line.id ? (
                <LineInput
                  text={line.text}
                  label={`Words at ${barPosition(line.startTick, ppq)}`}
                  commit={(text, leave) => {
                    setWriting(undefined);
                    if (text.trim()) lyrics.change(line, { text: text.trim() });
                    if (!leave) focusLine(root, line.id);
                  }}
                  cancel={() => {
                    setWriting(undefined);
                    focusLine(root, line.id);
                  }}
                  split={(caret, text) => {
                    setWriting(undefined);
                    lyrics.split(line, caret, text);
                    focusLine(root, line.id);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="lyrics-row-words"
                  data-lyric={line.id}
                  aria-pressed={selected === line}
                  aria-current={index === heard ? 'true' : undefined}
                  onFocus={() => lyrics.select(line.id)}
                  onClick={() => lyrics.select(line.id)}
                  onDoubleClick={() => setWriting(line.id)}
                  onKeyDown={(event) => {
                    const neighbour =
                      event.key === 'ArrowUp'
                        ? index - 1
                        : event.key === 'ArrowDown'
                          ? index + 1
                          : -1;
                    if (lines[neighbour] && !event.altKey) {
                      event.preventDefault();
                      focusLine(root, lines[neighbour].id);
                    } else
                      lineKeys(event, line, {
                        lyrics,
                        root,
                        ppq,
                        following,
                        write: () => setWriting(line.id),
                      });
                  }}
                >
                  {line.text}
                </button>
              )}
              <span className="lyrics-time">
                {barPosition(Math.floor(line.startTick / ppq) * ppq, ppq)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="lyrics-empty">
          The song has no lyrics yet. Add a line, paste the text and tap along while the song plays,
          or import an SRT file.
        </p>
      )}
    </div>
  );
}
