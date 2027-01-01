import { expect, it } from 'vitest';
import { engineValues } from './engine.js';
import type { InstrumentEngine } from './engine.js';
import { portable } from './portable.js';

it('writes what two processors make of one logarithm as the same number', () => {
  // The cutoff of a program of Kullervo on ARM and on x86
  expect(portable(0.38204267855941265)).toBe(portable(0.3820426785594127));
  expect(portable(-24)).toBe(-24);
  expect(portable(0.35)).toBe(0.35);
});

it('rounds the values of a program and keeps those that someone turned', () => {
  const param = { label: '', group: '', min: 0, max: 1, initial: 1 / 3 };
  const engine = {
    params: ['initial', 'program', 'turned'].map((id) => ({ ...param, id })),
    programs: [{ id: 'a', values: { program: 2 / 3, turned: 2 / 3 } }],
  } as unknown as InstrumentEngine;
  expect(engineValues(engine, { program: 'a', values: { turned: 1 / 7 } })).toEqual({
    initial: 0.333333333333,
    program: 0.666666666667,
    turned: 1 / 7,
  });
});
