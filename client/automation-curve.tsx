import { useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import {
  holdPoint,
  holdsAt,
  moveAutomationPoint,
  nextAutomationPoint,
  putAutomationPoint,
} from '../shared/automation.js';
import type { AutomationPoint } from '../shared/project.js';
import { barPosition } from './editor-controls.js';

/** Space above and below the curve, where a handle at either limit still fits */
const EDGE = 14;
/** A drag starts after this distance. A sideways move below it keeps the position. */
const SLOP = 4;
const DOUBLE_TAP_MS = 350;

interface Drag {
  index: number;
  x: number;
  y: number;
  /** The lane when the drag began. Another edit cancels the drag. */
  points: readonly AutomationPoint[];
  moved: boolean;
  next: readonly AutomationPoint[];
}

/** The nearest value that a point can have, on a scale of so many steps from 0 to 1 */
const nearest = (value: number, steps: number) =>
  Math.round(Math.max(0, Math.min(1, value)) * steps) / steps;

/**
 * The curve of an automation lane. Tap an empty place to add a point, drag a point to move it
 * and double tap it to remove it. The selected point can hold its value until the next one. Every
 * change commits once. The lane of a switch is drawn in steps, and its points snap to the positions
 * of the switch.
 */
export function AutomationCurve({
  label,
  points,
  base,
  bypassed,
  locked,
  ppq,
  duration,
  ticksPerPixel,
  view,
  steps,
  format,
  commit,
}: {
  label: string;
  points: readonly AutomationPoint[];
  /** Value that applies before the first point */
  base: number;
  bypassed: boolean;
  locked: boolean;
  ppq: number;
  duration: number;
  ticksPerPixel: number;
  /** Visible ticks */
  view: { start: number; end: number };
  /** For a switch: the steps between its first and its last position */
  steps?: number;
  /** The value of a point in words */
  format: (value: number) => string;
  commit: (points: readonly AutomationPoint[]) => void;
}) {
  const lane = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  // The point under the latest press, and the tap before it
  const pressed = useRef<{ index: number; moved: boolean } | undefined>(undefined);
  const tapped = useRef({ time: -Infinity, tick: -1 });
  const [draft, setDraft] = useState<{ index: number; points: readonly AutomationPoint[] }>();
  /** Tick of the point that was added, tapped, moved or focused last */
  const [selected, setSelected] = useState<number>();
  const shown = draft?.points ?? points;
  const grid = ppq / 4;
  const roundValue = (value: number) => nearest(value, steps ?? 100);
  const width = duration / ticksPerPixel;

  function place(event: { clientX: number; clientY: number }) {
    const box = lane.current!.getBoundingClientRect();
    return {
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      height: box.height - 2 * EDGE,
    };
  }

  function add(event: MouseEvent<HTMLElement>) {
    if (locked || event.target !== event.currentTarget) return;
    const { x, y, height } = place(event);
    if (x < 0 || x >= width) return;
    const tick = Math.min(duration - 1, Math.round((x * ticksPerPixel) / grid) * grid);
    // A point among held values holds too, so that a step is added to steps.
    const hold = holdsAt(points, tick) && { hold: true as const };
    const value = roundValue(1 - (y - EDGE) / height);
    commit(putAutomationPoint(points, { tick, value, ...hold }));
    setSelected(tick);
  }

  function toggleHold(index: number) {
    if (!steps) commit(holdPoint(points, index, !points[index].hold));
  }

  /** Handles overlap where points are dense, so the closest point wins, not the top handle. */
  function closest(event: PointerEvent<HTMLElement>, first: number, last: number) {
    const { x, y, height } = place(event);
    let best = first;
    let distance = Infinity;
    for (let index = first; index < last; index++) {
      const { tick, value } = points[index];
      const next = Math.hypot(tick / ticksPerPixel - x, EDGE + (1 - value) * height - y);
      if (next < distance) {
        best = index;
        distance = next;
      }
    }
    return best;
  }

  function move(event: PointerEvent<HTMLElement>) {
    const from = drag.current;
    if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (from.points !== points || event.currentTarget.closest('[data-pinching]')) {
      cancel();
      return;
    }
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.moved && Math.hypot(dx, dy) < SLOP) return;
    from.moved = true;
    const point = from.points[from.index];
    const tick =
      Math.abs(dx) < SLOP
        ? point.tick
        : Math.round((point.tick + dx * ticksPerPixel) / grid) * grid;
    const value = roundValue(point.value - dy / place(event).height);
    from.next = moveAutomationPoint(from.points, from.index, { tick, value }, duration);
    setDraft({ index: from.index, points: from.next });
  }
  function cancel() {
    drag.current = undefined;
    setDraft(undefined);
  }
  function release() {
    const from = drag.current;
    if (!from) return;
    cancel();
    if (!from.moved || from.points !== points) return;
    const before = from.points[from.index];
    const after = from.next[from.index];
    setSelected(after.tick);
    if (before.tick !== after.tick || before.value !== after.value) commit(from.next);
  }

  function remove(index: number) {
    commit(points.filter((_, other) => other !== index));
  }

  function tap(event: MouseEvent) {
    const press = pressed.current;
    pressed.current = undefined;
    if (!press || press.moved || press.index >= points.length) return;
    const { tick } = points[press.index];
    const previous = tapped.current;
    if (previous.tick === tick && event.timeStamp - previous.time < DOUBLE_TAP_MS) {
      tapped.current = { time: -Infinity, tick: -1 };
      remove(press.index);
    } else tapped.current = { time: event.timeStamp, tick };
    setSelected(tick);
  }

  function key(event: KeyboardEvent, index: number) {
    const { tick, value } = points[index];
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(index);
      return;
    }
    if (event.key.toLowerCase() === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      toggleHold(index);
      return;
    }
    const moves: Partial<Record<string, AutomationPoint>> = {
      ArrowLeft: { tick: (Math.ceil(tick / grid) - 1) * grid, value },
      ArrowRight: { tick: (Math.floor(tick / grid) + 1) * grid, value },
      ArrowUp: { tick, value: roundValue(value + 1 / (steps ?? 100)) },
      ArrowDown: { tick, value: roundValue(value - 1 / (steps ?? 100)) },
    };
    const next = moves[event.key];
    if (!next) return;
    event.preventDefault();
    const moved = moveAutomationPoint(points, index, next, duration);
    setSelected(moved[index].tick);
    commit(moved);
  }

  // One point outside each side keeps the line whole at the edges of the view.
  const first = Math.max(0, nextAutomationPoint(shown, view.start) - 1);
  const last = Math.min(shown.length, nextAutomationPoint(shown, view.end) + 1);
  const visible = shown.slice(first, last);
  const start = Math.min(width, shown.length ? shown[0].tick / ticksPerPixel : width);
  let line = '';
  let holds = false;
  for (const { tick, value, hold } of visible) {
    // A switch holds its position until the next point, and so does a point that is told to.
    if (holds) line += `H${tick / ticksPerPixel}`;
    line += `${line ? 'L' : 'M'}${tick / ticksPerPixel} ${1 - value}`;
    holds = !!steps || !!hold;
  }
  if (visible.length && last === shown.length) line += `H${width}`;
  // The drawing covers only the view, because a zoomed song is tens of thousands of pixels wide.
  const left = Math.min(width, view.start / ticksPerPixel);
  const drawn = Math.max(1, Math.min(width, view.end / ticksPerPixel) - left);
  // Lines for sixteenth notes or beats, when they have room
  const lines = [grid, ppq].find((ticks) => ticks / ticksPerPixel >= 12);
  const describe = ({ tick, value, hold }: AutomationPoint) =>
    `${barPosition(tick, ppq)}, ${format(value)}${hold && !steps ? ', holds' : ''}`;
  const held = draft && shown[draft.index];
  const chosen = locked || draft ? -1 : points.findIndex(({ tick }) => tick === selected);

  return (
    <div
      ref={lane}
      className="automation-curve"
      role="group"
      aria-label={`${label} curve`}
      data-bypassed={bypassed || undefined}
      data-locked={locked || undefined}
      style={
        {
          width,
          '--edge': `${EDGE}px`,
          '--grid-step': lines && `${lines / ticksPerPixel}px`,
        } as CSSProperties
      }
      onClick={add}
    >
      <svg
        viewBox={`${left} 0 ${drawn} 1`}
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{ left, width: drawn }}
      >
        <path className="curve-base" d={`M0 ${1 - base}H${start}`} />
        <path d={line} />
      </svg>
      {!locked &&
        visible.map((point, offset) => {
          const index = first + offset;
          return (
            <button
              key={index}
              type="button"
              className="curve-point"
              data-hold={(!steps && point.hold) || undefined}
              data-selected={index === chosen || undefined}
              aria-label={`${label} point at ${describe(point)}`}
              title={`Drag to move. Double tap to remove.${steps ? '' : ' H holds the value.'}`}
              style={
                { left: point.tick / ticksPerPixel, '--level': 1 - point.value } as CSSProperties
              }
              onPointerDown={(event) => {
                if (event.button !== 0 || drag.current) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = {
                  index: closest(event, first, last),
                  x: event.clientX,
                  y: event.clientY,
                  points,
                  moved: false,
                  next: points,
                };
                pressed.current = drag.current;
              }}
              onPointerMove={move}
              onPointerUp={release}
              onPointerCancel={cancel}
              onLostPointerCapture={cancel}
              onClick={tap}
              onFocus={() => setSelected(point.tick)}
              onKeyDown={(event) => key(event, index)}
            />
          );
        })}
      {held && (
        <output
          className="curve-readout"
          data-below={held.value > 0.75 || undefined}
          style={{ left: held.tick / ticksPerPixel, '--level': 1 - held.value } as CSSProperties}
        >
          {describe(held)}
        </output>
      )}
      {chosen >= 0 && !steps && (
        <div className="curve-tools">
          <span>{describe({ ...points[chosen], hold: undefined })}</span>
          <button
            type="button"
            aria-pressed={!!points[chosen].hold}
            title="Keep the value until the next point (H)"
            onClick={() => toggleHold(chosen)}
          >
            Hold
          </button>
        </div>
      )}
      {!points.length && !locked && <small>Tap to add a point</small>}
    </div>
  );
}
