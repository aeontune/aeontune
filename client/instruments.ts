import { isHat } from './drum-kit.js';
import type { Samples } from './drum-kit.js';

export const presets = {
  sub: { label: 'Sub bass', wave: 'triangle', cutoff: 550, attack: 0.006, level: 0.29 },
  pad: { label: 'Warm pad', wave: 'sawtooth', cutoff: 1400, attack: 0.08, level: 0.1 },
  pluck: { label: 'Glass pluck', wave: 'triangle', cutoff: 5500, attack: 0.003, level: 0.2 },
} as const;
export type Preset = keyof typeof presets;

export function defaultPreset(role: string, presetId: string | null): Preset {
  if (presetId && Object.hasOwn(presets, presetId)) return presetId as Preset;
  if (role === 'bass') return 'sub';
  return role === 'chords' ? 'pad' : 'pluck';
}

export function makeNoise(context: BaseAudioContext) {
  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const channel = noise.getChannelData(0);
  for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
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

export function synthVoice(
  context: BaseAudioContext,
  preset: Preset,
  pitch: number,
  when: number,
  duration: number,
) {
  const sound = presets[preset];
  const source = context.createOscillator();
  source.type = sound.wave;
  source.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(sound.cutoff, when);
  filter.frequency.exponentialRampToValueAtTime(sound.cutoff / 3, when + Math.min(duration, 0.25));
  source.connect(filter);
  return { source, output: filter, duration, level: sound.level };
}
