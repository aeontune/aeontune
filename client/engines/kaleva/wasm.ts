/** Kaleva in Rust, from `native/crates/kaleva` */
import { WasmKit } from '../wasm-kit.js';
import { WASM } from './kaleva-wasm.js';
import { KALEVA_SOUNDS } from './sounds.js';

let loaded: WasmKit | undefined;

/** Ready the kit. Throws where the browser does not run WebAssembly. */
export function loadKalevaWasm() {
  loaded ??= new WasmKit(
    WASM,
    KALEVA_SOUNDS.map(({ id }) => id),
  );
  return loaded;
}
