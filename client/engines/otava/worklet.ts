/** Runs Otava on the audio thread. Loaded as its own module. */
import { Otava } from './dsp.js';

import { createOtavaWasm, loadOtavaWasm } from './wasm.js';
import { startInstrument } from '../instrument-worklet.js';

startInstrument({
  id: 'otava',
  label: 'Otava',

  load: loadOtavaWasm,
  wasm: createOtavaWasm,
  typescript: (rate, bpm) => new Otava(rate, bpm),
});
