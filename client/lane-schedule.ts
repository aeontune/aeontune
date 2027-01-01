import {
  automationValue,
  linePoints,
  nextAutomationPoint,
  steppedValue,
} from '../shared/automation.js';
import type { AutomationPoint } from '../shared/project.js';
import type { ClipTiming } from './audio-track/clip-player.js';

/** The part of a pass that a lane writes: from a tick at a time of the audio clock to a tick */
interface Stretch {
  readonly cycle: number;
  readonly when: number;
  readonly first: number;
  readonly last: number;
}

/**
 * The passes that begin before the horizon, from the one that plays at `from` or from `next` if
 * that is later. The one that plays is written from where it is.
 */
export function* stretches(
  { anchor, length, range, secondsPerTick, lastCycle }: ClipTiming,
  next: number | undefined,
  from: number,
  horizon: number,
): Generator<Stretch> {
  const current = Math.max(0, Math.floor((from - anchor) / length));
  for (let cycle = Math.max(next ?? current, current); cycle <= lastCycle; cycle++) {
    const start = anchor + cycle * length;
    if (start >= horizon) return;
    const when = Math.max(start, from);
    const first = range.start + (when - start) / secondsPerTick;
    // Leave the boundary for the next cycle's initial value, including any jump.
    yield { cycle, when, first, last: Math.max(first, range.end - 0.000001) };
  }
}

/** Write a stretch of a lane to a parameter. The fallback applies before the first point. */
export function writeLane(
  param: AudioParam,
  lane: readonly AutomationPoint[],
  { when, first, last }: Pick<Stretch, 'when' | 'first' | 'last'>,
  secondsPerTick: number,
  fallback: number,
  scale: (value: number) => number,
  exponential = false,
) {
  const points = linePoints(lane);
  let index = nextAutomationPoint(points, first);
  param.setValueAtTime(scale(automationValue(points, first, fallback)), when);
  const ramp = (tick: number, value: number) => {
    const time = when + (tick - first) * secondsPerTick;
    if (exponential) param.exponentialRampToValueAtTime(scale(value), time);
    else param.linearRampToValueAtTime(scale(value), time);
  };
  if (index === 0 && points[0]?.tick <= last) {
    param.setValueAtTime(scale(points[0].value), when + (points[0].tick - first) * secondsPerTick);
    index++;
  }
  while (index < points.length && points[index].tick <= last) {
    const point = points[index++];
    ramp(point.tick, point.value);
  }
  if (index > 0 && index < points.length) ramp(last, automationValue(points, last, fallback));
}

/** Write a stretch of the lane of a switch, which keeps the value of a point until the next one. */
export function writeSteps(
  param: AudioParam,
  points: readonly AutomationPoint[],
  { when, first, last }: Pick<Stretch, 'when' | 'first' | 'last'>,
  secondsPerTick: number,
  fallback: number,
  scale: (value: number) => number,
) {
  param.setValueAtTime(scale(steppedValue(points, first, fallback)), when);
  let index = nextAutomationPoint(points, first);
  for (; index < points.length && points[index].tick <= last; index++) {
    const { tick, value } = points[index];
    param.setValueAtTime(scale(value), when + (tick - first) * secondsPerTick);
  }
}
