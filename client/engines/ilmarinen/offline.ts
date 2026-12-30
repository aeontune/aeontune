import { Ilmarinen } from './dsp.js';
import type { IlmarinenNote, IlmarinenValues } from './dsp.js';

export interface OfflineOptions {
  rate?: number;
  bpm?: number;
  /** Frames in a render call, as the audio thread would ask for them */
  block?: number;
  /** Called before the block that starts at the given second, to turn controls or cut notes */
  before?: (synth: Ilmarinen, seconds: number) => void;
}

/** Render Ilmarinen without an audio context, for tests and measurements. */
export function renderOffline(
  values: IlmarinenValues,
  notes: readonly IlmarinenNote[],
  seconds: number,
  { rate = 48_000, bpm = 120, block = 128, before }: OfflineOptions = {},
) {
  const synth = new Ilmarinen(rate, bpm, values);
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
