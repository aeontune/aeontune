import { expect, it } from 'vitest';
import { formatDecibels, meterPosition } from './level-meter.js';

it('shows gain in decibels and maps peaks to a 60 dB scale', () => {
  expect(formatDecibels(1)).toBe('0.0 dB');
  expect(formatDecibels(0.5)).toBe('−6.0 dB');
  expect(formatDecibels(0)).toBe('−∞ dB');
  expect(meterPosition(0)).toBe(0);
  expect(meterPosition(1)).toBe(1);
  expect(meterPosition(2)).toBe(1);
  expect(meterPosition(10 ** (-30 / 20))).toBeCloseTo(0.5);
});
