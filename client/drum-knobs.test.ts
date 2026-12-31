import { describe, expect, it } from 'vitest';
import { DRUM_CONTROLS, DRUM_SETTINGS } from '../shared/drum-shapes.js';
import { DRUM_KNOBS } from './drum-knobs.js';

describe('knobs of a drum', () => {
  it.each(DRUM_CONTROLS)('%s stands in the middle and reaches both ends', (control) => {
    const { min, max, initial } = DRUM_SETTINGS[control];
    const { place, amount } = DRUM_KNOBS[control];
    expect(place(initial)).toBe(0.5);
    // Exactly what leaves the sound as it is, so that a double tap restores the kit
    expect(amount(0.5)).toBe(initial);
    expect([place(min), place(max)]).toEqual([0, 1]);
    expect([amount(0), amount(1)]).toEqual([min, max]);
  });

  it.each(DRUM_CONTROLS)('%s stores another amount for every step', (control) => {
    const { place, amount, step } = DRUM_KNOBS[control];
    const steps = Math.round(1 / step);
    const amounts = Array.from({ length: steps + 1 }, (_, index) => amount(index / steps));
    expect(new Set(amounts).size).toBe(steps + 1);
    // The knob stands where it was left.
    amounts.forEach((value, index) => expect(place(value) * steps).toBeCloseTo(index, 0));
  });

  it('reads as semitones, percent and decibels', () => {
    expect(DRUM_KNOBS.tune.format(-2.5)).toBe('−2.5 st');
    expect(DRUM_KNOBS.tune.format(0)).toBe('0.0 st');
    expect(DRUM_KNOBS.length.format(1.5)).toBe('150 %');
    expect(DRUM_KNOBS.body.format(3)).toBe('+3.0 dB');
  });
});
