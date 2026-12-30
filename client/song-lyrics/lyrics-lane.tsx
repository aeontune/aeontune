import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Project } from '../../shared/project.js';
import { movedLine, resizedLine } from '../../shared/song-lyrics.js';
import type { LyricLine } from '../../shared/song-lyrics.js';
import { barPosition } from '../editor-controls.js';
import { Icon } from '../icons.js';
import { focusLine, lineKeys, LineInput, lyricStep } from './line-input.js';
import type { SongLyrics } from './use-song-lyrics.js';

type Place = Pick<LyricLine, 'startTick' | 'durationTicks'>;

/**
 * The lyrics on the timeline, above the tracks. Drag a line to move it and its edges to change
 * where it starts and ends, double-click it to write, and use the plus of an empty bar for a new
 * line. The first line is written in the Lyrics panel, so a song without words has no lane.
 */
export function LyricsLane({
  project,
  lyrics,
  columns,
  barWidth,
  view,
}: {
  project: Project;
  lyrics: SongLyrics;
  /** The bars in view, from 0 */
  columns: readonly number[];
  barWidth: number;
  /** The ticks in view */
  view: { start: number; end: number };
}) {
  const { ppq, durationTicks } = project;
  const bar = ppq * 4;
  const step = lyricStep(ppq);
  const root = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState<string>();
  /** Where a new line is written */
  const [draft, setDraft] = useState<number>();
  const [drag, setDrag] = useState<{ id: string; place: Place }>();
  const grip = useRef<{ x: number; moved: boolean } | undefined>(undefined);
  const pixels = (ticks: number) => (ticks / bar) * barWidth;
  const visible = lyrics.lines.filter(
    (line) => line.startTick < view.end && line.startTick + line.durationTicks > view.start,
  );
  if (!lyrics.lines.length) return null;

  /** The handlers of a part of a line that is dragged. `at` places the line under the pointer. */
  function dragged(line: LyricLine, at: (ticks: number) => Place) {
    const placeAt = (event: PointerEvent) =>
      at(((event.clientX - grip.current!.x) / barWidth) * bar);
    const cancel = () => {
      grip.current = undefined;
      setDrag(undefined);
    };
    return {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        grip.current = { x: event.clientX, moved: false };
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const current = grip.current;
        if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        if (Math.abs(event.clientX - current.x) > 4) current.moved = true;
        if (current.moved) setDrag({ id: line.id, place: placeAt(event) });
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        if (grip.current?.moved) {
          lyrics.change(line, placeAt(event));
          lyrics.select(line.id);
        }
        cancel();
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    };
  }
  const snapped = (tick: number) => Math.round(tick / step) * step;

  function edge(line: LyricLine, side: 'start' | 'end') {
    const from = side === 'start' ? line.startTick : line.startTick + line.durationTicks;
    const place = (tick: number) => resizedLine(durationTicks, line, side, tick, step);
    return (
      <button
        type="button"
        className="lyric-edge"
        data-side={side}
        // Only the selected line has its edges in the order of the Tab key.
        tabIndex={lyrics.selected === line ? 0 : -1}
        aria-label={`${side === 'start' ? 'Start' : 'End'} of “${line.text}” at ${barPosition(from, ppq)}`}
        title={`Drag to move the ${side} of the line, or use Left and Right`}
        {...dragged(line, (ticks) => place(snapped(from + ticks)))}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          lyrics.change(line, place(from + (event.key === 'ArrowLeft' ? -step : step)));
        }}
      />
    );
  }

  return (
    <div className="lane-row lyrics-row" ref={root}>
      <div className="lane-label lyrics-title">
        <strong>Lyrics</strong>
        <button
          type="button"
          className="icon-button"
          aria-label="Add a line of lyrics at the play marker"
          title="Add a line of lyrics at the play marker"
          onClick={() => {
            setWriting(undefined);
            setDraft(lyrics.marker());
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="lane-clips lyrics-lane">
        <div className="timeline-slots">
          {columns.map((column) => {
            const tick = column * bar;
            const empty = !visible.some(
              (line) => line.startTick < tick + bar && line.startTick + line.durationTicks > tick,
            );
            return empty && tick < durationTicks ? (
              <button
                type="button"
                key={tick}
                style={{ left: column * barWidth }}
                aria-label={`Add a line of lyrics at bar ${column + 1}`}
                onClick={() => {
                  setWriting(undefined);
                  setDraft(tick);
                }}
              >
                +
              </button>
            ) : null;
          })}
        </div>
        {visible.map((line) => {
          const { startTick, durationTicks: length } = drag?.id === line.id ? drag.place : line;
          return (
            <div
              key={line.id}
              className="lyric-block"
              data-selected={lyrics.selected === line || undefined}
              data-moving={drag?.id === line.id || undefined}
              data-writing={writing === line.id || undefined}
              style={{ left: pixels(startTick), width: pixels(length) }}
            >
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
                <>
                  <button
                    type="button"
                    className="lyric-words"
                    data-lyric={line.id}
                    aria-pressed={lyrics.selected === line}
                    aria-label={`“${line.text}” at ${barPosition(line.startTick, ppq)}`}
                    title={`${line.text}\nDrag to move. Enter writes, Alt and the arrows move, S splits and Delete deletes.`}
                    {...dragged(line, (ticks) =>
                      movedLine(durationTicks, line, snapped(line.startTick + ticks)),
                    )}
                    onFocus={() => lyrics.select(line.id)}
                    onClick={() => lyrics.select(line.id)}
                    onDoubleClick={() => setWriting(line.id)}
                    onKeyDown={(event) =>
                      lineKeys(event, line, {
                        lyrics,
                        root,
                        ppq,
                        write: () => setWriting(line.id),
                      })
                    }
                  >
                    {line.text}
                  </button>
                  {edge(line, 'start')}
                  {edge(line, 'end')}
                </>
              )}
            </div>
          );
        })}
        {draft !== undefined && (
          <div
            key={`draft-${draft}`}
            className="lyric-block"
            data-writing
            style={{ left: pixels(draft), width: barWidth }}
          >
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
      </div>
    </div>
  );
}
