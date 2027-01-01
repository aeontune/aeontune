/** Otava with the signal model in Rust, from `native/crates/otava` */
import { loadWasm, WasmSynth } from '../wasm-synth.js';
import { OTAVA_PARAMS } from './params.js';
import { WASM } from './otava-wasm.js';

const PLACES = Object.fromEntries(OTAVA_PARAMS.map(({ id }, index) => [id, index]));
let loaded: ReturnType<typeof loadWasm> | undefined;

/** Ready the engine. Throws where the browser does not run WebAssembly. */
export function loadOtavaWasm() {
  loaded ??= loadWasm(WASM);
  return loaded;
}

export const createOtavaWasm = (rate: number, bpm?: number) =>
  new WasmSynth(loadOtavaWasm(), PLACES, rate, bpm);
