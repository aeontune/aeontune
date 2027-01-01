/** Ahjo Kantele with the signal model in Rust, from `native/crates/c64` */
import { loadWasm, WasmSynth } from '../wasm-synth.js';
import { C64_PARAMS } from './params.js';
import { WASM } from './c64-wasm.js';

const PLACES = Object.fromEntries(C64_PARAMS.map(({ id }, index) => [id, index]));
let loaded: ReturnType<typeof loadWasm> | undefined;

/** Ready the engine. Throws where the browser does not run WebAssembly. */
export function loadC64Wasm() {
  loaded ??= loadWasm(WASM);
  return loaded;
}

export const createC64Wasm = (rate: number, bpm?: number) =>
  new WasmSynth(loadC64Wasm(), PLACES, rate, bpm);
