import { expect, it } from 'vitest';
import { portable } from './portable.js';

it('writes what two processors make of one logarithm as the same number', () => {
  // The cutoff of a program of Kullervo on ARM and on x86
  expect(portable(0.38204267855941265)).toBe(portable(0.3820426785594127));
  expect(portable(-24)).toBe(-24);
  expect(portable(0.35)).toBe(0.35);
});
