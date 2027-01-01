import type { EngineParam } from '../engine.js';
import { LANGUAGE_NAMES } from '../vipunen/params.js';

/**
 * The controls of Ilmatar and the curves that turn a control position into a physical value. The
 * panel and the signal model both read them from here, so what a knob shows is what it does.
 */

/** What a note without words sings, by position of the Sound switch, as a sound of `phones.ts` */
export const OPEN_SOUNDS = ['M', 'UW', 'AA', 'OW', 'EH', 'IY'] as const;
const SOUND_NAMES = ['Mm', 'Ooh', 'Aah', 'Oh', 'Eh', 'Ee'];

/** How freely the voice sings, from 0 where Hard tune is at full to 1 where it is off */
export const freedom = (tune: number) => 1 - Math.min(1, Math.max(0, tune));
/** Seconds of a glide from one note to the next */
export const glideSeconds = (tune: number) => 0.005 * 28 ** freedom(tune);
/** Cents that a held note strays from its pitch, as a standard deviation */
export const strayCents = (tune: number) => 2 + 9 * freedom(tune) ** 1.2;
/** Cents of the vibrato, each way from the pitch. Hard tune flattens it. */
export const vibratoCents = (position: number, tune: number) =>
  70 * position * (0.04 + 0.96 * freedom(tune) ** 1.2);
/** The tension of the vocal folds, as the Rd of `glottis.ts` */
export const tensionRd = (position: number) => 2.5 * 0.2 ** position;
export const attackSeconds = (position: number) => 0.008 * 60 ** position;
export const releaseSeconds = (position: number) => 0.03 * 40 ** position;
export const decibelGain = (decibels: number) => 10 ** (decibels / 20);
export const VOICE_COUNTS = [1, 2, 3, 4] as const;

const percent = (value: number) => `${Math.round(value * 100)}%`;
const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
const time = (seconds: number) =>
  seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(2)} s`;

const knob = (
  group: string,
  id: string,
  label: string,
  initial: number,
  format: (value: number) => string = percent,
  min = 0,
  max = 1,
): EngineParam => ({ id, label, group, min, max, initial, format });

const choice = (
  group: string,
  id: string,
  label: string,
  options: readonly string[],
  initial = 0,
  min = 0,
): EngineParam => ({ id, label, group, min, max: min + options.length - 1, initial, options });

export const ILMATAR_PARAMS: readonly EngineParam[] = [
  choice('Words', 'language', 'Language', LANGUAGE_NAMES),
  choice('Words', 'sound', 'Sound', SOUND_NAMES, 2),
  knob('Words', 'speed', 'Speed', 1, (value) => `×${value.toFixed(2)}`, 0.5, 2),
  knob('Words', 'sibilance', 'Sibilance', 0.5),

  knob(
    'Pitch',
    'tune',
    'Hard tune',
    0.5,
    (value) => `${Math.round(glideSeconds(value) * 1000)} ms`,
  ),
  knob('Pitch', 'vibrato', 'Vibrato', 0.4),
  knob('Pitch', 'turns', 'Turns', 0.3),
  choice('Pitch', 'octave', 'Octave', ['-2', '-1', '0', '+1', '+2'], 0, -2),

  knob('Voice', 'size', 'Size', 0, (value) => `${signed(value, 1)} st`, -6, 8),
  knob('Voice', 'color', 'Color', 0.7),
  knob('Voice', 'tension', 'Tension', 0.55),
  knob('Voice', 'breath', 'Breath', 0.2),
  knob('Voice', 'inhale', 'Inhale', 0.1),
  knob('Voice', 'nose', 'Nose', 0.1),
  knob('Voice', 'bright', 'Bright', 0.5),

  choice('Choir', 'voices', 'Voices', VOICE_COUNTS.map(String)),
  knob('Choir', 'spread', 'Spread', 0.6),

  knob('Amp', 'attack', 'Attack', 0.4, (value) => time(attackSeconds(value))),
  knob('Amp', 'release', 'Release', 0.4, (value) => time(releaseSeconds(value))),
  knob('Amp', 'compress', 'Compress', 0.3),
  knob('Amp', 'level', 'Level', 0, (value) => `${signed(value, 1)} dB`, -24, 6),
];

/** The value of every control where nothing else is given */
export const ILMATAR_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  ILMATAR_PARAMS.map(({ id, initial }) => [id, initial]),
);

/** The controls with a lane of their own, whose names have the engine in front (ADR 0025) */
export const ILMATAR_AUTOMATED = ['size', 'tension', 'breath', 'bright'] as const;
