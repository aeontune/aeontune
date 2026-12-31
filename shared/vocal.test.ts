import { describe, expect, it } from 'vitest';
import { nearestScaleNote, VOCAL_LIMITS, VOCAL_PRESETS, VOCAL_SCALES } from './vocal.js';

describe('vocal settings', () => {
  it('finds the nearest note of a scale in every key and octave', () => {
    expect(nearestScaleNote(60.4, 0, 'chromatic')).toBe(60);
    expect(nearestScaleNote(60.6, 0, 'chromatic')).toBe(61);
    // C sharp is not in C major, and is in A major.
    expect(nearestScaleNote(61.1, 0, 'major')).toBe(62);
    expect(nearestScaleNote(60.9, 9, 'major')).toBe(61);
    // The widest gap of a pentatonic scale is three semitones.
    expect(nearestScaleNote(65.4, 0, 'majorPentatonic')).toBe(64);
    expect(nearestScaleNote(65.6, 0, 'majorPentatonic')).toBe(67);
    // The leading note below the root
    expect(nearestScaleNote(46.8, 0, 'harmonicMinor')).toBe(47);
    expect(nearestScaleNote(46.8, 0, 'minor')).toBe(46);
  });

  it('has scales that start at their root and rise within an octave', () => {
    for (const degrees of Object.values(VOCAL_SCALES)) {
      expect(degrees[0]).toBe(0);
      expect([...degrees].sort((a, b) => a - b)).toEqual([...degrees]);
      expect(degrees.at(-1)).toBeLessThan(12);
    }
  });

  it('has presets within the limits of the settings', () => {
    expect(new Set(VOCAL_PRESETS.map(({ id }) => id)).size).toBe(VOCAL_PRESETS.length);
    for (const { values } of VOCAL_PRESETS)
      for (const [key, { min, max, step }] of Object.entries(VOCAL_LIMITS)) {
        const value = values[key as keyof typeof values];
        expect(value).toBeGreaterThanOrEqual(min);
        expect(value).toBeLessThanOrEqual(max);
        expect(value % step).toBe(0);
      }
  });
});
