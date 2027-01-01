import { expect, it } from 'vitest';
import { INSTRUMENTS, NATIVE_KITS } from '../../tools/instrument-spec.js';
import { file } from './parity.js';

it.each([...INSTRUMENTS, ...NATIVE_KITS])(
  '$id in Rust has the controls and programs of the studio',
  (instrument) => {
    // After a change of them run `npm run build:native`.
    expect(file(instrument.specFile)).toBe(instrument.spec());
  },
);
