import { Louhi } from './dsp.js';
import type { LouhiNote, LouhiValues } from './dsp.js';
import type { Synth } from '../wasm-synth.js';

/** Makes the synth that is rendered. `wasm.test.ts` takes the one in Rust. */
let create = (rate: number): Synth => new Louhi(rate);
export const createLouhi = (rate: number) => create(rate);
export function useEngine(engine: typeof create) {
  create = engine;
}

export interface OfflineOptions {
  rate?: number;
  /** Frames in a render call, as the audio thread would ask for them */
  block?: number;
  /** Called before the block that starts at the given second, to turn controls or cut notes */
  before?: (synth: Synth, seconds: number) => void;
}

/** Render Louhi without an audio context, for tests and measurements. */
export function renderOffline(
  values: LouhiValues,
  notes: readonly LouhiNote[],
  seconds: number,
  { rate = 48_000, block = 128, before }: OfflineOptions = {},
) {
  const synth = createLouhi(rate);
  synth.set(values);
  synth.add(notes);
  const frames = Math.round(seconds * rate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += block) {
    before?.(synth, i / rate);
    const end = i + block;
    synth.render(left.subarray(i, end), right.subarray(i, end), i / rate);
  }
  return { left, right, synth };
}
