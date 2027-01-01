/** Kullervo with the signal model in Rust, from `native/crates/kullervo` */
import { loadWasm, WasmSynth } from '../wasm-synth.js';
import { KULLERVO_PARAMS } from './params.js';
import { WASM } from './kullervo-wasm.js';

const PLACES = Object.fromEntries(KULLERVO_PARAMS.map(({ id }, index) => [id, index]));
let loaded: ReturnType<typeof loadWasm> | undefined;

/** Ready the engine. Throws where the browser does not run WebAssembly. */
export function loadKullervoWasm() {
  loaded ??= loadWasm(WASM);
  return loaded;
}

export const createKullervoWasm = (rate: number, bpm?: number) =>
  new WasmSynth(loadKullervoWasm(), PLACES, rate, bpm);
