import type { PlayedNote } from '../shared/articulation.js';
import { seededRandom } from '../shared/seeded-random.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { isHat } from './drum-kit.js';
import type { Samples } from './drum-kit.js';
import type { EngineValues, InstrumentEngine } from './engines/engine.js';

/** The sounds that an oscillator plays: the Glass pluck, and the TB-303 where its voice cannot load */
export const presets = {
  acid: { label: 'TB-303', wave: 'sawtooth', cutoff: 1200, attack: 0.003, level: 0.24 },
  pluck: { label: 'Glass pluck', wave: 'triangle', cutoff: 5500, attack: 0.003, level: 0.2 },
} as const;
export type Preset = keyof typeof presets;

export interface Instrument {
  preset: Preset;
  acid?: Tb303Settings;
  /** The synth engine that plays the track in place of the preset, with its controls */
  engine?: { readonly engine: InstrumentEngine; readonly values: EngineValues };
}

/** The oscillator sound of a track. An engine track has one too, for where the engine cannot load. */
export function defaultPreset(presetId: string | null): Preset {
  return presetId && Object.hasOwn(presets, presetId) ? (presetId as Preset) : 'pluck';
}

const NOISE_SEED = 0x6e6f6973;

/** The same noise every time, so that a song sounds and renders the same */
export function makeNoise(context: BaseAudioContext) {
  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const channel = noise.getChannelData(0);
  const random = seededRandom(NOISE_SEED);
  for (let i = 0; i < channel.length; i++) channel[i] = random() * 2 - 1;
  return noise;
}

export function drumVoice(
  context: BaseAudioContext,
  samples: Samples,
  noise: AudioBuffer,
  pitch: number,
  when: number,
) {
  const sample = samples.get(pitch);
  if (sample) {
    const source = context.createBufferSource();
    source.buffer = sample.buffer;
    return { source, output: source, duration: sample.buffer.duration, level: sample.level };
  }
  if ([35, 36, 41, 43, 45, 47, 48, 50].includes(pitch)) {
    const source = context.createOscillator();
    const frequency = pitch <= 36 ? 49 : 100 + (pitch - 41) * 11;
    source.frequency.setValueAtTime(frequency * 3, when);
    source.frequency.exponentialRampToValueAtTime(frequency, when + 0.05);
    return { source, output: source, duration: 0.48, level: 0.55 };
  }
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = isHat(pitch) ? 6500 : 1100;
  source.connect(filter);
  const duration = pitch === 46 || pitch === 49 ? 0.65 : isHat(pitch) ? 0.11 : 0.24;
  return { source, output: filter, duration, level: isHat(pitch) ? 0.18 : 0.29 };
}

function frequency(pitch: number) {
  return 440 * 2 ** ((pitch - 69) / 12);
}

/** One oscillator per note. The TB-303 uses it only where its own voice cannot load. */
export function synthVoice(
  context: BaseAudioContext,
  instrument: Instrument,
  note: PlayedNote,
  when: number,
  duration: number,
) {
  const sound = presets[instrument.preset];
  const source = context.createOscillator();
  source.type = sound.wave;
  const target = frequency(note.pitch);
  if (note.slideFrom !== undefined) {
    source.frequency.setValueAtTime(frequency(note.slideFrom), when);
    source.frequency.exponentialRampToValueAtTime(target, when + Math.min(duration, 0.065));
  } else source.frequency.setValueAtTime(target, when);
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(sound.cutoff, when);
  filter.frequency.exponentialRampToValueAtTime(sound.cutoff / 3, when + Math.min(duration, 0.25));
  source.connect(filter);
  return { source, output: filter, duration, level: sound.level };
}
