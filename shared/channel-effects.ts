export const MAX_CHANNEL_EFFECTS = 6;

export const EFFECT_TYPES = ['delay', 'overdrive'] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

export const EFFECT_SETTINGS = {
  mix: { label: 'Wet mix', unit: '%', min: 0, max: 100, step: 1, initial: 30 },
  timeMs: { label: 'Time', unit: ' ms', min: 20, max: 1000, step: 5, initial: 250 },
  feedback: { label: 'Feedback', unit: '%', min: 0, max: 70, step: 1, initial: 30 },
  driveDb: { label: 'Drive', unit: ' dB', min: 0, max: 24, step: 1, initial: 9 },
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
  );
