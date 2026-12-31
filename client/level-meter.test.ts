import { expect, it } from 'vitest';
import { formatDecibels, formatLevel, meterPosition } from './level-meter.js';

it('shows gain in decibels and maps peaks to a 60 dB scale', () => {
  expect(formatDecibels(1)).toBe('0.0 dB');
  expect(formatDecibels(0.5)).toBe('−6.0 dB');
  expect(formatDecibels(0)).toBe('−∞ dB');
  expect(meterPosition(0)).toBe(0);
  expect(meterPosition(1)).toBe(1);
  expect(meterPosition(2)).toBe(1);
  expect(meterPosition(10 ** (-30 / 20))).toBeCloseTo(0.5);
});

it('shows a loudness and a limiter reading with their unit, and a dash without one', () => {
  expect(formatLevel(-14.24, 'LUFS')).toBe('−14.2 LUFS');
  expect(formatLevel(-4.786, 'dBTP', 2)).toBe('−4.79 dBTP');
  expect(formatLevel(0, 'dB')).toBe('0.0 dB');
  // A reduction that rounds to nothing has no minus.
  expect(formatLevel(-0.04, 'dB')).toBe('0.0 dB');
  expect(formatLevel(-Infinity, 'LUFS')).toBe('–');
  expect(formatLevel(undefined, 'dB')).toBe('–');
});
