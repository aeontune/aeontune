import { describe, expect, it } from 'vitest';
import { notes, notesPath, STEPS, type Part } from '../site/src/clips.js';

describe('clips drawn on the site', () => {
  it.each<Part>(['drums', 'bass', 'chords', 'lead'])(
    'keeps the notes of %s inside the clip',
    (part) => {
      const found = notes(part, 4);
      expect(found.length).toBeGreaterThan(0);
      for (const { step, row, length } of found) {
        expect(step + length).toBeLessThanOrEqual(4 * STEPS);
        expect(row).toBeGreaterThanOrEqual(0);
        expect(row).toBeLessThan(12);
      }
    },
  );

  it('draws a later clip from its own bar', () => {
    expect(notesPath('drums', 1, 2).startsWith(`M${2 * STEPS} `)).toBe(true);
  });
});
