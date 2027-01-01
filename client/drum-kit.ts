import { voices } from './drum-sounds.js';
import type { Kit } from './drum-sounds.js';
import { isSynthKit, renderDrum } from './drum-synth/index.js';
import { reshape } from './drum-synth/recorded.js';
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

// Keep the samples out of the landing bundle and load each as a lazy Vite
// module so the production and isolated preview builds use identical assets.
const files = import.meta.glob<string>('./samples/*/*.wav', {
  query: '?inline',
  import: 'default',
});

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
  if (isSynthKit(kit)) {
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
  await Promise.all(
    voices.map(async ({ id, pitches, levels }) => {
      const level = levels[kit];
      if (level === undefined) return;
      const url = await files['./samples/' + kit.slice(3) + '/' + id + '.wav']();
      const response = await fetch(url);
      if (!response.ok) throw new Error('Sample unavailable');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }),
  );
  return samples;
}

/** Shapes of one sound that are kept. A knob that turns while the song plays asks for many. */
const KEPT_SHAPES = 16;
const shaped = new WeakMap<
  AudioBuffer,
  { source?: Float32Array; buffers: Map<string, AudioBuffer> }
>();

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
  if (!kept) shaped.set(sample.buffer, (kept = { buffers: new Map() }));
  const { sampleRate } = sample.buffer;
  const key = DRUM_CONTROLS.map((name) => shape[name] ?? '').join('/');
  let buffer = kept.buffers.get(key);
  if (!buffer) {
    const rendered = isSynthKit(kit)
      ? renderDrum(kit, voice.id, sampleRate, shape)
      : reshape(
          kit,
          voice.id,
          // A browser may hand out new arrays for a buffer that has played, so one is kept.
          (kept.source ??= sample.buffer.getChannelData(0).slice()),
          sampleRate,
          shape,
        );
    buffer = context.createBuffer(1, rendered.length, sampleRate);
    buffer.getChannelData(0).set(rendered);
    if (kept.buffers.size >= KEPT_SHAPES) kept.buffers.delete(kept.buffers.keys().next().value!);
    kept.buffers.set(key, buffer);
  }
  return { buffer, level: sample.level };
}
