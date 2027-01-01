/** Runs Louhi on the audio thread. Loaded as its own module. */
import { Louhi } from './dsp.js';
import { LOUHI_AUTOMATED } from './params.js';
import { createLouhiWasm, loadLouhiWasm } from './wasm.js';
import { startInstrument } from '../instrument-worklet.js';

startInstrument({
  id: 'louhi',
  label: 'Louhi',
  automated: LOUHI_AUTOMATED,
  load: loadLouhiWasm,
  wasm: createLouhiWasm,
  typescript: (rate) => new Louhi(rate),
});
