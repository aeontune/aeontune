import { voices } from './drum-sounds.js';
import type { Kit } from './drum-sounds.js';
import { renderDrum } from './drum-synth/index.js';
import { isPlain } from './drum-synth/shape.js';
import { DRUM_CONTROLS } from '../shared/drum-shapes.js';
import type { DrumShape } from '../shared/drum-shapes.js';

// The names and levels of the sounds are apart, because tools read them outside Vite.
export * from './drum-sounds.js';
export interface DrumSample {
  buffer: AudioBuffer;
  level: number;
}
export type Samples = ReadonlyMap<number, DrumSample>;

/** Milliseconds of rendering after which the page gets to answer before the next sound */
const BREATH = 4;

/** Lets the page answer before the work goes on. A timer would wait for milliseconds each time. */
const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });

export async function decodeKit(kit: Kit, context: BaseAudioContext): Promise<Samples> {
  const samples = new Map<number, DrumSample>();
  // A kit is rendered by the page itself, some tens of milliseconds the first time. Between
  // its sounds the page answers, so that it never stands still for longer than one sound.
  let since = performance.now();
  for (const { id, pitches, levels } of voices) {
    const level = levels[kit];
    if (level === undefined) continue;
    const rendered = renderDrum(kit, id, context.sampleRate);
    const buffer = context.createBuffer(1, rendered.length, context.sampleRate);
    buffer.getChannelData(0).set(rendered);
    for (const pitch of pitches) samples.set(pitch, { buffer, level });
    if (performance.now() - since >= BREATH) {
      await breathe();
      since = performance.now();
    }
  }
  return samples;
}

/** Shapes of one sound that are kept. A knob that turns while the song plays asks for many. */
const KEPT_SHAPES = 16;
const shaped = new WeakMap<AudioBuffer, Map<string, AudioBuffer>>();

/**
 * A sound of a kit with the shape that a track gives it. The kit is shared by its tracks and stays
 * as it is: a sound without a shape is the very buffer of the kit.
 */
export function shapeSample(
  context: BaseAudioContext,
  kit: Kit,
  pitch: number,
  sample: DrumSample,
  shape: DrumShape | undefined,
): DrumSample {
  const voice = shape && !isPlain(shape) && voices.find(({ pitches }) => pitches.includes(pitch));
  if (!voice) return sample;
  let kept = shaped.get(sample.buffer);
  if (!kept) shaped.set(sample.buffer, (kept = new Map()));
  const { sampleRate } = sample.buffer;
  const key = DRUM_CONTROLS.map((name) => shape[name] ?? '').join('/');
  let buffer = kept.get(key);
  if (!buffer) {
    const rendered = renderDrum(kit, voice.id, sampleRate, shape);
    buffer = context.createBuffer(1, rendered.length, sampleRate);
    buffer.getChannelData(0).set(rendered);
    if (kept.size >= KEPT_SHAPES) kept.delete(kept.keys().next().value!);
    kept.set(key, buffer);
  }
  return { buffer, level: sample.level };
}
