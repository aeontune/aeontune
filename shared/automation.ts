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

export function mergeAutomation(
  existing: readonly AutomationPoint[],
  recording: ReadonlyMap<number, number>,
) {
  const points = new Map(existing.map(({ tick, value }) => [tick, value]));
  for (const [tick, value] of recording) points.set(tick, value);
  return [...points].sort(([a], [b]) => a - b).map(([tick, value]) => ({ tick, value }));
}
