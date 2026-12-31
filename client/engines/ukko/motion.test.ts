import { describe, expect, it } from 'vitest';
import { MOTION_NAMES, motionAt, MOTIONS } from './motion.js';

const at = (name: string, beat: number) => {
  const place = { phase: 0, depth: 0, middle: 0 };
  motionAt(
    MOTIONS.find((motion) => motion.name === name)!,
    beat,
    place,
  );
  return place;
};

describe('Ukko wobble patterns', () => {
  it('lasts whole bars without gaps and stays inside the depth of the LFO', () => {
    expect(MOTION_NAMES).toEqual(['Off', ...MOTIONS.map(({ name }) => name)]);
    for (const { name, beats, moves } of MOTIONS) {
      expect([4, 8], name).toContain(beats);
      let end = 0;
      for (const { from, beats: length, cycle, depth, middle } of moves) {
        expect(from, name).toBeCloseTo(end, 6);
        end = from + length;
        // Each move holds whole cycles, so that it ends as closed as it began.
        expect(length / cycle, name).toBeCloseTo(Math.round(length / cycle), 6);
        expect(depth, name).toBeGreaterThan(0.3);
        expect(Math.abs(middle) + depth, name).toBeLessThanOrEqual(1.11);
      }
      expect(end, name).toBeCloseTo(beats, 6);
    }
  });

  it('opens to another place on neighbouring wobbles', () => {
    for (const { name, moves } of MOTIONS) {
      const tops = moves.map(({ middle, depth }) => middle + depth);
      expect(Math.max(...tops) - Math.min(...tops), name).toBeGreaterThan(0.4);
      tops.slice(1).forEach((top, i) => expect(top, `${name} ${i}`).not.toBeCloseTo(tops[i], 2));
    }
  });

  it('changes its rate and depth inside every pattern but the rolling one', () => {
    for (const { name, moves } of MOTIONS) {
      const rates = new Set(moves.map(({ cycle }) => cycle));
      const depths = new Set(moves.map(({ depth }) => depth));
      if (name === 'Rolling') expect(rates.size).toBe(1);
      else {
        expect(rates.size, name).toBeGreaterThan(1);
        expect(depths.size, name).toBeGreaterThan(1);
      }
    }
  });

  it('reads the pattern at any beat of a song and starts it again after its last bar', () => {
    expect(at('Rolling', 0)).toEqual({ phase: 0, depth: 0.5, middle: -0.45 });
    expect(at('Rolling', 0.375)).toMatchObject({ phase: 0.5, middle: -0.1 });
    expect(at('Rolling', 4 * 37 + 0.375)).toMatchObject({ phase: 0.5, middle: -0.1 });
    expect(at('Speed-up', 0.5)).toMatchObject({ phase: 0.5, depth: 0.8 });
    expect(at('Speed-up', 3.999).phase).toBeCloseTo(0.996, 3);
  });
});
