import { Sampo } from './dsp.js';
import type { SampoNote, SampoSound, SampoValues } from './dsp.js';
import type { SamplerSlice } from '../../../shared/sampler.js';

/** Render Sampo without an audio context, for tests and measurements. */
export function renderOffline(
  sound: SampoSound,
  slices: readonly SamplerSlice[],
  values: SampoValues,
  notes: readonly SampoNote[],
  seconds: number,
  { rate = 48_000, block = 128 }: { rate?: number; block?: number } = {},
) {
  const sampler = new Sampo(rate, values);
  sampler.load(sound, slices);
  sampler.add(notes);
  const frames = Math.round(seconds * rate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += block)
    sampler.render(left.subarray(i, i + block), right.subarray(i, i + block), i / rate);
  return { left, right, sampler };
}
