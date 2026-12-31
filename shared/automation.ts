import type { AutomationPoint } from './project.js';

/** A pan lane goes from 0 to 1 with the center at 0.5. The pan of a track goes from -1 to 1. */
export const laneOfPan = (pan: number) => (pan + 1) / 2;
/** Rounded, so that a pan that went through a lane comes back as it was */
export const panOfLane = (value: number) => Math.round((value * 2 - 1) * 1e6) / 1e6;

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

/** The value of a switch, which holds from one point to the next */
export function steppedValue(points: readonly AutomationPoint[], tick: number, fallback: number) {
  return points[nextAutomationPoint(points, tick) - 1]?.value ?? fallback;
}

/** Add a point, or replace the one at the same tick. */
export function putAutomationPoint(points: readonly AutomationPoint[], point: AutomationPoint) {
  const next = nextAutomationPoint(points, point.tick);
  const before = points.slice(0, points[next - 1]?.tick === point.tick ? next - 1 : next);
  return [...before, point, ...points.slice(next)];
}

/** Move a point. It stays between its neighbours. */
export function moveAutomationPoint(
  points: readonly AutomationPoint[],
  index: number,
  { tick, value }: AutomationPoint,
  duration: number,
) {
  const least = index ? points[index - 1].tick + 1 : 0;
  const most = (points[index + 1]?.tick ?? duration) - 1;
  const moved = { tick: Math.max(least, Math.min(most, tick)), value };
  return points.map((point, other) => (other === index ? moved : point));
}

/** Drop the points that a straight line replaces within a tolerance. The ends stay. */
export function simplifyAutomation(points: readonly AutomationPoint[], tolerance: number) {
  const kept = new Set([0, points.length - 1]);
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span;
    const line = [points[from], points[to]];
    let farthest = 0;
    let error = tolerance;
    for (let index = from + 1; index < to; index++) {
      const { tick, value } = points[index];
      const distance = Math.abs(value - automationValue(line, tick, value));
      if (distance > error) {
        farthest = index;
        error = distance;
      }
    }
    if (!farthest) continue;
    kept.add(farthest);
    spans.push([from, farthest], [farthest, to]);
  }
  return points.filter((_, index) => kept.has(index));
}

/** Largest change that thinning makes to a recording: one step of a knob */
const RECORDING_TOLERANCE = 0.01 + 1e-9;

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
    let previous: AutomationPoint | undefined;
    for (const point of points) {
      if (previous && point.tick - previous.tick > ramp)
        written.set(point.tick - 1, previous.value);
      written.set(point.tick, point.value);
      previous = point;
    }
    if (previous) written.set(to, previous.value);
    const take = simplifyAutomation(
      [...written].map(([tick, value]) => ({ tick, value })).sort((a, b) => a.tick - b.tick),
      RECORDING_TOLERANCE,
    );
    // Points next to the take keep the rest of the lane in shape.
    const joints = [from - 1, to + 1]
      .filter((tick) => tick >= 0 && tick < duration)
      .map((tick) => ({ tick, value: automationValue(result, tick, base) }));
    result = [
      ...result.filter(({ tick }) => tick < from - 1),
      ...joints.filter(({ tick }) => tick < from),
      ...take,
      ...joints.filter(({ tick }) => tick > to),
      ...result.filter(({ tick }) => tick > to + 1),
    ];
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

/**
 * Write the positions that a switch was turned to while its track recorded. Each lands on the
 * nearest line of the grid before the end of the range, and holds until the next point of the
 * lane. The points between two turns of one gesture are replaced.
 */
export function recordSteps(
  lane: readonly AutomationPoint[],
  samples: readonly (LoopPlace & { value: number })[],
  { grid, end }: { grid: number; end: number },
): AutomationPoint[] {
  let result = [...lane];
  let previous: LoopPlace | undefined;
  for (const { cycle, tick, value } of samples) {
    const near = Math.round(tick / grid) * grid;
    const place = { cycle, tick: near < end ? near : Math.floor(tick / grid) * grid };
    const from = previous?.cycle === cycle ? previous.tick : Infinity;
    result = putAutomationPoint(
      result.filter((point) => point.tick <= from || point.tick >= place.tick),
      { tick: place.tick, value },
    );
    previous = place;
  }
  return result;
}
