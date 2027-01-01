/** Runs Ilmarinen on the audio thread. Loaded as its own module. */
import { Ilmarinen } from './dsp.js';
import { ILMARINEN_AUTOMATED } from './params.js';
import { createIlmarinenWasm, loadIlmarinenWasm } from './wasm.js';
import { startInstrument } from '../instrument-worklet.js';

startInstrument({
  id: 'ilmarinen',
  label: 'Ilmarinen',
  automated: ILMARINEN_AUTOMATED,
  load: loadIlmarinenWasm,
  wasm: createIlmarinenWasm,
  typescript: (rate, bpm) => new Ilmarinen(rate, bpm),
});
