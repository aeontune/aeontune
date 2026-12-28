import { useRef } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { CommitSlider } from './commit-slider.js';

/** Share of the range for each pixel, the same as in the Monolith Player */
const TURN_PER_PIXEL = 0.007;
const DOUBLE_TAP_MS = 350;

export function turnKnob(
  { start, min, step }: { start: number; min: number; step: number },
  pixels: number,
) {
  const value = start + pixels * TURN_PER_PIXEL * (1 - min);
  const steps = Math.round((Math.min(1, Math.max(min, value)) - min) / step);
  return Number((min + steps * step).toFixed(4));
}

/**
 * A rotary control. Drag up or right to turn it, or use the keyboard on the slider inside it.
 * A double tap restores the initial value. It previews while it turns and commits once.
 */
export function Knob({
  label,
  value,
  text,
  min = 0,
  step = 0.01,
  initial,
  disabled,
  change,
  commit,
}: {
  label: string;
  value: number;
  text: string;
  min?: number;
  step?: number;
  initial?: number;
  disabled?: boolean;
  change: (value: number) => void;
  commit?: (value: number) => void;
}) {
  const drag = useRef<{ x: number; y: number; start: number; value: number } | undefined>(
    undefined,
  );
  const tapped = useRef(-Infinity);

  function press(event: PointerEvent<HTMLElement>) {
    const input = event.currentTarget.querySelector('input');
    if (!input || input.matches(':disabled') || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, start: value, value };
    input.focus({ preventScroll: true });
    event.preventDefault();
  }
  function move(event: PointerEvent<HTMLElement>) {
    const from = drag.current;
    if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const next = turnKnob(
      { start: from.start, min, step },
      event.clientX - from.x + from.y - event.clientY,
    );
    if (next === from.value) return;
    from.value = next;
    change(next);
  }
  function release(event: PointerEvent<HTMLElement>) {
    const from = drag.current;
    if (!from) return;
    drag.current = undefined;
    if (from.value !== from.start) {
      tapped.current = -Infinity;
      commit?.(from.value);
    } else if (event.timeStamp - tapped.current < DOUBLE_TAP_MS) {
      tapped.current = -Infinity;
      if (initial !== undefined && initial !== value) (commit ?? change)(initial);
    } else tapped.current = event.timeStamp;
  }

  return (
    <div className="knob">
      <span
        className="knob-dial"
        style={{ '--turn': (value - min) / (1 - min) } as CSSProperties}
        onPointerDown={press}
        onPointerMove={move}
        onLostPointerCapture={release}
      >
        <CommitSlider
          min={min}
          step={step}
          value={value}
          disabled={disabled}
          label={label}
          valueText={text}
          change={change}
          commit={(next) => commit?.(next)}
        />
      </span>
      <span aria-hidden="true">{label}</span>
      <span aria-hidden="true" className="knob-value">
        {text}
      </span>
    </div>
  );
}
