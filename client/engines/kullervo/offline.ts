import { Kullervo } from './dsp.js';
import type { KullervoNote, KullervoValues } from './dsp.js';
import type { CountedSynth as Synth } from '../wasm-synth.js';

/** Makes the synth that is rendered. `wasm.test.ts` takes the one in Rust. */
let create = (rate: number, bpm?: number): Synth => new Kullervo(rate, bpm);
export function useEngine(engine: typeof create) {
  create = engine;
}

export interface OfflineOptions {
  rate?: number;
  bpm?: number;
  /** Frames in a render call, as the audio thread would ask for them */
  block?: number;
  /** Called before the block that starts at the given second, to turn controls or cut notes */
  before?: (synth: Synth, seconds: number) => void;
}

/** Render Kullervo without an audio context, for tests and measurements. */
export function renderOffline(
  values: KullervoValues,
  notes: readonly KullervoNote[],
  seconds: number,
  { rate = 48_000, bpm = 120, block = 128, before }: OfflineOptions = {},
) {
  const synth = create(rate, bpm);
  synth.set(values);
  synth.add(notes);
  const frames = Math.round(seconds * rate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += block) {
    before?.(synth, i / rate);
    synth.render(left.subarray(i, i + block), right.subarray(i, i + block), i / rate);
  }
  return { left, right, synth };
}
