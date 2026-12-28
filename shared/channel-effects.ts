export const MAX_CHANNEL_EFFECTS = 6;

export const EFFECT_TYPES = ['delay', 'overdrive'] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

export const EFFECT_SETTINGS = {
  mix: { label: 'Wet mix (%)', min: 0, max: 100, initial: 30 },
  timeMs: { label: 'Delay time (ms)', min: 20, max: 1000, initial: 250 },
  feedback: { label: 'Feedback (%)', min: 0, max: 70, initial: 30 },
  driveDb: { label: 'Drive (dB)', min: 0, max: 24, initial: 9 },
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
