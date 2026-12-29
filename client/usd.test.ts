import { expect, it } from 'vitest';
import { usd } from './usd.js';

it('shows whole cents and never hides a small cost', () => {
  expect([0, 1, 10_000, 10_001, 20_000_000].map(usd)).toEqual([
    '$0.00',
    '$0.01',
    '$0.01',
    '$0.02',
    '$20.00',
  ]);
});
