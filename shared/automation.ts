import type { AutomationPoint } from './project.js';

/** Index of the first point after a position. Points are sorted by tick. */
export function nextAutomationPoint(points: readonly AutomationPoint[], tick: number) {
  let first = 0;
  let end = points.length;
  while (first < end) {
    const mid = Math.floor((first + end) / 2);
    if (points[mid].tick <= tick) first = mid + 1;
    else end = mid;
  }
  return first;
}

export function automationValue(
  points: readonly AutomationPoint[],
  tick: number,
  fallback: number,
) {
  const next = nextAutomationPoint(points, tick);
  if (!next) return fallback;
  const from = points[next - 1];
  const to = points[next];
  return to
    ? from.value + ((to.value - from.value) * (tick - from.tick)) / (to.tick - from.tick)
    : from.value;
}

/** A position in looped playback */
export interface LoopPlace {
  readonly cycle: number;
  readonly tick: number;
}

/**
 * Replace the part of a lane that a control was held over. The lane keeps its earlier shape on
 * both sides. A hold can pass the loop boundary, and later passes replace earlier ones.
 */
export function recordAutomation(
  lane: readonly AutomationPoint[],
  samples: readonly (LoopPlace & { value: number })[],
  end: LoopPlace,
  {
    range,
    duration,
    base,
    ramp,
  }: {
    range: { start: number; end: number };
    duration: number;
    /** Value of the control where the lane is empty */
    base: number;
    /** Longest gap in ticks to glide over. A longer one was a control held still. */
    ramp: number;
  },
): AutomationPoint[] {
  let result = [...lane];
  if (!samples.length) return result;

  function replace(from: number, to: number, points: readonly AutomationPoint[]) {
    const written = new Map<number, number>();
    if (from > 0) written.set(from - 1, automationValue(result, from - 1, base));
    if (to + 1 < duration) written.set(to + 1, automationValue(result, to + 1, base));
    let previous: AutomationPoint | undefined;
    for (const point of points) {
      if (previous && point.tick - previous.tick > ramp)
        written.set(point.tick - 1, previous.value);
      written.set(point.tick, point.value);
      previous = point;
    }
    if (previous) written.set(to, previous.value);
    const kept = result.filter(({ tick }) => (tick < from || tick > to) && !written.has(tick));
    result = [...kept, ...[...written].map(([tick, value]) => ({ tick, value }))].sort(
      (a, b) => a.tick - b.tick,
    );
  }

  let cycle = samples[0].cycle;
  let points: AutomationPoint[] = [];
  function advance(place: LoopPlace) {
    const held = points[points.length - 1];
    if (place.cycle === cycle && place.tick >= held.tick) return;
    const last = range.end - 1;
    replace(points[0].tick, Math.max(last, held.tick), points);
    points = [{ tick: range.start, value: held.value }];
    if (place.cycle - cycle > 1) replace(range.start, last, points);
    cycle = place.cycle;
  }
  for (const { value, ...place } of samples) {
    if (points.length) advance(place);
    points.push({ tick: place.tick, value });
  }
  advance(end);
  replace(points[0].tick, end.tick, points);
  return result;
}
