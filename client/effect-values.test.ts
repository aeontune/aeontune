import { describe, expect, it } from 'vitest';
import { EFFECT_SETTINGS } from '../shared/channel-effects.js';
import { effectKnob } from './effect-values.js';
import { turnKnob } from './knob.js';

describe('effect knob values', () => {
  it('reaches the ends and keeps every stored value until it turns', () => {
    for (const setting of Object.keys(EFFECT_SETTINGS) as (keyof typeof EFFECT_SETTINGS)[]) {
      const { min, max, step } = EFFECT_SETTINGS[setting];
      const knob = effectKnob(setting);
      for (let value = min; value <= max; value++) expect(knob.read(knob.turn(value))).toBe(value);
      const turned = (pixels: number) =>
        knob.read(turnKnob({ start: 0.5, min: 0, step: knob.step }, pixels));
      expect([turned(-1000), turned(1000)]).toEqual([min, max]);
      for (let pixels = -80; pixels <= 80; pixels++) expect((turned(pixels) - min) % step).toBe(0);
    }
  });
  it('shows values with their units', () => {
    const { format, initial } = effectKnob('timeMs');
    expect(format(initial)).toBe('250 ms');
    expect(effectKnob('driveDb').format(1)).toBe('24 dB');
    expect(effectKnob('mix').format(0.5)).toBe('50%');
  });
});
