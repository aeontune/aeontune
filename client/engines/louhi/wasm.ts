/** Louhi with the signal model in Rust, from `native/crates/louhi` */
import { loadWasm, WasmSynth } from '../wasm-synth.js';
import { WASM } from './louhi-wasm.js';
import { LOUHI_PARAMS } from './params.js';

const PLACES = Object.fromEntries(LOUHI_PARAMS.map(({ id }, index) => [id, index]));
let loaded: ReturnType<typeof loadWasm> | undefined;

/** Ready the engine and its table. Throws where the browser does not run WebAssembly. */
export function loadLouhiWasm() {
  loaded ??= loadWasm(WASM);
  return loaded;
}

export const createLouhiWasm = (rate: number) => new WasmSynth(loadLouhiWasm(), PLACES, rate);
