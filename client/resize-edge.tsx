import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { limitSize, SIZE_LIMITS } from './workspace-layout.js';
import type { SizeName } from './workspace-layout.js';
import { setWorkspaceSizes, useWorkspaceSize } from './workspace-sizes.js';

/** Pixels for each press of an arrow key */
const KEY_STEP = 16;

/**
 * An edge that sets a remembered size: drag it, or use the arrow keys, Home and End. The size
 * follows the pointer through a CSS variable and is saved when the edge is released, so that a
 * drag does not draw the studio again at every step.
 */
export function ResizeEdge({
  name,
  label,
  edge,
  target,
}: {
  name: SizeName;
  label: string;
  /** The side of its box that the edge is on. Dragging away from the box makes the box larger. */
  edge: 'bottom' | 'left';
  /** The element whose `--<name>` variable holds the size */
  target: () => HTMLElement | null;
}) {
  const size = useWorkspaceSize(name);
  const drag = useRef<{ from: number; size: number; next: number }>(undefined);
  const { min, max } = SIZE_LIMITS[name];
  const variable = '--' + name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
  const position = (event: PointerEvent) => (edge === 'bottom' ? event.clientY : -event.clientX);

  function keyDown(event: KeyboardEvent) {
    const grow = edge === 'bottom' ? 'ArrowDown' : 'ArrowLeft';
    const shrink = edge === 'bottom' ? 'ArrowUp' : 'ArrowRight';
    const next =
      event.key === grow
        ? size + KEY_STEP
        : event.key === shrink
          ? size - KEY_STEP
          : event.key === 'Home'
            ? min
            : event.key === 'End'
              ? max
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    setWorkspaceSizes({ [name]: limitSize(name, next) });
  }

  return (
    <div
      className="resize-edge"
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={edge === 'bottom' ? 'horizontal' : 'vertical'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size}
      aria-valuetext={`${size} pixels`}
      title={`${label}: drag, or use the arrow keys`}
      data-edge={edge}
      onKeyDown={keyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { from: position(event), size, next: size };
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        const from = drag.current;
        if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        from.next = limitSize(name, from.size + position(event) - from.from);
        target()?.style.setProperty(variable, from.next + 'px');
      }}
      onLostPointerCapture={() => {
        const from = drag.current;
        drag.current = undefined;
        if (from && from.next !== from.size) setWorkspaceSizes({ [name]: from.next });
      }}
    />
  );
}
