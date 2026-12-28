import { describe, expect, it } from 'vitest';
import { limitBarWidth, MAX_BAR_WIDTH, MIN_BAR_WIDTH } from './timeline-zoom.js';

describe('timeline zoom', () => {
  it('keeps the bar width in whole pixels within its limits', () => {
    expect(limitBarWidth(100.4)).toBe(100);
    expect(limitBarWidth(1)).toBe(MIN_BAR_WIDTH);
    expect(limitBarWidth(10_000)).toBe(MAX_BAR_WIDTH);
  });
});
