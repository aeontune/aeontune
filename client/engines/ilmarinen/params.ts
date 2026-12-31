import type { EngineParam } from '../engine.js';

/**
 * The controls of Ilmarinen and the curves that turn a control position into a physical
 * value. The panel and the signal model both read them from here, so what a knob shows is what it
 * does.
 */

export const MUTE_MODES = ['Off', 'Under 1/32', 'Under 1/16', 'Under 1/8', 'All'] as const;
/** Sixteenth notes that a note must last to ring open, by position of the Mute switch */
export const MUTE_STEPS = [0, 0.5, 1, 2, Infinity] as const;
export const CHORDS = ['Single', 'Fifth', 'Fourth', 'Octave', 'Fifth + octave'] as const;
/** Semitones above the note that each chord adds */
export const CHORD_SEMITONES: readonly (readonly number[])[] = [[], [7], [5], [12], [7, 12]];

export const VOICES = ['Mono', 'Chords'] as const;
/** Notes that sound at once in Chords, as a guitar has six strings */
export const MAX_NOTES = 6;
export const EFFECT_PLACES = ['Off', 'Before drive', 'After drive'] as const;

/** Notes below this are not played as notes: they are scrapes of the pick along a string. */
export const LOWEST_PITCH = 28;
export const HIGHEST_PITCH = 96;

/** Decibels that the fundamental of an open string falls in a second. The top holds for ever. */
export const sustainDecibels = (position: number) =>
  position >= 1 ? 0 : 60 / (0.4 * 60 ** Math.min(1, Math.max(0, position)));
/** Decibels a second that the string loses at 4 kHz on top of that */
export const dampDecibels = (position: number) => 5 * 400 ** position;
/** Seconds in which a muted note falls by 10 dB behind the drive */
export const muteSeconds = (position: number) => 0.02 * 6 ** position;
export const mutePosition = (seconds: number) => Math.log(seconds / 0.02) / Math.log(6);
/** Corner of the low-pass that shapes the pick */
export const pickHz = (position: number) => 900 * 10 ** position;
/** Corner of the high-pass before the drive */
export const tightPosition = (hz: number) => Math.log(hz / 40) / Math.log(20);
export const tightHz = (position: number) => 40 * 20 ** position;
export const DRIVE_DECIBELS = 54;
export const drivePosition = (decibels: number) => (decibels - 6) / (DRIVE_DECIBELS - 6);
export const driveDecibels = (position: number) => 6 + (DRIVE_DECIBELS - 6) * position;
/** Corner of the high-pass of the cabinet */
export const lowCutHz = (position: number) => 50 * 5 ** position;
/** Centre of the peak of the cabinet */
export const voiceHz = (position: number) => 800 * 3.5 ** position;
export const PRESENCE_DECIBELS = 12;
/** Corner of the gentle low-pass that makes the sound darker or brighter */
export const toneHz = (position: number) => 400 * 30 ** position;
export const tonePosition = (hz: number) => Math.log(hz / 400) / Math.log(30);
/** Corner of the steep low-pass of the cabinet */
export const cabinetHz = (position: number) => 2500 * 3.2 ** position;
export const cabinetPosition = (hz: number) => Math.log(hz / 2500) / Math.log(3.2);
/** Seconds in which a slide covers most of the way to its note */
export const glideSeconds = (position: number) => 0.005 * 80 ** position;
export const glidePosition = (seconds: number) => Math.log(seconds / 0.005) / Math.log(80);
export const flangerHz = (position: number) => 0.05 * 240 ** position;
export const flangerPosition = (hz: number) => Math.log(hz / 0.05) / Math.log(240);
/** The longest delay of the flanger in seconds, on top of its shortest */
export const FLANGER_SWEEP_SECONDS = 0.005;
export const FLANGER_BASE_SECONDS = 0.0003;
export const MAX_FLANGER_FEEDBACK = 0.9;
export const wahHz = (position: number) => 280 * 10 ** Math.min(1, Math.max(0, position));
export const wahRateHz = (position: number) => 0.1 * 120 ** position;
export const wahRatePosition = (hz: number) => Math.log(hz / 0.1) / Math.log(120);
export const ACCENT_DECIBELS = 12;
/** Decibels between the softest and the hardest note that is not accented, at full depth */
export const VELOCITY_DECIBELS = 24;
/** Cents between the two takes at full detune */
export const DETUNE_CENTS = 20;
/** Seconds that the second take is late at full looseness */
export const LOOSE_SECONDS = 0.025;
/** Notes at or above this velocity are accented, as the accent of a note sets 115 of 127. */
export const ACCENT_VELOCITY = 110 / 127;

