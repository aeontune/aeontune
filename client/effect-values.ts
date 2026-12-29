import { EFFECT_SETTINGS } from '../shared/channel-effects.js';

/** Places of a setting on a knob from 0 to 1. The project stores whole numbers. */
export function effectKnob(setting: keyof typeof EFFECT_SETTINGS) {
  const { label, unit, min, max, step, initial } = EFFECT_SETTINGS[setting];
  const turn = (value: number) => (value - min) / (max - min);
  const read = (turned: number) => Math.round(min + turned * (max - min));
  return {
    label,
    step: step / (max - min),
    initial: turn(initial),
    turn,
    read,
    format: (turned: number) => `${read(turned)}${unit}`,
  };
}
