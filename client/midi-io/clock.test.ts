import { describe, expect, it } from 'vitest';
import { performanceTimeOf } from './clock.js';

describe('audio clock to MIDI time', () => {
  it('uses the pair of clocks that the browser reports, with the latency of the output in it', () => {
    // The device plays context time 2.00 at 10 000 ms, while the context renders 2.05.
    const clock = {
      currentTime: 2.05,
      getOutputTimestamp: () => ({ contextTime: 2, performanceTime: 10_000 }),
    };
    const stamp = performanceTimeOf(clock, 10_001);
    expect(stamp(2)).toBe(10_000);
    expect(stamp(2.5)).toBe(10_500);
    expect(stamp(3.25)).toBeCloseTo(11_250, 6);
  });

  it('falls back to the current time and the latency of the context without a usable pair', () => {
    const base = { currentTime: 4, outputLatency: 0.02, baseLatency: 0.005 };
    const expected = 20_000 + 500 + 20;
    for (const getOutputTimestamp of [
      undefined,
      // Before the clock runs, and after a pause, a browser reports zeros or an old pair.
      () => ({ contextTime: 0, performanceTime: 0 }),
      () => ({ contextTime: 1, performanceTime: 20_000 - 501 }),
      () => ({ contextTime: Number.NaN, performanceTime: 20_000 }),
      () => ({}),
      () => {
        throw new Error('not allowed');
      },
    ]) {
      expect(performanceTimeOf({ ...base, getOutputTimestamp }, 20_000)(4.5)).toBeCloseTo(
        expected,
        6,
      );
    }
    // The base latency stands in for an unknown output latency, and no latency counts as none.
    expect(performanceTimeOf({ currentTime: 4, baseLatency: 0.005 }, 20_000)(4)).toBeCloseTo(
      20_005,
      6,
    );
    expect(performanceTimeOf({ currentTime: 4, outputLatency: 0 }, 20_000)(4)).toBe(20_000);
    expect(performanceTimeOf({ currentTime: 4 }, 20_000)(3.9)).toBeCloseTo(19_900, 6);
  });

  it('keeps the spacing of notes exact whatever the offset between the clocks', () => {
    const stamp = performanceTimeOf(
      { currentTime: 100, getOutputTimestamp: () => ({ contextTime: 99.9, performanceTime: 777 }) },
      800,
    );
    const sixteenth = 60 / 124 / 4;
    expect(stamp(100 + 16 * sixteenth) - stamp(100)).toBeCloseTo(16 * sixteenth * 1000, 6);
  });
});

describe('offset between the clocks', () => {
  /** A browser whose pair of clocks is off by some noise at every reading */
  function noisy(noise: number[]) {
    let reading = 0;
    const clock = {
      currentTime: 0,
      getOutputTimestamp: () => ({
        contextTime: clock.currentTime,
        performanceTime: 1000 + clock.currentTime * 1000 + noise[reading++ % noise.length],
      }),
    };
    return clock;
  }

  it('follows noisy measurements slowly, so that a steady rhythm stays steady', () => {
    const clock = noisy([0, 0.9, -0.8, 0.7, -0.9, 0.8, -0.7]);
    const stamps: number[] = [];
    for (let beat = 0; beat < 40; beat++) {
      clock.currentTime = beat * 0.5;
      stamps.push(performanceTimeOf(clock, 1000 + beat * 500)(beat * 0.5 + 0.1));
    }
    const gaps = stamps.slice(1).map((stamp, index) => stamp - stamps[index]);
    // The measurements differ by up to 1.8 ms from one to the next. The stamps hardly do.
    for (const gap of gaps) expect(Math.abs(gap - 500)).toBeLessThan(0.1);
    expect(Math.abs(stamps.at(-1)! - (1000 + 39 * 500 + 100))).toBeLessThan(0.5);
  });

  it('takes a jump at once, as after a pause or a change of the output device', () => {
    let pair = { contextTime: 0, performanceTime: 1000 };
    const clock = { currentTime: 0, getOutputTimestamp: () => pair };
    expect(performanceTimeOf(clock, 1000)(1)).toBe(2000);
    // The audio clock stood still for three seconds.
    pair = { contextTime: 0, performanceTime: 4000 };
    expect(performanceTimeOf(clock, 4000)(1)).toBe(5000);
    // Another output device plays 40 ms later.
    pair = { contextTime: 0.5, performanceTime: 4540 };
    expect(performanceTimeOf(clock, 4540)(1)).toBe(5040);
    // A millisecond is noise, and only a tenth of it is followed.
    pair = { contextTime: 1, performanceTime: 5041 };
    expect(performanceTimeOf(clock, 5041)(1)).toBeCloseTo(5040.1, 6);
  });
});
