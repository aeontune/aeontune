import { describe, expect, it } from 'vitest';
import { beatClock } from './beat-clock.js';

describe('beat clock', () => {
  it('tells its listeners of a new beat and not of the same one', () => {
    const clock = beatClock();
    const heard: number[] = [];
    const stop = clock.subscribe(() => heard.push(clock.get()));
    clock.set(480);
    clock.set(480);
    clock.set(960);
    expect(heard).toEqual([480, 960]);
    stop();
    clock.set(0);
    expect(heard).toEqual([480, 960]);
    expect(clock.get()).toBe(0);
  });

  it('lets a listener stop listening while a beat is told', () => {
    const clock = beatClock(480);
    const heard: string[] = [];
    const stop = clock.subscribe(() => {
      heard.push('first');
      stop();
    });
    clock.subscribe(() => heard.push('second'));
    clock.set(0);
    clock.set(480);
    expect(heard).toEqual(['first', 'second', 'second']);
  });
});
