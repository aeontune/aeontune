import { Turso } from './dsp.js';
import type { TursoLanes, TursoNote, TursoValues } from './dsp.js';

export interface OfflineOptions {
  rate?: number;
  bpm?: number;
  /** Frames in a render call, as the audio thread would ask for them */
  block?: number;
  /** The lanes of the block that starts at the given second */
  lanes?: (seconds: number) => TursoLanes;
  /** Called before the block that starts at the given second, to turn controls or cut notes */
  before?: (synth: Turso, seconds: number) => void;
}

/** Render Turso without an audio context, for tests and measurements. */
export function renderOffline(
  values: TursoValues,
  notes: readonly TursoNote[],
  seconds: number,
  { rate = 48_000, bpm = 120, block = 128, lanes, before }: OfflineOptions = {},
) {
  const synth = new Turso(rate, bpm, values);
  synth.add(notes);
  const frames = Math.round(seconds * rate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += block) {
    before?.(synth, i / rate);
    const end = i + block;
    synth.render(left.subarray(i, end), right.subarray(i, end), i / rate, lanes?.(i / rate));
  }
  return { left, right, synth };
}
