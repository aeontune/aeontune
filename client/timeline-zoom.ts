import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

const DEFAULT_BAR_WIDTH = 64;
export const MIN_BAR_WIDTH = 8;
export const MAX_BAR_WIDTH = 512;

export function limitBarWidth(width: number) {
  return Math.round(Math.max(MIN_BAR_WIDTH, Math.min(MAX_BAR_WIDTH, width)));
}

/** The part of the timeline beside the track headings */
export function timelineLanes(element: HTMLElement) {
  const heading = element.querySelector<HTMLElement>('.lane-label')?.offsetWidth ?? 0;
  return {
    left: element.getBoundingClientRect().left + heading,
    width: element.clientWidth - heading,
  };
}

/** A place in the song and the distance from the left edge of the lanes where it stays */
interface Anchor {
  bar: number;
  x: number;
}

/**
 * Width of a bar on the timeline. Pinch the timeline, or turn the wheel with Ctrl held, to zoom
 * around the pointer. `zoom` zooms around the middle of the view, or the start of the song.
 * `showBars` fits a number of bars to the view.
 */
export function useTimelineZoom(region: RefObject<HTMLDivElement | null>) {
  const [barWidth, setBarWidth] = useState(DEFAULT_BAR_WIDTH);
  // The width on screen, and the requested one, which can be ahead of it
  const rendered = useRef(barWidth);
  const target = useRef(barWidth);
  const anchor = useRef<Anchor | undefined>(undefined);

  function anchorAt(element: HTMLElement, x: number): Anchor {
    return { bar: (element.scrollLeft + x) / rendered.current, x };
  }

  function show(element: HTMLElement, width: number, next: Anchor) {
    target.current = limitBarWidth(width);
    if (target.current === rendered.current) {
      element.scrollLeft = next.bar * rendered.current - next.x;
      return;
    }
    anchor.current = next;
    setBarWidth(target.current);
  }

  useLayoutEffect(() => {
    rendered.current = barWidth;
    if (region.current && anchor.current)
      region.current.scrollLeft = anchor.current.bar * barWidth - anchor.current.x;
    anchor.current = undefined;
  }, [barWidth, region]);

  useEffect(() => {
    const element = region.current;
    if (!element) return;
    let pinch: { bar: number; distance: number; width: number } | undefined;

    function fingers({ touches: [first, second] }: TouchEvent) {
      return {
        x: (first.clientX + second.clientX) / 2 - timelineLanes(element!).left,
        distance: Math.max(
          1,
          Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
        ),
      };
    }
    function start(event: TouchEvent) {
      if (event.touches.length !== 2) return;
      const { x, distance } = fingers(event);
      pinch = { bar: anchorAt(element!, x).bar, distance, width: rendered.current };
      element!.dataset.pinching = 'true';
      event.preventDefault();
    }
    function move(event: TouchEvent) {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const { x, distance } = fingers(event);
      show(element!, (pinch.width * distance) / pinch.distance, { bar: pinch.bar, x });
    }
    function end(event: TouchEvent) {
      if (event.touches.length < 2) pinch = undefined;
      // The finger that is left does not continue a drag.
      if (!event.touches.length) delete element!.dataset.pinching;
    }
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const x = event.clientX - timelineLanes(element!).left;
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const change = Math.max(-50, Math.min(50, event.deltaY * lines));
      show(element!, target.current * Math.exp(-change / 100), anchorAt(element!, x));
    }
    element.addEventListener('touchstart', start, { passive: false });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
      element.removeEventListener('wheel', wheel);
    };
  }, [region]);

  function zoom(factor: number) {
    const element = region.current;
    if (!element) return;
    // The start of the song stays in view when it is there.
    const x = element.scrollLeft ? timelineLanes(element).width / 2 : 0;
    show(element, target.current * factor, anchorAt(element, x));
  }

  function showBars(visible: number, keep: { edge: 'left' | 'right'; bar: number }) {
    const element = region.current;
    if (!element) return;
    const { width } = timelineLanes(element);
    show(element, width / visible, { bar: keep.bar, x: keep.edge === 'left' ? 0 : width });
  }

  return { barWidth, zoom, showBars };
}
