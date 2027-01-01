import { describe, expect, it } from 'vitest';
import { pulled, turnKnob } from './knob.js';

describe('knob', () => {
  it('turns by the dragged distance and stops at the ends', () => {
    const knob = { start: 0.5, min: 0, step: 0.01 };
    expect(turnKnob(knob, 0)).toBe(0.5);
    expect(turnKnob(knob, 10)).toBe(0.57);
    expect(turnKnob(knob, -1000)).toBe(0);
    expect(turnKnob(knob, 1000)).toBe(1);
  });
  it('keeps a drawbar under the pointer from end to end', () => {
    const bar = { start: 0, min: 0, step: 0.01 };
    expect(turnKnob(bar, pulled(56))).toBe(1);
    expect(turnKnob(bar, pulled(28))).toBe(0.5);
    expect(turnKnob({ ...bar, start: 1 }, pulled(-56))).toBe(0);
  });
  it('covers a range with a center and keeps coarse steps', () => {
    expect(turnKnob({ start: 0, min: -1, step: 0.01 }, 10)).toBe(0.14);
    expect(turnKnob({ start: 0.65, min: 0.1, step: 0.05 }, 9)).toBe(0.7);
  });
});
