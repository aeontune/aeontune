import { describe, expect, it } from 'vitest';
import { DRUM_CONTROLS, DRUM_SETTINGS } from '../../shared/drum-shapes.js';
import { median, turns } from './kaleva-speed.js';

describe('speed measurement of the listening page', () => {
  it('takes the middle of what it measured', () => {
    expect(median([5, 1, 40, 2, 3])).toBe(3);
    expect(median([7])).toBe(7);
    expect(median([])).toBe(0);
  });

  it.each(DRUM_CONTROLS)('turns %s from end to end and never leaves it where it was', (control) => {
    const { min, max, initial } = DRUM_SETTINGS[control];
    const values = turns(control);
    expect(values).toHaveLength(6);
    expect(new Set(values).size).toBe(6);
    for (const value of values) {
      expect(value).toBeGreaterThan(min);
      expect(value).toBeLessThan(max);
      // A knob at its initial value asks for no new sound, which would measure nothing
      expect(value).not.toBe(initial);
    }
    expect(values).toEqual([...values].sort((a, b) => a - b));
    // An even number of steps would land on the middle of a range that is as wide on both sides
    expect(turns('tune', 5)).not.toContain(0);
  });
});
