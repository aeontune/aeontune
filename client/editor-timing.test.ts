import { describe, expect, it } from 'vitest';
import { barPosition } from './editor-controls.js';
import { ticksAtPosition } from './editor-timing.js';

describe('musical editor positions', () => {
  it.each([480, 960])('round-trips grid and off-grid ticks at %d PPQ', (ppq) => {
    expect(ticksAtPosition('1.1', ppq)).toBe(0);
    expect(ticksAtPosition('2.3', ppq)).toBe(6 * ppq);
    for (const tick of [0, 1, ppq - 1, ppq * 4, ppq * 20 + 13, 0x0fffffff - 1]) {
      expect(ticksAtPosition(barPosition(tick, ppq), ppq)).toBe(tick);
    }
  });

  it.each(['', '0.1', '1.0', '1.5', '2.1+480', '2.1-20', '1.1+1.5', '9999999999999.1'])(
    'rejects invalid position %j',
    (position) => {
      expect(ticksAtPosition(position, 480)).toBeNaN();
    },
  );
});
