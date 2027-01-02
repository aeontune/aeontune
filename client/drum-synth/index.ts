// The synthesised drum machines. Each renders its sounds from code, once per
// sample rate, so no kit here ships a recording.
import { chipKit } from './chip.js';
import { mielikki } from './mielikki.js';
import type { Render } from './dsp.js';
import { gm } from './gm.js';
import { hex } from './hex.js';
import { ahjoVasaraKit } from './ahjo-vasara.js';
import { colored, isPlain, strikeOf } from './shape.js';
import { kohinaKit } from './kohina.js';
import { sampsa } from './sampsa.js';
import { kaleva } from './kaleva.js';
import { tuoni } from './tuoni.js';
import type { DrumShape } from '../../shared/drum-shapes.js';

/** The sounds of each synthesised kit by the ID of the kit and the voice id of the drum table */
export const SYNTH_KITS: Readonly<Record<string, Readonly<Record<string, Render>>>> = {
  'tr-808': tuoni,
  'tr-909': kaleva,
  'cr-78': mielikki,
  'tr-606': sampsa,
  chip: chipKit,
  sid: ahjoVasaraKit,
  hex,
  kohina: kohinaKit,
  gm,
};

export const isSynthKit = (kit: string) => Object.hasOwn(SYNTH_KITS, kit);

const cache = new Map<string, Float32Array>();

/**
 * One sound of a synthesised kit as mono samples that start and end in
 * silence. The same kit, sound and sample rate always give the same samples,
 * so the result is kept. Do not write to it.
 */
export function renderDrum(
  kit: string,
  voiceId: string,
  sampleRate: number,
  shape?: DrumShape,
): Float32Array {
  const render = isSynthKit(kit) ? SYNTH_KITS[kit][voiceId] : undefined;
  if (!render) throw new RangeError(`No synthesised sound ${voiceId} in ${kit}`);
  // Only the sounds as they are get kept, because a knob that turns asks for a new one all the time.
  if (shape && !isPlain(shape))
    return colored(render(sampleRate, strikeOf(shape)), sampleRate, shape);
  const key = `${kit}/${voiceId}/${sampleRate}`;
  let samples = cache.get(key);
  if (!samples) cache.set(key, (samples = render(sampleRate)));
  return samples;
}

/** Forgets the rendered sounds, for measurements */
export const clearRenders = () => cache.clear();
