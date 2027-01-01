import { automationValue, linePoints, panOfLane } from '../shared/automation.js';
import type { AutomationPoint } from '../shared/project.js';
import type { ClipTiming } from './audio-track/clip-player.js';
import { monoTrim } from './channel-effects.js';
import { stretches, writeLane } from './lane-schedule.js';

export const NO_POINTS: readonly AutomationPoint[] = [];

/** Seconds in which a fader or a pan moves to a lane that was changed while it plays */
const GLIDE = 0.01;
/** Time constant of a move of the fader or the pan by hand */
export const FADER_SMOOTHING = 0.006;

/** A parameter that a lane moves */
interface Target {
  readonly param: AudioParam;
  /** The value that the parameter takes for a value of the lane */
  readonly scale: (value: number) => number;
  /** The points as this parameter needs them */
  readonly points?: (points: readonly AutomationPoint[]) => readonly AutomationPoint[];
}

export const volumeTarget = (gain: AudioParam): Target => ({
  param: gain,
  scale: (value) => value,
});

/** Steps of a pan lane between which the correction of a mono channel is a straight line */
const PAN_STEPS = 16;
const stepped = new WeakMap<readonly AutomationPoint[], readonly AutomationPoint[]>();

/**
 * The same line with more points: one wherever it crosses a sixteenth of the way from left to
 * right, the center among them. `monoTrim` is a curve with a corner at the center, and lines
 * between these points stay within 0.04 dB of it.
 */
export function panSteps(points: readonly AutomationPoint[]) {
  const known = stepped.get(points);
  if (known) return known;
  const result: AutomationPoint[] = [];
  const lines = linePoints(points);
  lines.forEach((point, index) => {
    result.push(point);
    const next = lines[index + 1];
    if (!next || next.value === point.value) return;
    const way = Math.sign(next.value - point.value);
    let step =
      way > 0 ? Math.floor(point.value * PAN_STEPS) + 1 : Math.ceil(point.value * PAN_STEPS) - 1;
    for (; (next.value - step / PAN_STEPS) * way > 0; step += way) {
      const value = step / PAN_STEPS;
      const share = (value - point.value) / (next.value - point.value);
      result.push({ tick: point.tick + (next.tick - point.tick) * share, value });
    }
  });
  stepped.set(points, result);
  return result;
}

/** The panner, and with a reverb the gain that keeps the level of a mono channel */
export const panTargets = (pan: AudioParam, trim: AudioParam | undefined): Target[] => [
  { param: pan, scale: panOfLane },
  ...(trim
    ? [{ param: trim, scale: (value: number) => monoTrim(panOfLane(value)) - 1, points: panSteps }]
    : []),
];

const samePoints = (a: readonly AutomationPoint[], b: readonly AutomationPoint[]) =>
  a === b ||
  (a.length === b.length &&
    a.every(
      ({ tick, value, hold }, index) =>
        tick === b[index].tick && value === b[index].value && hold === b[index].hold,
    ));

/**
 * The lane of a fader or of a pan. While it has points it owns its parameters, and without points
 * they belong to the control of the mixer. Sound that plays never jumps when the lane is edited,
 * taken over or left: the parameters glide from the value that is heard. That value is worked out
 * here, because not every browser can tell it.
 */
export class MixLane {
  private nextCycle?: number;
  /** What the lane has written, as a value for each time of the audio clock */
  private written?: (time: number) => number;
  private params: readonly AudioParam[];
  /** Until `ready` the parameters leave the value that was heard at `since`. */
  private start?: { held: number; since: number; ready: number; glides: boolean };

  constructor(
    private readonly targets: () => readonly Target[],
    private points: readonly AutomationPoint[],
    /** The value of the control, which applies before the first point */
    private base: number,
  ) {
    this.params = targets().map(({ param }) => param);
  }

  private value(time: number) {
    if (!this.written) return this.base;
    if (!this.start || time >= this.start.ready) return this.written(time);
    const { held, since, ready, glides } = this.start;
    if (!glides) return held;
    return held + ((this.written(ready) - held) * (time - since)) / (ready - since);
  }

  /** Hold the value that is heard. What the lane wrote from now on is void. */
  private hold(now: number, ready: number, glides: boolean) {
    const held = this.value(now);
    this.params = this.targets().map(({ param, scale }) => {
      param.cancelScheduledValues(now);
      param.setValueAtTime(scale(held), now);
      return param;
    });
    this.nextCycle = undefined;
    this.start = { held, since: now, ready, glides };
  }

  /**
   * Take the points and the value of the control. Returns whether the lane moves the parameters.
   * If not, the caller moves them to the value of the control.
   */
  follow(
    points: readonly AutomationPoint[],
    base: number,
    passes: ClipTiming,
    now: number,
    horizon: number,
  ) {
    const targets = this.targets();
    const moved =
      base !== this.base ||
      !samePoints(points, this.points) ||
      targets.length !== this.params.length ||
      targets.some(({ param }, index) => param !== this.params[index]);
    const before = this.points.length > 0;
    if (!moved || (!before && !points.length)) {
      this.base = base;
      this.params = targets.map(({ param }) => param);
      return points.length > 0;
    }
    this.hold(now, now + GLIDE, true);
    this.points = points;
    this.base = base;
    if (points.length) {
      this.schedule(passes, now, horizon);
      return true;
    }
    this.written = undefined;
    this.start = undefined;
    for (const { param, scale } of targets)
      param.setTargetAtTime(scale(base), now, FADER_SMOOTHING);
    return false;
  }

  /** The place stays, and the clock or the passes that lie ahead of it have changed. */
  rewrite(passes: ClipTiming, now: number, horizon: number) {
    if (!this.points.length) return;
    this.hold(now, now + GLIDE, true);
    this.schedule(passes, now, horizon);
  }

  /**
   * Another place of the song sounds from a time on. Until then the sounds of the old place fade
   * out at the level and the place in the stereo field that they had.
   */
  jump(now: number, sounds: number) {
    if (this.points.length) this.hold(now, sounds, false);
  }

  /** Write the passes that begin before the horizon. */
  schedule(passes: ClipTiming, now: number, horizon: number) {
    const { points, base } = this;
    if (!points.length) return;
    const { anchor, length, range, secondsPerTick, lastCycle } = passes;
    const from = Math.max(now, this.start?.ready ?? 0);
    for (const stretch of stretches(passes, this.nextCycle, from, horizon)) {
      const glides = this.nextCycle === undefined && this.start?.glides;
      for (const { param, scale, points: shape } of this.targets()) {
        if (glides) {
          const value = automationValue(points, stretch.first, base);
          param.linearRampToValueAtTime(scale(value), stretch.when);
        }
        writeLane(param, shape?.(points) ?? points, stretch, secondsPerTick, base, scale);
      }
      this.nextCycle = stretch.cycle + 1;
    }
    this.written = (time) => {
      const elapsed = Math.max(0, time - anchor);
      const cycle = Math.floor(elapsed / length);
      const seconds = cycle > lastCycle ? length : elapsed - cycle * length;
      return automationValue(points, range.start + seconds / secondsPerTick, base);
    };
  }
}
