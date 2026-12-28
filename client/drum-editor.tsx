import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { NoteChange } from '../shared/project-edits.js';
import { drumRows, trackKit } from './drum-kit.js';
import {
  copySteps,
  PAGE_STEPS,
  paintFor,
  paintSteps,
  randomSteps,
  replaceSteps,
  stepNotes,
} from './drum-steps.js';
import type { CopiedStep, StepPaint } from './drum-steps.js';
import { Icon } from './icons.js';
import type { PatternEditorProps } from './note-editors.js';

/** Sounds that are always in view: kick, snare, clap and the hi-hats */
const MAIN_SOUNDS = 5;
/** On narrower steps a tap selects the sound, and its own steps are then large. */
const MIN_STEP_PIXELS = 30;
const SCROLL_PIXELS = 12;

// The copied steps stay when another bar or track opens.
let clipboard: { name: string; steps: readonly CopiedStep[] } | undefined;

interface Swipe {
  pointerId: number;
  pitch: number;
  /** Undefined when the gesture only selects the sound */
  paint: StepPaint | undefined;
  steps: Set<number>;
  last: HTMLElement;
  x: number;
  y: number;
}

const stepOf = (cell: HTMLElement) => Number(cell.dataset.step);

/** Marks the step that plays, without rendering the grid again. */
function usePlayingStep(
  playing: boolean,
  playedTick: () => number | undefined,
  stepTicks: number,
  page: number,
) {
  const grid = useRef<HTMLDivElement>(null);
  const read = useRef(playedTick);
  useEffect(() => {
    read.current = playedTick;
  });
  useEffect(() => {
    const element = grid.current;
    if (!playing || !element) return;
    let shown: number | undefined;
    let frame = 0;
    const mark = (step: number | undefined) => {
      if (step === shown) return;
      shown = step;
      for (const cell of element.querySelectorAll('[data-playing]'))
        cell.removeAttribute('data-playing');
      if (step === undefined) return;
      for (const cell of element.querySelectorAll(
        `[data-step="${step}"], [data-page="${Math.floor(step / PAGE_STEPS)}"]`,
      ))
        cell.setAttribute('data-playing', '');
    };
    const paint = () => {
      const tick = read.current();
      mark(tick === undefined ? undefined : Math.floor(tick / stepTicks));
      frame = requestAnimationFrame(paint);
    };
    paint();
    return () => {
      cancelAnimationFrame(frame);
      mark(undefined);
    };
  }, [playing, stepTicks, page]);
  return grid;
}

