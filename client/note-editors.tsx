import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent } from 'react';
import type { NoteChange, NoteFields, NoteTarget } from '../shared/project-edits.js';
import type { Pattern, ProjectNote, ProjectTrack } from '../shared/project.js';
import { editorId, pitchName } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { FIRST_SLICE_PITCH, patternLoop, slicePitch, trackLoops } from '../shared/sampler.js';
import { drumRows, trackKit } from './drum-kit.js';
import { useDragScroll } from './drag-scroll.js';
import { isGridClick } from './grid-click.js';
import type { Point } from './grid-click.js';

const ROW_HEIGHT = 28;
const STEPS_PER_BAR = 16;
const NORMAL_VELOCITY = 96;
type Mode = 'piano' | 'mono' | 'drums';

export interface PatternEditorProps {
  target: NoteTarget;
  track: ProjectTrack;
  pattern: Pattern;
  ppq: number;
  edit: EditProject;
  audition: (pitch: number) => void;
}

interface NoteDrag {
  note: ProjectNote;
  resize: boolean;
  x: number;
  y: number;
  left: number;
  top: number;
  fields?: Partial<NoteFields>;
}

/** A row for each slice of a sampler, the first at the bottom, and for notes without a slice */
export function sliceRows(count: number, notes: readonly Pick<ProjectNote, 'pitch'>[]) {
  const pitches = new Set([
    ...Array.from({ length: count }, (_, index) => slicePitch(index)),
    ...notes.map(({ pitch }) => pitch),
  ]);
  return new Map(
    [...pitches]
      .sort((a, b) => b - a)
      .map((pitch) => {
        const slice = pitch - FIRST_SLICE_PITCH;
        const name = slice >= 0 && slice < count ? `Slice ${slice + 1}` : pitchName(pitch);
        return [pitch, name] as const;
      }),
  );
}