const percent = (value: number) => `${Math.round(value * 100)}%`;
const hertz = (hz: number) =>
  hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz.toFixed(0)} Hz`;
const rate = (hz: number) => `${hz.toFixed(hz < 10 ? 2 : 1)} Hz`;
const decibels = (value: number) => `${value.toFixed(1)} dB`;
const milliseconds = (seconds: number) => `${(1000 * seconds).toFixed(seconds < 0.01 ? 1 : 0)} ms`;

const knob = (
  group: string,
  id: string,
  label: string,
  initial: number,
  format: (value: number) => string = percent,
): EngineParam => ({ id, label, group, min: 0, max: 1, initial, format });

const choice = (
  group: string,
  id: string,
  label: string,
  options: readonly string[],
  initial = 0,
): EngineParam => ({ id, label, group, min: 0, max: options.length - 1, initial, options });

export const ILMARINEN_PARAMS: readonly EngineParam[] = [
  knob('Pick', 'pick', 'Pick', 0.6),
  knob('Pick', 'pickTone', 'Tone', 0.6, (value) => hertz(pickHz(value))),
  knob('Pick', 'pickPosition', 'Position', 0.35),

  choice('Strings', 'voices', 'Voices', VOICES),
  choice('Strings', 'chord', 'Chord', CHORDS),
  knob('Strings', 'sustain', 'Sustain', 0.75),
  knob('Strings', 'damp', 'Damp', 0.6),
  knob('Strings', 'glide', 'Slide', glidePosition(0.06), (value) =>
    milliseconds(glideSeconds(value)),
  ),

  choice('Mute', 'muteMode', 'Mute', MUTE_MODES, 2),
  knob('Mute', 'muteTime', 'Length', mutePosition(0.05), (value) =>
    milliseconds(muteSeconds(value)),
  ),
  knob('Mute', 'muteTone', 'Tone', 0.45),

  knob('Amp', 'tight', 'Tight', 0.5, (value) => hertz(tightHz(value))),
  knob('Amp', 'drive', 'Drive', 0.5, (value) => decibels(driveDecibels(value))),

  knob('Cabinet', 'lowCut', 'Low cut', 0.5, (value) => hertz(lowCutHz(value))),
  knob('Cabinet', 'voice', 'Voice', 0.5, (value) => hertz(voiceHz(value))),
  knob('Cabinet', 'presence', 'Presence', 0.5, (value) => decibels(PRESENCE_DECIBELS * value)),
  knob('Cabinet', 'tone', 'Tone', tonePosition(4000), (value) => hertz(toneHz(value))),
  knob('Cabinet', 'cabinet', 'Cabinet', cabinetPosition(5000), (value) => hertz(cabinetHz(value))),

  choice('Flanger', 'flanger', 'Flanger', EFFECT_PLACES),
  knob('Flanger', 'flangerRate', 'Rate', flangerPosition(2), (value) => rate(flangerHz(value))),
  knob('Flanger', 'flangerDepth', 'Depth', 0.6),
  knob('Flanger', 'flangerFeedback', 'Feedback', 0.6, (value) =>
    percent(MAX_FLANGER_FEEDBACK * value),
  ),
  knob('Flanger', 'flangerMix', 'Mix', 1),

  choice('Wah', 'wah', 'Wah', EFFECT_PLACES),
  knob('Wah', 'wahPedal', 'Pedal', 0.2, (value) => hertz(wahHz(value))),
  knob('Wah', 'wahEnvelope', 'Envelope', 0.6),
  knob('Wah', 'wahRate', 'Rate', wahRatePosition(4), (value) => rate(wahRateHz(value))),
  knob('Wah', 'wahSweep', 'Sweep', 0),
  knob('Wah', 'wahPeak', 'Peak', 0.6),

  knob('Double', 'width', 'Width', 0),
  knob('Double', 'detune', 'Detune', 0.3, (value) => `${(DETUNE_CENTS * value).toFixed(1)} ct`),
  knob(
    'Double',
    'loose',
    'Loose',
    0.35,
    (value) => `${(1000 * LOOSE_SECONDS * value).toFixed(1)} ms`,
  ),

  knob(
    'Output',
    'accent',
    'Accent',
    5 / ACCENT_DECIBELS,
    (value) => `+${decibels(ACCENT_DECIBELS * value)}`,
  ),
  knob('Output', 'velocity', 'Velocity', 0.35),
  knob('Output', 'volume', 'Volume', 0.7),
];

/** The initial value of every control, by its ID */
export const ILMARINEN_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  ILMARINEN_PARAMS.map(({ id, initial }) => [id, initial]),
);

/** The controls with a lane of their own, whose names have the engine in front (ADR 0025) */
export const ILMARINEN_AUTOMATED = ['tone'] as const;
