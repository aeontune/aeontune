import { expect, it } from 'vitest';
import { WASM_INSTRUMENTS } from './settings.js';

it('offers a choice for every instrument with a version in Rust', () => {
  expect(WASM_INSTRUMENTS.map(({ label }) => label).sort()).toEqual([
    'Ahjo Kantele',
    'Hiisi',
    'Ilmarinen',
    'Kaleva',
    'Kullervo',
    'Louhi',
    'Otava',
    'Ukko',
  ]);
});
