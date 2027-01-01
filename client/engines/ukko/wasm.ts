/** Ukko with the signal model in Rust, from `native/crates/ukko` */
import { loadWasm, WasmSynth } from '../wasm-synth.js';
import { P } from './params.js';
import { WASM } from './ukko-wasm.js';

let loaded: ReturnType<typeof loadWasm> | undefined;

/** Ready the engine and its tables. Throws where the browser does not run WebAssembly. */
export function loadUkkoWasm() {
  loaded ??= loadWasm(WASM);
  return loaded;
}

export const createUkkoWasm = (rate: number, bpm?: number) =>
  new WasmSynth(loadUkkoWasm(), P, rate, bpm);