/** Rows of sixteen steps, as on a drum machine */
export function DrumEditor({
  target,
  track,
  pattern,
  ppq,
  edit,
  audition,
  playing,
  playedTick,
  bar = 0,
}: PatternEditorProps & {
  playing: boolean;
  /** Where the pattern plays, or undefined when it does not */
  playedTick: () => number | undefined;
  /** The bar of the pattern to open first */
  bar?: number;
}) {
  const stepTicks = ppq / 4;
  const count = Math.ceil(pattern.lengthTicks / stepTicks);
  const pages = Math.ceil(count / PAGE_STEPS);
  const [page, setPage] = useState(bar);
  const first = Math.min(page, pages - 1) * PAGE_STEPS;
  const [accents, setAccents] = useState(false);
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState(clipboard);
  const [cursor, setCursor] = useState(0);
  const rows = useMemo(() => [...drumRows(trackKit(track), pattern.notes)], [track, pattern.notes]);
  const [selected, setSelected] = useState(rows[0][0]);
  const [pitch, name] = rows.find(([item]) => item === selected) ?? rows[0];
  const used = new Set(pattern.notes.map((note) => note.pitch));
  const shown = rows.filter(
    ([item], index) => more || index < MAIN_SOUNDS || used.has(item) || item === pitch,
  );
  const [swiped, setSwiped] = useState<Pick<Swipe, 'pitch' | 'paint' | 'steps'>>();
  const swipe = useRef<Swipe | undefined>(undefined);
  const grid = usePlayingStep(playing, playedTick, stepTicks, first);

  function apply(changes: NoteChange[]) {
    if (changes.length && !track.locked)
      edit({ type: 'edit-notes', ...target, source: 'user', changes });
  }
  function paint(sound: number, step: number, accent: boolean) {
    const notes = stepNotes(pattern.notes, sound, stepTicks).get(step);
    apply(paintSteps(pattern, sound, stepTicks, [step], paintFor(notes, accent)));
  }
  function replace(next: readonly CopiedStep[]) {
    apply(replaceSteps(pattern, pitch, stepTicks, first, next));
  }

  function cellAt(target: Element | null) {
    const cell = target?.closest<HTMLElement>('.drum-step');
    return cell && grid.current?.contains(cell) ? cell : undefined;
  }
  function press(event: PointerEvent<HTMLElement>) {
    const cell = event.target instanceof Element ? cellAt(event.target) : undefined;
    if (!cell || event.button !== 0 || swipe.current) return;
    const sound = Number(cell.dataset.pitch);
    const step = stepOf(cell);
    const selects = cell.offsetWidth < MIN_STEP_PIXELS;
    if (!selects && track.locked) return;
    swipe.current = {
      pointerId: event.pointerId,
      pitch: sound,
      paint: selects
        ? undefined
        : paintFor(stepNotes(pattern.notes, sound, stepTicks).get(step), accents),
      steps: new Set([step]),
      last: cell,
      x: event.clientX,
      y: event.clientY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!selects) setSwiped({ ...swipe.current });
  }
  function move(event: PointerEvent<HTMLElement>) {
    const state = swipe.current;
    if (!state || state.pointerId !== event.pointerId) return;
    // An upright swipe is for scrolling, also when the page has no room to scroll.
    const upright = Math.abs(event.clientY - state.y);
    if (
      event.pointerType === 'touch' &&
      state.steps.size === 1 &&
      upright > SCROLL_PIXELS &&
      upright > Math.abs(event.clientX - state.x)
    ) {
      release(event, false);
      return;
    }
    if (!state.paint) return;
    const cell = cellAt(document.elementFromPoint(event.clientX, event.clientY));
    if (!cell || cell === state.last || Number(cell.dataset.pitch) !== state.pitch) return;
    // A fast swipe skips cells, so fill the gap when both are on the same line.
    const [from, to] = [stepOf(state.last), stepOf(cell)];
    if (cell.offsetTop === state.last.offsetTop)
      for (let step = Math.min(from, to); step <= Math.max(from, to); step++) state.steps.add(step);
    else state.steps.add(to);
    state.last = cell;
    setSwiped({ ...state, steps: new Set(state.steps) });
  }
  function release(event: PointerEvent<HTMLElement>, commit: boolean) {
    const state = swipe.current;
    if (!state || state.pointerId !== event.pointerId) return;
    swipe.current = undefined;
    setSwiped(undefined);
    if (!commit) return;
    setSelected(state.pitch);
    if (state.paint) apply(paintSteps(pattern, state.pitch, stepTicks, state.steps, state.paint));
  }
  function key(event: KeyboardEvent<HTMLElement>) {
    const cell = event.target instanceof Element ? cellAt(event.target) : undefined;
    if (!cell || event.ctrlKey || event.metaKey || event.altKey) return;
    const sound = Number(cell.dataset.pitch);
    const step = stepOf(cell);
    const row = shown.findIndex(([item]) => item === sound);
    const go = (nextRow: number, nextStep: number) =>
      grid.current
        ?.querySelector<HTMLElement>(
          `[data-pitch="${shown[nextRow]?.[0]}"][data-step="${nextStep}"]`,
        )
        ?.focus();
    if (event.key === 'ArrowLeft') go(row, step - 1);
    else if (event.key === 'ArrowRight') go(row, step + 1);
    else if (event.key === 'ArrowUp') go(row - 1, step);
    else if (event.key === 'ArrowDown') go(row + 1, step);
    else if (event.key.toLowerCase() === 'a') paint(sound, step, true);
    else return;
    event.preventDefault();
  }

  const pageSteps = Array.from(
    { length: Math.min(PAGE_STEPS, count - first) },
    (_, index) => first + index,
  );
  const tab = pageSteps.includes(cursor) ? cursor : first;
  return (
    <div className="drum-editor" ref={grid}>
      {(pages > 1 || track.workflow !== 'pattern') && (
        <div className="drum-tools">
          {/* A bar of the pattern workflow has these in its own bar. */}
          {track.workflow !== 'pattern' && (
            <div className="drum-all" role="group" aria-label="All sounds of the bar">
              <strong>All</strong>
              <div className="button-group">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Random drums for this bar"
                  title="Random drums for this bar"
                  disabled={track.locked}
                  onClick={() =>
                    apply(
                      rows.flatMap(([sound], index) =>
                        replaceSteps(
                          pattern,
                          sound,
                          stepTicks,
                          first,
                          index < MAIN_SOUNDS ? randomSteps(sound, Math.random) : [],
                        ),
                      ),
                    )
                  }
                >
                  <Icon name="random" />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Clear the drums of this bar"
                  title="Clear the drums of this bar"
                  disabled={track.locked || !used.size}
                  onClick={() =>
                    apply(
                      rows.flatMap(([sound]) => replaceSteps(pattern, sound, stepTicks, first, [])),
                    )
                  }
                >
                  <Icon name="remove" />
                </button>
              </div>
            </div>
          )}
          {pages > 1 && (
            <div className="button-group drum-pages" role="group" aria-label="Bars of the pattern">
              {Array.from({ length: pages }, (_, index) => (
                <button
                  key={index}
                  type="button"
                  className="icon-button"
                  data-page={index}
                  aria-label={`Steps of bar ${index + 1}`}
                  title={`Steps of bar ${index + 1}`}
                  aria-pressed={index * PAGE_STEPS === first}
                  onClick={() => setPage(index)}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="drum-ruler">
        <div className="drum-corner">
          <span>Sound</span>
          <button
            type="button"
            className="accent-button"
            aria-pressed={accents}
            title="Tap or swipe steps to accent them. A plain step loses its accent."
            disabled={track.locked}
            onClick={() => setAccents(!accents)}
          >
            <span className="accent-mark" aria-hidden="true" />
            Accent
          </button>
        </div>
        <div className="drum-numbers" aria-hidden="true">
          {pageSteps.map((step) => (
            <span key={step} data-step={step}>
              {(step % PAGE_STEPS) + 1}
            </span>
          ))}
        </div>
      </div>
      <div
        className="drum-rows"
        role="group"
        aria-label="Drum steps"
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={(event) => release(event, true)}
        onPointerCancel={(event) => release(event, false)}
        onContextMenu={(event) => {
          const cell = event.target instanceof Element ? cellAt(event.target) : undefined;
          if (!cell) return;
          event.preventDefault();
          if (!swipe.current && event.button === 2)
            paint(Number(cell.dataset.pitch), stepOf(cell), true);
        }}
        onKeyDown={key}
      >
        {shown.map(([sound, label]) => {
          const steps = stepNotes(pattern.notes, sound, stepTicks);
          const active = swiped?.pitch === sound ? swiped : undefined;
          return (
            <div
              key={sound}
              className="drum-row"
              role="group"
              aria-label={label}
              data-selected={sound === pitch || undefined}
            >
              <div className="drum-heading">
                <button
                  type="button"
                  className="drum-key"
                  aria-label={`Play ${label}`}
                  title={`Hear and select ${label}`}
                  onClick={() => {
                    setSelected(sound);
                    audition(sound);
                  }}
                >
                  {label}
                </button>
                {sound === pitch && (
                  <div className="button-group" role="group" aria-label={`Steps of ${name}`}>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Random ${name} steps`}
                      title={`Random ${name} steps`}
                      disabled={track.locked}
                      onClick={() => replace(randomSteps(pitch, Math.random))}
                    >
                      <Icon name="random" />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Copy ${name} steps`}
                      title={`Copy ${name} steps`}
                      disabled={!used.has(pitch)}
                      onClick={() => {
                        clipboard = { name, steps: copySteps(pattern, pitch, stepTicks, first) };
                        setCopied(clipboard);
                      }}
                    >
                      <Icon name="copy" />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Paste ${copied ? `${copied.name} steps ` : ''}to ${name}`}
                      title={`Paste ${copied ? `${copied.name} steps ` : ''}to ${name}`}
                      disabled={track.locked || !copied}
                      onClick={() => copied && replace(copied.steps)}
                    >
                      <Icon name="paste" />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Clear ${name} steps`}
                      title={`Clear ${name} steps`}
                      disabled={track.locked || !used.has(pitch)}
                      onClick={() => replace([])}
                    >
                      <Icon name="remove" />
                    </button>
                  </div>
                )}
              </div>
              <div className="drum-steps">
                {pageSteps.map((step) => {
                  const notes = steps.get(step);
                  const change = active?.steps.has(step) ? active.paint : undefined;
                  const on =
                    change === 'on' || change === 'accent' || (change !== 'off' && !!notes);
                  const accented =
                    on &&
                    (change === 'accent' ||
                      (change !== 'plain' && !!notes?.some(({ accent }) => accent)));
                  return (
                    <button
                      key={step}
                      type="button"
                      className="drum-step"
                      data-pitch={sound}
                      data-step={step}
                      data-number={(step % PAGE_STEPS) + 1}
                      data-accent={accented || undefined}
                      aria-label={`${label}, step ${step + 1}`}
                      aria-pressed={on}
                      aria-description={accented ? 'Accent' : undefined}
                      disabled={track.locked}
                      tabIndex={sound === pitch && step === tab ? 0 : -1}
                      onFocus={(event) => {
                        setCursor(step);
                        if (event.currentTarget.matches(':focus-visible')) setSelected(sound);
                      }}
                      onClick={(event) => {
                        // The pointer handlers have handled a tap already.
                        if (event.detail === 0) paint(sound, step, accents);
                      }}
                    >
                      {accented && <span className="accent-mark" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {rows.length > MAIN_SOUNDS && (
        <button
          type="button"
          className="drum-more"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          {more ? 'Used sounds only' : 'All sounds'}
          <Icon name="chevron" />
        </button>
      )}
    </div>
  );
}
