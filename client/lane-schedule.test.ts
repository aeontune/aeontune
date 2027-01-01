import { describe, expect, it } from 'vitest';
import type { AutomationPoint } from '../shared/project.js';
import { writeLane } from './lane-schedule.js';
import { panSteps } from './mix-lane.js';

/** Everything that a stretch of a lane asks of an audio parameter */
function written(points: readonly AutomationPoint[], first: number, last: number) {
  const calls: [string, number, number][] = [];
  const note = (name: string) => (value: number, time: number) => calls.push([name, value, time]);
  const param = {
    setValueAtTime: note('set'),
    linearRampToValueAtTime: note('line'),
    exponentialRampToValueAtTime: note('curve'),
  } as unknown as AudioParam;
  writeLane(param, points, { when: 10, first, last }, 0.001, 0.5, (value) => value);
  return calls;
}

describe('points that hold', () => {
  const held = [0.2, 0.9, 0.4, 0.4, 0.7].map((value, index) => ({
    tick: 100 + index * 120,
    value,
    hold: true as const,
  }));
  /** The same steps with a point right before each one, as songs without such points have them */
  const pairs = held.flatMap(({ tick, value }, index) => [
    ...(index ? [{ tick: tick - 1, value: held[index - 1].value }] : []),
    { tick, value },
  ]);

  it('write what a pair of points for each step writes, from wherever a pass begins', () => {
    for (const first of [0, 100, 150, 219, 219.5, 220, 400, 900])
      for (const last of [first, 340.5, 1000])
        if (last >= first) expect(written(held, first, last)).toEqual(written(pairs, first, last));
    expect(panSteps(held)).toEqual(panSteps(pairs));
  });

  it('can stand between lines', () => {
    const lane = [
      { tick: 0, value: 0 },
      { tick: 100, value: 1, hold: true as const },
      { tick: 200, value: 0 },
      { tick: 300, value: 1 },
    ];
    const times = [0, 100, 199, 200, 300].map((tick) => 10 + tick * 0.001);
    const calls = written(lane, 0, 999);
    expect(calls.slice(0, 5).map(([, , time]) => time)).toEqual(times);
    expect(calls.slice(0, 5).map(([, value]) => value)).toEqual([0, 1, 1, 0, 1]);
  });
});
