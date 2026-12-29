import { useEffect, useRef } from 'react';
import type { PatternEditorProps } from './note-editors.js';

/** The steps in view at once, one bar of sixteenth notes */
export const PAGE_STEPS = 16;

export interface StepEditorProps extends PatternEditorProps {
  playing: boolean;
  /** Where the pattern plays, or undefined when it does not */
  playedTick: () => number | undefined;
  /** The bar of the pattern to open first */
  bar?: number;
}

export const stepsOfPage = (first: number, count: number) =>
  Array.from({ length: Math.min(PAGE_STEPS, count - first) }, (_, index) => first + index);

/** Marks the step that plays, without rendering the grid again. */
export function usePlayingStep(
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

/** A button for each bar of a longer pattern */
export function StepPages({
  pages,
  page,
  open,
}: {
  pages: number;
  page: number;
  open: (page: number) => void;
}) {
  if (pages < 2) return null;
  return (
    <div className="button-group step-pages" role="group" aria-label="Bars of the pattern">
      {Array.from({ length: pages }, (_, index) => (
        <button
          key={index}
          type="button"
          className="icon-button"
          data-page={index}
          aria-label={`Steps of bar ${index + 1}`}
          title={`Steps of bar ${index + 1}`}
          aria-pressed={index === page}
          onClick={() => open(index)}
        >
          {index + 1}
        </button>
      ))}
    </div>
  );
}

/** The places after the end of a pattern that is shorter than a page */
export function StepsAfterEnd({ steps }: { steps: readonly number[] }) {
  return Array.from({ length: PAGE_STEPS - steps.length }, (_, index) => (
    <span key={`after-${index}`} className="step-after" aria-hidden="true" />
  ));
}

export function StepNumbers({ steps }: { steps: readonly number[] }) {
  return (
    <div className="step-numbers" aria-hidden="true">
      {steps.map((step) => (
        <span key={step} data-step={step}>
          {(step % PAGE_STEPS) + 1}
        </span>
      ))}
    </div>
  );
}
