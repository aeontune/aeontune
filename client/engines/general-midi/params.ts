import { GM_PROGRAM_NAMES } from '../../../shared/general-midi.js';
import type { EngineParam } from '../engine.js';

/**
 * The controls of the General MIDI instrument. The sound of a program is a row of a table and
 * not a position of knobs, so the panel has only the few controllers that General MIDI players
 * agree on, and the number of the program travels as a value that the panel does not draw.
 */

/** Octaves that Bright moves the filter at either end */
export const BRIGHT_OCTAVES = 2;
/** Cents that Vibrato adds to the vibrato of the program at full depth, each way */
export const VIBRATO_CENTS = 60;
/** How many times longer or shorter Attack and Release make the time of the program */
export const TIME_FACTOR = 4;

export const decibelGain = (decibels: number) => 10 ** (decibels / 20);
/** The factor on a time of the program, by the position of Attack or Release */
export const timeFactor = (position: number) => TIME_FACTOR ** position;

const signed = (value: number, digits: number) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;

const knob = (
  id: string,
  label: string,
  min: number,
  max: number,
  format: (value: number) => string,
): EngineParam => ({ id, label, group: 'Sound', min, max, initial: 0, format });

export const GM_PARAMS: readonly EngineParam[] = [
  {
    id: 'program',
    label: 'Program',
    group: 'Program',
    min: 0,
    max: GM_PROGRAM_NAMES.length - 1,
    initial: 0,
    options: GM_PROGRAM_NAMES,
    hidden: true,
  },
  knob('volume', 'Volume', -24, 6, (value) => `${signed(value, 1)} dB`),
  knob('vibrato', 'Vibrato', 0, 1, (value) => `±${Math.round(value * VIBRATO_CENTS)} ct`),
  knob('bright', 'Bright', -1, 1, (value) => `${signed(value * BRIGHT_OCTAVES, 1)} oct`),
  knob('attack', 'Attack', -1, 1, (value) => `×${timeFactor(value).toFixed(2)}`),
  knob('release', 'Release', -1, 1, (value) => `×${timeFactor(value).toFixed(2)}`),
];

/** The value of every control where nothing else is given */
export const GM_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  GM_PARAMS.map(({ id, initial }) => [id, initial]),
);
