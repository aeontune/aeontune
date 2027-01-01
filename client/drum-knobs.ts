import { DRUM_SETTINGS } from '../shared/drum-shapes.js';
import type { DrumControl } from '../shared/drum-shapes.js';

/** How a knob turns a control of a drum */
export interface DrumKnob {
  label: string;
  /** The least turn, as a share of the whole range */
  step: number;
  /** Where the knob stands for an amount, from 0 to 1 */
  place: (amount: number) => number;
  /** The amount at a place, rounded as the project stores it */
  amount: (place: number) => number;
  format: (amount: number) => string;
}

const signed = (value: number, unit: string) =>
  `${value < 0 ? '−' : value > 0 ? '+' : ''}${Math.abs(value).toFixed(1)} ${unit}`;
const percent = (value: number) => `${Math.round(value * 100)} %`;

const rounded = (value: number, parts: number) => Math.round(value * parts) / parts;

/** An amount that adds: every step of the knob is as large as the next */
function even(control: DrumControl, label: string, unit: string, parts: number): DrumKnob {
  const { min, max } = DRUM_SETTINGS[control];
  return {
    label,
    step: 1 / ((max - min) * parts),
    place: (amount) => (amount - min) / (max - min),
    amount: (place) => rounded(min + place * (max - min), parts),
    format: (amount) => signed(amount, unit),
  };
}

/** A factor: halving and doubling take the same turn, so 1 stands in the middle */
function factor(control: DrumControl, label: string): DrumKnob {
  const { min, max } = DRUM_SETTINGS[control];
  return {
    label,
    step: 0.01,
    place: (amount) => Math.log(amount / min) / Math.log(max / min),
    // Fine enough that no two steps of the knob store the same factor
    amount: (place) => rounded(min * (max / min) ** place, 1000),
    format: percent,
  };
}

export const DRUM_KNOBS: Readonly<Record<DrumControl, DrumKnob>> = {
  tune: even('tune', 'Tune', 'st', 10),
  length: factor('length', 'Length'),
  body: even('body', 'Body', 'dB', 2),
  fall: factor('fall', 'Fall'),
  tone: even('tone', 'Tone', 'dB', 2),
};