function NoteRoll({
  target,
  track,
  pattern,
  ppq,
  edit,
  audition,
  mode,
}: PatternEditorProps & { mode: Mode }) {
  const step = ppq / 4;
  const columns = Math.ceil(pattern.lengthTicks / step);
  const stepWidth = Math.min(28, 16_000_000 / columns);
  const rollWidth = columns * stepWidth;
  const kitRows = useMemo(() => {
    if (mode === 'drums') return drumRows(trackKit(track), pattern.notes);
    const loop = trackLoops(track).get(patternLoop(track, pattern));
    return loop && sliceRows(loop.slices.length, pattern.notes);
  }, [mode, track, pattern]);
  const rows = useMemo(
    () => (kitRows ? [...kitRows.keys()] : Array.from({ length: 128 }, (_, index) => 127 - index)),
    [kitRows],
  );
  const names = (pitch: number) => kitRows?.get(pitch) ?? pitchName(pitch);
  const rowOf = new Map(rows.map((pitch, index) => [pitch, index]));
  const region = useRef<HTMLDivElement>(null);
  const drag = useRef<NoteDrag | undefined>(undefined);
  const skipClick = useRef(-Infinity);
  // Where a press began on the empty grid. A press on a note leaves it empty.
  const press = useRef<Point | undefined>(undefined);
  const [preview, setPreview] = useState<{ id: string; fields: Partial<NoteFields> }>();
  const [viewport, setViewport] = useState({ left: 0, top: 0, width: 900, height: 460 });
  const [cursor, setCursor] = useState({ column: 0, row: 0 });
  const panning = useDragScroll(
    (target) => !!target.closest('.roll-surface, .roll-ruler') && !target.closest('.roll-note'),
    'both',
  );
  const label =
    mode === 'drums'
      ? 'Drum step grid'
      : mode === 'mono'
        ? 'Mono sequencer grid'
        : 'Piano roll grid';

  useLayoutEffect(() => {
    const element = region.current;
    if (!element) return;
    const pitch = pattern.notes[0]?.pitch ?? (mode === 'mono' ? 45 : 64);
    const row = mode === 'drums' ? 0 : rows.indexOf(pitch);
    element.scrollTop = Math.max(0, (row - 4) * ROW_HEIGHT);
    const observer = new ResizeObserver(() => {
      setViewport((current) => ({
        ...current,
        width: element.clientWidth,
        height: element.clientHeight,
      }));
    });
    observer.observe(element);
    return () => observer.disconnect();
    // Only the opened pattern or editor should reposition the viewport.
  }, [mode]);

  const firstBar = Math.max(0, Math.floor(viewport.left / (STEPS_PER_BAR * stepWidth)) - 1);
  const lastBar = Math.min(
    Math.ceil(columns / STEPS_PER_BAR),
    Math.ceil((viewport.left + viewport.width) / (STEPS_PER_BAR * stepWidth)) + 1,
  );
  const visibleNotes = pattern.notes.filter((note) => {
    if (note.id === preview?.id) return true;
    const x = (note.startTick / step) * stepWidth;
    const y = (rowOf.get(note.pitch) ?? 0) * ROW_HEIGHT;
    return (
      x + (note.durationTicks / step) * stepWidth >= viewport.left - 120 &&
      x < viewport.left + viewport.width + 120 &&
      y >= viewport.top - 100 &&
      y < viewport.top + viewport.height + 100
    );
  });

  function apply(change: NoteChange) {
    if (!track.locked) edit({ type: 'edit-notes', ...target, source: 'user', changes: [change] });
  }
  function update(note: ProjectNote, fields: Partial<NoteFields>) {
    if (!note.locked) apply({ type: 'update', noteId: note.id, fields });
  }
  function clickNote(note: ProjectNote) {
    if (note.locked || performance.now() - skipClick.current < 350) return;
    if (mode === 'mono' && !note.slide) update(note, { slide: true });
    else apply({ type: 'delete', noteId: note.id });
  }
  function toggleCell(column: number, row: number) {
    const pitch = rows[row];
    const startTick = column * step;
    if (pitch === undefined || startTick < 0 || startTick >= pattern.lengthTicks) return;
    const present = pattern.notes.find(
      (note) => note.pitch === pitch && note.startTick === startTick,
    );
    if (present) {
      clickNote(present);
      return;
    }
    const mono = mode === 'mono' && pattern.notes.find((note) => note.startTick === startTick);
    if (mono) {
      update(mono, { pitch });
      return;
    }
    apply({
      type: 'add',
      id: editorId('note'),
      fields: {
        pitch,
        startTick,
        durationTicks: Math.min(step, pattern.lengthTicks - startTick),
        velocity: NORMAL_VELOCITY,
      },
    });
  }
  function clickGrid(event: MouseEvent<HTMLDivElement>) {
    const pressed = press.current;
    press.current = undefined;
    if (event.target !== event.currentTarget || event.detail === 0) return;
    // The release of a note that was dragged or stretched is not a click on the grid.
    const release = { x: event.clientX, y: event.clientY };
    if (!isGridClick(pressed, release, performance.now() - skipClick.current)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const column = Math.floor((event.clientX - bounds.left) / stepWidth);
    const row = Math.floor((event.clientY - bounds.top) / ROW_HEIGHT);
    setCursor({ column, row });
    toggleCell(column, row);
  }
  function dragNote(event: PointerEvent<HTMLDivElement>, note: ProjectNote) {
    if (event.button !== 0 || note.locked || track.locked || !region.current) return;
    skipClick.current = -Infinity;
    if (event.target instanceof Element)
      event.target.closest('button')?.setPointerCapture(event.pointerId);
    drag.current = {
      note,
      resize: event.target instanceof Element && !!event.target.closest('.roll-note-resize'),
      x: event.clientX,
      y: event.clientY,
      left: region.current.scrollLeft,
      top: region.current.scrollTop,
    };
  }
  function moveNote(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    const scroller = region.current;
    if (
      !state ||
      !scroller ||
      event.buttons !== 1 ||
      event.currentTarget.dataset.noteId !== state.note.id
    )
      return;
    if (!state.fields && Math.hypot(event.clientX - state.x, event.clientY - state.y) < 5) return;
    if (!event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = scroller.getBoundingClientRect();
    if (event.clientX > bounds.right - 20) scroller.scrollLeft += stepWidth;
    if (event.clientX < bounds.left + 100) scroller.scrollLeft -= stepWidth;
    if (!state.resize && event.clientY > bounds.bottom - 20) scroller.scrollTop += ROW_HEIGHT;
    if (!state.resize && event.clientY < bounds.top + 44) scroller.scrollTop -= ROW_HEIGHT;
    const dt =
      Math.round((event.clientX - state.x + scroller.scrollLeft - state.left) / stepWidth) * step;
    const dy = Math.round((event.clientY - state.y + scroller.scrollTop - state.top) / ROW_HEIGHT);
    const note = state.note;
    if (state.resize) {
      const remaining = pattern.lengthTicks - note.startTick;
      state.fields = {
        durationTicks: Math.min(
          remaining,
          Math.max(Math.min(step, remaining), note.durationTicks + dt),
        ),
      };
    } else {
      const row = Math.max(0, Math.min(rows.length - 1, (rowOf.get(note.pitch) ?? 0) + dy));
      const last = Math.floor((pattern.lengthTicks - note.durationTicks) / step) * step;
      const startTick =
        dt === 0
          ? note.startTick
          : Math.max(0, Math.min(last, Math.round(note.startTick / step) * step + dt));
      state.fields = { pitch: rows[row], startTick };
    }
    setPreview({ id: note.id, fields: state.fields });
  }
  function endDrag(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const state = drag.current;
    if (!state || event.currentTarget.dataset.noteId !== state.note.id) return;
    drag.current = undefined;
    setPreview(undefined);
    if (!state.fields) return;
    skipClick.current = performance.now();
    if (!commit) return;
    const startTick = state.fields.startTick;
    if (
      mode === 'mono' &&
      startTick !== undefined &&
      pattern.notes.some((note) => note.id !== state.note.id && note.startTick === startTick)
    )
      return;
    update(state.note, state.fields);
  }
  function focusCell(row: number, column: number) {
    setCursor({ row, column });
    const element = region.current;
    if (!element) return;
    const left = column * stepWidth;
    const top = row * ROW_HEIGHT;
    if (
      left < element.scrollLeft ||
      left + stepWidth > element.scrollLeft + element.clientWidth - 112
    )
      element.scrollLeft = Math.max(0, left - (element.clientWidth - 112) / 2);
    if (top < element.scrollTop || top + ROW_HEIGHT > element.scrollTop + element.clientHeight - 32)
      element.scrollTop = Math.max(0, top - (element.clientHeight - 32) / 2);
  }

  return (
    <div className="editor-stack">
      <p className="roll-help">
        Drag the grid to scroll. Click to{' '}
        {mode === 'mono' ? 'add a note, mark a slide, or remove it' : 'add or remove a note'}. Drag
        a note to move it or pull its right edge to resize. Right-click a note to toggle accent.
      </p>
      <div
        ref={region}
        className="editor-scroll note-roll-scroll"
        role="region"
        aria-label={label}
        onScroll={(event) => {
          const element = event.currentTarget;
          setViewport({
            left: element.scrollLeft,
            top: element.scrollTop,
            width: element.clientWidth,
            height: element.clientHeight,
          });
        }}
        {...panning}
      >
        <div
          className="note-roll"
          style={
            {
              '--roll-width': `${rollWidth}px`,
              '--step-width': `${stepWidth}px`,
              '--row-size': `${ROW_HEIGHT}px`,
            } as CSSProperties
          }
        >
          <div className="roll-corner">
            {mode === 'drums' ? 'Drum' : track.sampler ? 'Slice' : 'Pitch'}
          </div>
          <div className="roll-ruler" aria-hidden="true">
            {Array.from({ length: Math.max(0, lastBar - firstBar) }, (_, index) => {
              const bar = index + firstBar;
              return (
                <span key={bar} style={{ left: bar * STEPS_PER_BAR * stepWidth }}>
                  {bar + 1}
                </span>
              );
            })}
          </div>
          <div className="roll-keys">
            {rows.map((pitch) => (
              <button
                type="button"
                className={kitRows ? 'drum-key' : 'piano-key'}
                key={pitch}
                data-black={(!kitRows && [1, 3, 6, 8, 10].includes(pitch % 12)) || undefined}
                aria-label={kitRows ? `Play ${names(pitch)}` : `Play note ${names(pitch)}`}
                onClick={() => audition(pitch)}
              >
                {names(pitch)}
              </button>
            ))}
          </div>
          <div
            className="roll-surface"
            style={{ height: rows.length * ROW_HEIGHT }}
            tabIndex={0}
            aria-label={`${label} notes`}
            onFocus={() => {
              if (cursor.column === 0 && cursor.row === 0) {
                setCursor({
                  column: 0,
                  row: Math.min(
                    rows.length - 1,
                    Math.floor((region.current?.scrollTop ?? 0) / ROW_HEIGHT) + 2,
                  ),
                });
              }
            }}
            onPointerDown={(event) => {
              press.current =
                event.target === event.currentTarget && event.button === 0
                  ? { x: event.clientX, y: event.clientY }
                  : undefined;
            }}
            onClick={clickGrid}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              const { column, row } = cursor;
              if (event.key === 'Enter' || event.key === ' ') toggleCell(column, row);
              else if (event.key === 'ArrowLeft') focusCell(row, Math.max(0, column - 1));
              else if (event.key === 'ArrowRight')
                focusCell(row, Math.min(columns - 1, column + 1));
              else if (event.key === 'ArrowUp') focusCell(Math.max(0, row - 1), column);
              else if (event.key === 'ArrowDown')
                focusCell(Math.min(rows.length - 1, row + 1), column);
              else if (event.key.toLowerCase() === 'a') {
                const note = pattern.notes.find(
                  (note) => note.pitch === rows[row] && note.startTick === column * step,
                );
                if (note) update(note, { accent: !note.accent });
              } else return;
              event.preventDefault();
            }}
          >
            <span
              className="roll-cursor"
              aria-hidden="true"
              style={{
                left: cursor.column * stepWidth,
                top: cursor.row * ROW_HEIGHT,
                width: stepWidth,
              }}
            />
            {visibleNotes.map((note) => {
              const fields = preview?.id === note.id ? { ...note, ...preview.fields } : note;
              return (
                <div
                  key={note.id}
                  className="roll-note"
                  data-note-id={note.id}
                  data-accent={!!note.accent}
                  data-slide={!!note.slide}
                  style={{
                    left: (fields.startTick / step) * stepWidth,
                    top: (rowOf.get(fields.pitch) ?? 0) * ROW_HEIGHT + 2,
                    width: (fields.durationTicks / step) * stepWidth,
                  }}
                  onPointerDown={(event) => dragNote(event, note)}
                  onPointerMove={moveNote}
                  onPointerUp={(event) => endDrag(event, true)}
                  onPointerCancel={(event) => endDrag(event, false)}
                  onClick={(event) => event.stopPropagation()}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    skipClick.current = performance.now();
                    update(note, { accent: !note.accent });
                  }}
                >
                  <button
                    type="button"
                    className="roll-note-body"
                    aria-label={`${names(note.pitch)}, step ${Math.floor(note.startTick / step) + 1}${note.lyric ? `, says ${note.lyric}` : ''}`}
                    aria-description={note.slide ? 'Slide' : undefined}
                    disabled={note.locked || track.locked}
                    onClick={() => clickNote(note)}
                    onKeyDown={(event) => {
                      if (event.key.toLowerCase() === 'a') {
                        event.preventDefault();
                        update(note, { accent: !note.accent });
                      }
                    }}
                  >
                    {note.slide && <span aria-hidden="true">↗</span>}
                    {note.accent && <span aria-hidden="true">!</span>}
                  </button>
                  {note.lyric && (
                    <span className="roll-note-lyric" aria-hidden="true">
                      {note.lyric}
                    </span>
                  )}
                  <button
                    type="button"
                    className="roll-note-resize"
                    aria-label={`Resize ${names(note.pitch)} at step ${Math.floor(note.startTick / step) + 1}`}
                    disabled={note.locked || track.locked}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                      event.preventDefault();
                      const remaining = pattern.lengthTicks - note.startTick;
                      update(note, {
                        durationTicks: Math.min(
                          remaining,
                          Math.max(
                            Math.min(step, remaining),
                            note.durationTicks + (event.key === 'ArrowRight' ? step : -step),
                          ),
                        ),
                      });
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PianoRoll(props: PatternEditorProps) {
  return <NoteRoll {...props} mode="piano" />;
}
export function DrumGrid(props: PatternEditorProps) {
  return <NoteRoll {...props} mode="drums" />;
}
export function MonoSequencer(props: PatternEditorProps) {
  return <NoteRoll {...props} mode="mono" />;
}
