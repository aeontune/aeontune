/** Runs Ahjo Kantele on the audio thread. Loaded as its own module. */
import { prepareChip } from './chip.js';
import { C64 } from './dsp.js';

import { createC64Wasm } from './wasm.js';
import { startInstrument } from '../instrument-worklet.js';

declare const sampleRate: number;

startInstrument({
  id: 'c64',
  label: 'Ahjo Kantele',

  // The resampler of the chip belongs to a rate and takes milliseconds to compute.
  prepare: () => prepareChip(sampleRate),
  load: () => createC64Wasm(sampleRate).free(),
  wasm: createC64Wasm,
  typescript: (rate, bpm) => new C64(rate, bpm),
});
