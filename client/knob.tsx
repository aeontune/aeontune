import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { CommitSlider } from './commit-slider.js';

/** Share of the range for each pixel, the same as in the Monolith Player */
const TURN_PER_PIXEL = 0.007;
/** How far a drawbar moves from end to end, the same as in the stylesheet */
const DRAWBAR_PIXELS = 56;
const DOUBLE_TAP_MS = 350;
/** A run of key presses ends after this pause. */
const KEY_RUN_MS = 500;
/** How long a brief value stays after a turn */
const BRIEF_VALUE_MS = 900;

export function turnKnob(
  { start, min, step }: { start: number; min: number; step: number },
  pixels: number,
) {
  const value = start + pixels * TURN_PER_PIXEL * (1 - min);
  const steps = Math.round((Math.min(1, Math.max(min, value)) - min) / step);
  return Number((min + steps * step).toFixed(4));
}

/** A drawbar stays under the pointer: the pixels of a knob for a pull of so many pixels down */
export const pulled = (pixels: number) => pixels / (DRAWBAR_PIXELS * TURN_PER_PIXEL);

/** How automation relates to a knob */
export type KnobAutomation = 'automated' | 'bypassed' | 'armed';

/** The value of the lane that a control follows. It is read on every frame while it moves. */
export function useFollowed(follow: (() => number | undefined) | undefined, moving?: boolean) {
  const [live, setLive] = useState<number>();
  const latest = useRef(follow);
  useEffect(() => {
    latest.current = follow;
  });
  useEffect(() => {
    if (!moving) return;
    let frame = 0;
    const read = () => {
      const next = latest.current?.();
      setLive(next === undefined ? undefined : Math.round(next * 100) / 100);
      frame = requestAnimationFrame(read);
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [moving]);
  return (moving ? live : undefined) ?? follow?.();
}

/**
 * A rotary control. Drag up or right to turn it, or use the keyboard on the slider inside it.
 * A double tap restores the initial value. It previews while it turns and commits once.
 */
export function Knob({
  label,
  value,
  format,
  min = 0,
  step = 0.01,
  initial,
  disabled,
  brief,
  drawbar,
  automation,
  follow,
  moving,
  change,
  commit,
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  min?: number;
  step?: number;
  initial?: number;
  disabled?: boolean;
  /** Show the value only while the knob turns, in place of the label */
  brief?: boolean;
  /** Drawn as a drawbar, which is pulled down for more */
  drawbar?: boolean;
  automation?: KnobAutomation;
  /** Reads the automated value, which the knob shows in place of its own */
  follow?: () => number | undefined;
  /** Whether the automated value changes by itself */
  moving?: boolean;
  change: (value: number) => void;
  commit?: (value: number) => void;
}) {
  const drag = useRef<
    { x: number; y: number; start: number; value: number; moved?: boolean } | undefined
  >(undefined);
  const tapped = useRef(-Infinity);
  const keys = useRef<{ timer: number; value: number } | undefined>(undefined);
  const [turned, setTurned] = useState<number>();
  const [recent, setRecent] = useState(false);
  const hide = useRef<number>(undefined);
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(
    () => () => {
      window.clearTimeout(keys.current?.timer);
      window.clearTimeout(hide.current);
    },
    [],
  );
  const followed = useFollowed(follow, moving);
  const shown = turned ?? followed ?? value;

  function showBriefly() {
    if (!brief) return;
    setRecent(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setRecent(false), BRIEF_VALUE_MS);
  }

  function turn(next: number) {
    setTurned(next);
    change(next);
  }
  function finish(next: number) {
    showBriefly();
    setTurned(undefined);
    latest.current?.(next);
  }
  function finishKeys() {
    if (!keys.current) return;
    window.clearTimeout(keys.current.timer);
    const { value } = keys.current;
    keys.current = undefined;
    finish(value);
  }

  function press(event: PointerEvent<HTMLElement>) {
    const input = event.currentTarget.querySelector('input');
    if (!input || input.matches(':disabled') || event.button !== 0 || drag.current) return;
    finishKeys();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, start: shown, value: shown };
    input.focus({ preventScroll: true });
    event.preventDefault();
  }
  function move(event: PointerEvent<HTMLElement>) {
    const from = drag.current;
    if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const pixels = drawbar
      ? pulled(event.clientY - from.y)
      : event.clientX - from.x + from.y - event.clientY;
    if (!pixels && !from.moved) return;
    const next = turnKnob({ start: from.start, min, step }, pixels);
    if (next === from.value) return;
    from.moved = true;
    from.value = next;
    turn(next);
  }
  function release(event: PointerEvent<HTMLElement>) {
    const from = drag.current;
    if (!from) return;
    drag.current = undefined;
    if (from.moved) {
      tapped.current = -Infinity;
      finish(from.value);
    } else if (event.timeStamp - tapped.current < DOUBLE_TAP_MS) {
      tapped.current = -Infinity;
      if (initial !== undefined && initial !== shown) {
        showBriefly();
        (commit ?? change)(initial);
      }
    } else tapped.current = event.timeStamp;
  }

  return (
    <div className={drawbar ? 'knob drawbar' : 'knob'} data-automation={automation}>
      <span
        className="knob-dial"
        style={{ '--turn': (shown - min) / (1 - min) } as CSSProperties}
        onPointerDown={press}
        onPointerMove={move}
        onLostPointerCapture={release}
        onBlur={finishKeys}
      >
        <CommitSlider
          min={min}
          step={step}
          value={shown}
          disabled={disabled}
          label={label}
          valueText={format(shown) + (automation ? ', ' + automation : '')}
          change={(next) => {
            window.clearTimeout(keys.current?.timer);
            keys.current = { value: next, timer: window.setTimeout(finishKeys, KEY_RUN_MS) };
            turn(next);
          }}
          commit={() => {}}
        />
      </span>
      {brief ? (
        <span
          aria-hidden="true"
          className="knob-label"
          data-value={turned !== undefined || recent ? format(shown) : undefined}
        >
          {label}
        </span>
      ) : (
        <>
          <span aria-hidden="true">{label}</span>
          <span aria-hidden="true" className="knob-value">
            {format(shown)}
          </span>
        </>
      )}
    </div>
  );
}
