/** Ilmarinen with the signal model in Rust, from `native/crates/ilmarinen` */
import { loadWasm, WasmSynth } from '../wasm-synth.js';
import { ILMARINEN_PARAMS } from './params.js';
import { WASM } from './ilmarinen-wasm.js';

const PLACES = Object.fromEntries(ILMARINEN_PARAMS.map(({ id }, index) => [id, index]));
let loaded: ReturnType<typeof loadWasm> | undefined;

/** Ready the engine. Throws where the browser does not run WebAssembly. */
export function loadIlmarinenWasm() {
  loaded ??= loadWasm(WASM);
  return loaded;
}

export const createIlmarinenWasm = (rate: number, bpm?: number) =>
  new WasmSynth(loadIlmarinenWasm(), PLACES, rate, bpm);
