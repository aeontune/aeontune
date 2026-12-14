import { useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';

/** A click stays a click until the pointer clears a small drag threshold. */
export function useDragScroll(canPan: (target: HTMLElement) => boolean, axes: 'x' | 'both') {
  const gesture = useRef<
    | {
        pointerId: number;
        x: number;
        y: number;
        left: number;
        top: number;
        moved: boolean;
      }
    | undefined
  >(undefined);
  const lastDrag = useRef(-Infinity);

  function finish(event: PointerEvent<HTMLElement>) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    if (gesture.current.moved) lastDrag.current = performance.now();
    gesture.current = undefined;
    delete event.currentTarget.dataset.panning;
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (
        event.button !== 0 ||
        event.pointerType === 'touch' ||
        !(event.target instanceof HTMLElement) ||
        !canPan(event.target)
      )
        return;
      const element = event.currentTarget;
      const bounds = element.getBoundingClientRect();
      // Leave native scrollbar thumbs in control.
      if (
        event.clientX - bounds.left >= element.clientWidth ||
        event.clientY - bounds.top >= element.clientHeight
      )
        return;
      lastDrag.current = -Infinity;
      gesture.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: element.scrollLeft,
        top: element.scrollTop,
        moved: false,
      };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const current = gesture.current;
      if (!current || current.pointerId !== event.pointerId || event.buttons !== 1) return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      const element = event.currentTarget;
      if (!current.moved) {
        if (Math.hypot(dx, axes === 'both' ? dy : 0) < 5) return;
        current.moved = true;
        element.setPointerCapture(event.pointerId);
        element.dataset.panning = 'true';
      }
      element.scrollLeft = current.left - dx;
      if (axes === 'both') element.scrollTop = current.top - dy;
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (event.detail !== 0 && performance.now() - lastDrag.current < 350) {
        event.preventDefault();
        event.stopPropagation();
        lastDrag.current = -Infinity;
      }
    },
  };
}
