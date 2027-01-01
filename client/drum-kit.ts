import { KIT_NAMES, voices } from './drum-sounds.js';
import type { Kit } from './drum-sounds.js';
import { isSynthKit, renderDrum } from './drum-synth/index.js';
import { reshape } from './drum-synth/recorded.js';
import { isPlain } from './drum-synth/shape.js';
import { signalModel } from './engines/signal-model.js';
import type { WasmKit } from './engines/wasm-kit.js';
import { DRUM_CONTROLS } from '../shared/drum-shapes.js';
import type { DrumShape, DrumShapes } from '../shared/drum-shapes.js';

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

/** The kits whose controls are in Rust too. Each comes as its own file, with the kit. */
const RUST_KITS: Partial<Record<Kit, () => Promise<WasmKit>>> = {
  'tr-909': async () => (await import('./engines/kaleva/wasm.js')).loadKalevaWasm(),
};
const loaded = new Map<Kit, WasmKit>();

async function loadRust(kit: Kit) {
  const load = RUST_KITS[kit];
  if (!load || loaded.has(kit)) return;
  try {
    loaded.set(kit, await load());
  } catch (error) {
    console.warn(`${KIT_NAMES[kit]} plays without WebAssembly`, error);
  }
}

/**
 * Whether the sound of a drum track is computed in one of two versions. A recording without a shape
 * is the same file in both.
 */
export const hasTwoVersions = (kit: Kit | undefined, shapes: DrumShapes | undefined) =>
  !!kit && !!RUST_KITS[kit] && Object.values(shapes ?? {}).some((shape) => !isPlain(shape));

export async function decodeKit(kit: Kit, context: BaseAudioContext): Promise<Samples> {
  const samples = new Map<number, DrumSample>();
  if (isSynthKit(kit)) {
    for (const { id, pitches, levels } of voices) {
      const level = levels[kit];
      if (level === undefined) continue;
      const rendered = renderDrum(kit, id, context.sampleRate);
      const buffer = context.createBuffer(1, rendered.length, context.sampleRate);
      buffer.getChannelData(0).set(rendered);
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }
    return samples;
  }
  await Promise.all([
    loadRust(kit),
    ...voices.map(async ({ id, pitches, levels }) => {
      const level = levels[kit];
      if (level === undefined) return;
      const url = await files['./samples/' + kit.slice(3) + '/' + id + '.wav']();
      const response = await fetch(url);
      if (!response.ok) throw new Error('Sample unavailable');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }),
  ]);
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
  const rust = signalModel() === 'wasm' ? loaded.get(kit) : undefined;
  const key = [rust ? 'wasm' : 'ts', ...DRUM_CONTROLS.map((name) => shape[name] ?? '')].join('/');
  let buffer = kept.buffers.get(key);
  if (!buffer) {
    let rendered: Float32Array;
    if (isSynthKit(kit)) rendered = renderDrum(kit, voice.id, sampleRate, shape);
    else {
      // A browser may hand out new arrays for a buffer that has played, so one is kept.
      const source = (kept.source ??= sample.buffer.getChannelData(0).slice());
      rendered = rust
        ? rust.reshape(voice.id, source, sampleRate, shape)
        : reshape(kit, voice.id, source, sampleRate, shape);
    }
    buffer = context.createBuffer(1, rendered.length, sampleRate);
    buffer.getChannelData(0).set(rendered);
    if (kept.buffers.size >= KEPT_SHAPES) kept.buffers.delete(kept.buffers.keys().next().value!);
    kept.buffers.set(key, buffer);
  }
  return { buffer, level: sample.level };
}
