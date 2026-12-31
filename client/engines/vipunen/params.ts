import type { EngineParam } from '../engine.js';

/**
 * The controls of Vipunen and the curves that turn a control position into a physical value. The
 * panel and the signal model both read them from here, so what a knob shows is what it does.
 */

export const LANGUAGE_NAMES = ['English', 'Finnish', 'French', 'German'] as const;
export const WAVES = ['Saw', 'Pulse'] as const;
/** Bands of the vocoder, by position of the Bands switch */
export const BAND_COUNTS = [8, 12, 16, 24] as const;

/** Seconds that a band of the vocoder takes to fall when the voice leaves it */
export const responseSeconds = (position: number) => 0.006 * 50 ** position;
export const attackSeconds = (position: number) => 0.001 * 1000 ** position;
/** The release control. The level is 95% of the way down after this time. */
export const releaseSeconds = (position: number) => 0.01 * 300 ** position;
/** Cents between the two oscillators of a note, each way from its pitch */
export const detuneCents = (position: number) => 35 * position;
export const vibratoCents = (position: number) => 60 * position;
export const decibelGain = (decibels: number) => 10 ** (decibels / 20);
/** The frequency under which the Low cut control cuts, in hertz. At 0 the control is off. */
export const lowCutHz = (position: number) => 50 * 16 ** position;

/** How the bands of the vocoder lean towards the treble, in decibels for each octave from 1 kHz */
export const brightSlope = (position: number) => 3 * position;
/** How far De-ess lowers a hiss, in decibels */
export const deessDecibels = (position: number) => 18 * position;

/** The level that the make-up gain of the compressor brings back to where it was, in decibels */
const COMPRESS_REFERENCE = -12;
/**
 * The gain of the compressor in decibels, for a position of its control and the level that it
 * measures in decibels. Turning it up lowers the threshold from the reference to 24 dB below it
 * and raises the ratio from 1:1 to 4:1. The make-up gain gives a syllable at the reference its
 * level back, so quieter ones come up to it.
 */
export function compressCurve(position: number, level: number) {
  const threshold = COMPRESS_REFERENCE - 24 * position;
  const slope = 0.75 * position;
  const over = (decibels: number) => Math.max(0, decibels - threshold) * slope;
  return over(COMPRESS_REFERENCE) - over(level);
}

const percent = (value: number) => `${Math.round(value * 100)}%`;
const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
const time = (seconds: number) =>
  seconds < 1
    ? `${(seconds * 1000).toFixed(seconds < 0.01 ? 1 : 0)} ms`
    : `${seconds.toFixed(2)} s`;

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

export const VIPUNEN_PARAMS: readonly EngineParam[] = [
  choice('Speech', 'language', 'Language', LANGUAGE_NAMES),
  knob('Speech', 'speed', 'Speed', 1, (value) => `×${value.toFixed(2)}`, 0.5, 2),
  knob('Speech', 'sibilance', 'Sibilance', 0.8),
  knob('Speech', 'deess', 'De-ess', 0, (value) =>
    value > 0 ? `${(-deessDecibels(value)).toFixed(1)} dB` : 'Off',
  ),
  knob('Speech', 'speech', 'Dry voice', 0),

  choice('Carrier', 'wave', 'Wave', WAVES),
  knob('Carrier', 'triangle', 'Triangle', 0),
  choice('Carrier', 'octave', 'Octave', ['-2', '-1', '0', '+1', '+2'], 0, -2),
  knob('Carrier', 'detune', 'Detune', 0.3, (value) => `±${detuneCents(value).toFixed(1)} ct`),
  knob('Carrier', 'vibrato', 'Vibrato', 0.15, (value) => `±${vibratoCents(value).toFixed(0)} ct`),
  knob('Carrier', 'noise', 'Noise', 0.05),
  knob('Carrier', 'pink', 'Pink noise', 0),

  choice('Vocoder', 'bands', 'Bands', BAND_COUNTS.map(String), 2),
  knob('Vocoder', 'formant', 'Formant', 0, (value) => `${signed(value, 1)} st`, -12, 12),
  knob('Vocoder', 'bright', 'Bright', 0, (value) => `${signed(brightSlope(value), 1)} dB/oct`, -1),
  knob('Vocoder', 'response', 'Response', 0.35, (value) => time(responseSeconds(value))),
  knob('Vocoder', 'smooth', 'Smooth', 0),
  knob('Vocoder', 'spread', 'Spread', 0.4),

  knob('Amp', 'attack', 'Attack', 0.25, (value) => time(attackSeconds(value))),
  knob('Amp', 'release', 'Release', 0.4, (value) => time(releaseSeconds(value))),
  knob('Amp', 'lowcut', 'Low cut', 0, (value) =>
    value > 0 ? `${Math.round(lowCutHz(value))} Hz` : 'Off',
  ),
  knob('Amp', 'compress', 'Compress', 0),
  knob('Amp', 'level', 'Level', 0, (value) => `${signed(value, 1)} dB`, -24, 6),
];

/** The value of every control where nothing else is given */
export const VIPUNEN_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  VIPUNEN_PARAMS.map(({ id, initial }) => [id, initial]),
);

/** The controls with a lane of their own, whose names have the engine in front (ADR 0025) */
export const VIPUNEN_AUTOMATED = [
  'formant',
  'noise',
  'pink',
  'triangle',
  'deess',
  'smooth',
  'bright',
] as const;
