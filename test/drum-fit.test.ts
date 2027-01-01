import { describe, expect, it } from 'vitest';
import { apart, levelCurve, levelsApart, search, wantedOf } from '../tools/drum-fit.js';

const RATE = 44_100;

/** A tone that dies away by 60 dB in `t60` seconds */
const tone = (frequency: number, t60: number, seconds = 1) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => {
    const t = i / RATE;
    return Math.sin(2 * Math.PI * frequency * t) * 10 ** ((-3 * t) / t60);
  });

describe('fit of a drum to a recording', () => {
  it('reads the level of a sound over time against its loudest place', () => {
    const levels = levelCurve(tone(1000, 0.5), RATE);
    expect(Math.max(...levels)).toBe(0);
    // 60 dB in half a second is 12 dB in 100 ms: the curve reads 96 ms after the start
    expect(levels[9] - levels[0]).toBeCloseTo(-11.5, 0);
    expect(levels.at(-1)).toBe(-60);
  });

  it('counts the difference of two levels up to a limit, and not where both are silent', () => {
    const levels = levelCurve(tone(200, 0.5), RATE);
    expect(levelsApart(levels, levels)).toBe(0);
    expect(levelsApart([0, -60, -60], [0, -60, -60])).toBe(0);
    expect(levelsApart([0, -10], [0, -16])).toBeCloseTo(Math.sqrt(18), 6);
    expect(levelsApart([0, 0], [0, -59])).toBeCloseTo(Math.sqrt(288), 6);
  });

  it('puts a sound at no distance from itself and a shorter one further away', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    expect(apart(tone(200, 0.5), wanted).total).toBeCloseTo(0, 6);
    const shorter = apart(tone(200, 0.1), wanted);
    expect(shorter.level).toBeGreaterThan(5);
    expect(shorter.total).toBeGreaterThan(shorter.distance);
  });

  it('finds the number that a sound was made with', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    const found = search({ t60: [0.05, 2] }, ({ t60 }) => tone(200, t60), wanted, {
      tries: 80,
      seed: 1,
    });
    expect(found.numbers.t60).toBeGreaterThan(0.45);
    expect(found.numbers.t60).toBeLessThan(0.55);
    expect(found.apart.total).toBeLessThan(0.5);
  });

  it('gives the same numbers for the same seed, and is never worse than where it starts', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    const run = (seed: number, start?: { t60: number }) =>
      search({ t60: [0.05, 2] }, ({ t60 }) => tone(200, t60), wanted, { tries: 20, seed, start });
    expect(run(7)).toEqual(run(7));
    const start = { t60: 0.5 };
    expect(run(3, start).apart.total).toBeLessThanOrEqual(apart(tone(200, 0.5), wanted).total);
  });

  it('takes a render that is not a number as the furthest of all', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    const found = search(
      { t60: [0.05, 2] },
      ({ t60 }) => (t60 < 0.3 ? new Float32Array(RATE).fill(NaN) : tone(200, t60)),
      wanted,
      { tries: 30, seed: 2, start: { t60: 0.1 } },
    );
    expect(found.numbers.t60).toBeGreaterThanOrEqual(0.3);
  });
});
