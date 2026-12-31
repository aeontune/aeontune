import { VOCAL_LIMITS, VOCAL_PRESETS } from './vocal.js';
import type { VocalSettings } from './vocal.js';

export const MAX_CHANNEL_EFFECTS = 6;

export const EFFECT_TYPES = ['delay', 'overdrive', 'reverb', 'compressor', 'vocal'] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

/** A vocal processor starts as the first preset. */
const vocal = VOCAL_PRESETS[0].values;

/** Every setting is a whole number in its unit. */
export const EFFECT_SETTINGS = {
  mix: { label: 'Wet mix', unit: '%', min: 0, max: 100, step: 1, initial: 30 },
  timeMs: { label: 'Time', unit: ' ms', min: 20, max: 1000, step: 5, initial: 250 },
  feedback: { label: 'Feedback', unit: '%', min: 0, max: 70, step: 1, initial: 30 },
  driveDb: { label: 'Drive', unit: ' dB', min: 0, max: 24, step: 1, initial: 9 },
  // The longest decay fades below -80 dB within the 12 seconds that a WAV export goes on.
  decayMs: { label: 'Decay', unit: ' ms', min: 200, max: 8000, step: 100, initial: 1800 },
  damping: { label: 'Damping', unit: '%', min: 0, max: 100, step: 1, initial: 50 },
  preDelayMs: { label: 'Pre-delay', unit: ' ms', min: 0, max: 200, step: 1, initial: 10 },
  thresholdDb: { label: 'Threshold', unit: ' dB', min: -60, max: 0, step: 1, initial: -24 },
  ratio: { label: 'Ratio', unit: ':1', min: 1, max: 20, step: 1, initial: 4 },
  attackMs: { label: 'Attack', unit: ' ms', min: 1, max: 200, step: 1, initial: 10 },
  releaseMs: { label: 'Release', unit: ' ms', min: 10, max: 1000, step: 5, initial: 150 },
  makeupDb: { label: 'Make-up', unit: ' dB', min: 0, max: 24, step: 1, initial: 0 },
  tune: { ...VOCAL_LIMITS.tune, initial: vocal.tune },
  speedMs: { ...VOCAL_LIMITS.speedMs, initial: vocal.speedMs },
  deEss: { ...VOCAL_LIMITS.deEss, initial: vocal.deEss },
  compress: { ...VOCAL_LIMITS.compress, initial: vocal.compress },
  double: { ...VOCAL_LIMITS.double, initial: vocal.double },
};

interface EffectSettings {
  readonly id: string;
  readonly bypass: boolean;
  readonly mix: number;
}

export type ChannelEffect = EffectSettings &
  (
    | { readonly type: 'delay'; readonly timeMs: number; readonly feedback: number }
    | { readonly type: 'overdrive'; readonly driveDb: number }
    | {
        readonly type: 'reverb';
        /** Until the tail has fallen by 60 dB */
        readonly decayMs: number;
        readonly damping: number;
        readonly preDelayMs: number;
      }
    | {
        readonly type: 'compressor';
        readonly thresholdDb: number;
        readonly ratio: number;
        readonly attackMs: number;
        readonly releaseMs: number;
        readonly makeupDb: number;
        /** The other track, or the group, that the compressor listens to. Without it, its own channel. */
        readonly sidechainTrackId?: string;
      }
    | ({ readonly type: 'vocal' } & VocalSettings)
  );

/** An effect as it is when it is added to a channel */
export function newEffect(type: EffectType, id: string): ChannelEffect {
  const initial = (key: keyof typeof EFFECT_SETTINGS) => EFFECT_SETTINGS[key].initial;
  const base = { id, bypass: false, mix: initial('mix') };
  switch (type) {
    case 'delay':
      return { ...base, type, timeMs: initial('timeMs'), feedback: initial('feedback') };
    case 'overdrive':
      return { ...base, type, driveDb: initial('driveDb') };
    case 'reverb':
      return {
        ...base,
        type,
        decayMs: initial('decayMs'),
        damping: initial('damping'),
        preDelayMs: initial('preDelayMs'),
      };
    case 'compressor':
      return {
        ...base,
        type,
        // A compressor takes the place of the incoming sound. Less than that is parallel.
        mix: 100,
        thresholdDb: initial('thresholdDb'),
        ratio: initial('ratio'),
        attackMs: initial('attackMs'),
        releaseMs: initial('releaseMs'),
        makeupDb: initial('makeupDb'),
      };
    case 'vocal':
      // The song may be in any key, so no note is wrong until the user picks a scale.
      return { ...base, type, mix: 100, root: 0, scale: 'chromatic', ...vocal };
  }
}

type WithEffects = { readonly id: string; readonly effects?: readonly ChannelEffect[] };

/** The tracks and groups that the compressors of a channel listen to */
export const sidechainSources = (effects: readonly ChannelEffect[] = []) =>
  effects.flatMap((effect) =>
    effect.type === 'compressor' && effect.sidechainTrackId ? [effect.sidechainTrackId] : [],
  );

/** Whether every sidechain comes from another track or group of the project */
export function sidechainsResolve(channels: readonly WithEffects[]) {
  const ids = new Set(channels.map(({ id }) => id));
  return channels.every(({ id, effects }) =>
    sidechainSources(effects).every((source) => source !== id && ids.has(source)),
  );
}

/**
 * The effects of a channel after a track or a group is deleted that a compressor listens to. The compressor
 * keeps its settings and is bypassed: listening to its own channel it would press down a sound
 * that nothing ducks any more.
 */
export function withoutSidechain(effects: readonly ChannelEffect[], trackId: string) {
  return effects.map((effect): ChannelEffect =>
    effect.type === 'compressor' && effect.sidechainTrackId === trackId
      ? { ...effect, sidechainTrackId: undefined, bypass: true }
      : effect,
  );
}
