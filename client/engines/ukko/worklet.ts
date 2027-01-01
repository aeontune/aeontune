/** Runs the voices of Ukko on the audio thread. Loaded as its own module. */
import { Ukko } from './dsp.js';
import { UKKO_AUTOMATED } from './params.js';
import { wavetables } from './tables.js';
import { createUkkoWasm, loadUkkoWasm } from './wasm.js';
import { startInstrument } from '../instrument-worklet.js';

startInstrument({
  id: 'ukko',
  label: 'Ukko',
  automated: UKKO_AUTOMATED,
  prepare: wavetables,
  load: loadUkkoWasm,
  wasm: createUkkoWasm,
  typescript: (rate, bpm) => new Ukko(rate, bpm),
});
