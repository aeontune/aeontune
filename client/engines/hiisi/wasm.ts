/** Hiisi with the signal model in Rust, from `native/crates/hiisi` */
import type { HiisiNote } from '../../hiisi.js';
import { loadWasm, WasmPlayer } from '../wasm-synth.js';
import type { Synth } from '../wasm-synth.js';
import { WASM } from './hiisi-wasm.js';
import { HIISI_PARAMS } from './params.js';

export const PLACES = Object.fromEntries(HIISI_PARAMS.map(({ id }, index) => [id, index]));

/** What `native/wasm/hiisi` exports beside the functions of every instrument */
interface HiisiExports {
  hiisi_add(
    player: number,
    start: number,
    end: number,
    pitch: number,
    accent: number,
    slide: number,
    level: number,
  ): void;
}
type Loaded = ReturnType<typeof loadWasm> & HiisiExports;
let loaded: Loaded | undefined;

/** Ready the engine. Throws where the browser does not run WebAssembly. */
export function loadHiisiWasm() {
  loaded ??= loadWasm(WASM) as Loaded;
  return loaded;
}

class HiisiWasm extends WasmPlayer implements Synth<HiisiNote> {
  add(notes: readonly HiisiNote[]) {
    if (!this.player) return;
    for (const { start, end, pitch, accent, slide, level } of notes) {
      if (![start, end, pitch, level].every(Number.isFinite)) continue;
      loadHiisiWasm().hiisi_add(
        this.player,
        start,
        end,
        pitch,
        Number(accent),
        Number(slide),
        level,
      );
    }
  }
}

export const createHiisiWasm = (rate: number, bpm?: number) =>
  new HiisiWasm(loadHiisiWasm(), PLACES, rate, bpm);
