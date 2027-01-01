/** Runs Kullervo on the audio thread. Loaded as its own module. */
import { Kullervo } from './dsp.js';

import { createKullervoWasm, loadKullervoWasm } from './wasm.js';
import { startInstrument } from '../instrument-worklet.js';

startInstrument({
  id: 'kullervo',
  label: 'Kullervo',

  load: loadKullervoWasm,
  wasm: createKullervoWasm,
  typescript: (rate, bpm) => new Kullervo(rate, bpm),
});
