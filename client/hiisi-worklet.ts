/** Runs the Hiisi voice on the audio thread. Loaded as its own module. */
import { HIISI_PARAMS } from './engines/hiisi/params.js';
import { createHiisiWasm, loadHiisiWasm } from './engines/hiisi/wasm.js';
import { startInstrument } from './engines/instrument-worklet.js';
import { Hiisi } from './hiisi.js';
import type { HiisiNote } from './hiisi.js';

startInstrument<HiisiNote>({
  id: 'hiisi',
  label: 'Hiisi',
  // All of them are parameters on the audio clock, which the transport moves.
  automated: HIISI_PARAMS.map(({ id }) => id),
  load: loadHiisiWasm,
  wasm: createHiisiWasm,
  typescript: (rate) => new Hiisi(rate),
});
