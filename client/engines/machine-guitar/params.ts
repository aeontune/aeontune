import type { EngineParam } from '../engine.js';

/**
 * The controls of the machine guitar and the curves that turn a control position into a physical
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
export const tightHz = (position: number) => 40 * 20 ** position;
export const DRIVE_DECIBELS = 54;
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

const hertz = (hz: number) =>
  hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz.toFixed(0)} Hz`;
const decibels = (value: number) => `${value.toFixed(1)} dB`;

export const GUITAR_PARAMS: readonly EngineParam[] = [
  { id: 'pick', label: 'Pick', group: 'String', min: 0, max: 1, initial: 0.6 },
  {
    id: 'pickTone',
    label: 'Pick tone',
    group: 'String',
    min: 0,
    max: 1,
    initial: 0.6,
    format: (value) => hertz(pickHz(value)),
  },
  { id: 'pickPosition', label: 'Position', group: 'String', min: 0, max: 1, initial: 0.35 },
  { id: 'sustain', label: 'Sustain', group: 'String', min: 0, max: 1, initial: 0.75 },
  { id: 'damp', label: 'Damp', group: 'String', min: 0, max: 1, initial: 0.6 },
  {
    id: 'chord',
    label: 'Chord',
    group: 'String',
    min: 0,
    max: CHORDS.length - 1,
    initial: 0,
    options: CHORDS,
  },
  {
    id: 'voices',
    label: 'Voices',
    group: 'String',
    min: 0,
    max: VOICES.length - 1,
    initial: 0,
    options: VOICES,
  },
  {
    id: 'glide',
    label: 'Slide',
    group: 'String',
    min: 0,
    max: 1,
    initial: glidePosition(0.06),
    format: (value) => `${(1000 * glideSeconds(value)).toFixed(0)} ms`,
  },
  {
    id: 'muteMode',
    label: 'Mute',
    group: 'Mute',
    min: 0,
    max: MUTE_MODES.length - 1,
    initial: 2,
    options: MUTE_MODES,
  },
  {
    id: 'muteTime',
    label: 'Length',
    group: 'Mute',
    min: 0,
    max: 1,
    initial: mutePosition(0.05),
    format: (value) => `${(1000 * muteSeconds(value)).toFixed(0)} ms`,
  },
  { id: 'muteTone', label: 'Tone', group: 'Mute', min: 0, max: 1, initial: 0.45 },
  {
    id: 'tight',
    label: 'Tight',
    group: 'Amp',
    min: 0,
    max: 1,
    initial: 0.5,
    format: (value) => hertz(tightHz(value)),
  },
  {
    id: 'drive',
    label: 'Drive',
    group: 'Amp',
    min: 0,
    max: 1,
    initial: 0.5,
    format: (value) => decibels(driveDecibels(value)),
  },
  {
    id: 'lowCut',
    label: 'Low cut',
    group: 'Cabinet',
    min: 0,
    max: 1,
    initial: 0.5,
    format: (value) => hertz(lowCutHz(value)),
  },
  {
    id: 'voice',
    label: 'Voice',
    group: 'Cabinet',
    min: 0,
    max: 1,
    initial: 0.5,
    format: (value) => hertz(voiceHz(value)),
  },
  {
    id: 'presence',
    label: 'Presence',
    group: 'Cabinet',
    min: 0,
    max: 1,
    initial: 0.5,
    format: (value) => decibels(PRESENCE_DECIBELS * value),
  },
  {
    id: 'tone',
    label: 'Tone',
    group: 'Cabinet',
    min: 0,
    max: 1,
    initial: tonePosition(4000),
    format: (value) => hertz(toneHz(value)),
  },
  {
    id: 'cabinet',
    label: 'Cabinet',
    group: 'Cabinet',
    min: 0,
    max: 1,
    initial: cabinetPosition(5000),
    format: (value) => hertz(cabinetHz(value)),
  },
  {
    id: 'flanger',
    label: 'Flanger',
    group: 'Flanger',
    min: 0,
    max: EFFECT_PLACES.length - 1,
    initial: 0,
    options: EFFECT_PLACES,
  },
  {
    id: 'flangerRate',
    label: 'Rate',
    group: 'Flanger',
    min: 0,
    max: 1,
    initial: flangerPosition(2),
    format: (value) => `${flangerHz(value).toFixed(2)} Hz`,
  },
  { id: 'flangerDepth', label: 'Depth', group: 'Flanger', min: 0, max: 1, initial: 0.6 },
  { id: 'flangerFeedback', label: 'Feedback', group: 'Flanger', min: 0, max: 1, initial: 0.6 },
  { id: 'flangerMix', label: 'Mix', group: 'Flanger', min: 0, max: 1, initial: 1 },
  {
    id: 'wah',
    label: 'Wah',
    group: 'Wah',
    min: 0,
    max: EFFECT_PLACES.length - 1,
    initial: 0,
    options: EFFECT_PLACES,
  },
  {
    id: 'wahPedal',
    label: 'Pedal',
    group: 'Wah',
    min: 0,
    max: 1,
    initial: 0.2,
    format: (value) => hertz(wahHz(value)),
  },
  { id: 'wahEnvelope', label: 'Envelope', group: 'Wah', min: 0, max: 1, initial: 0.6 },
  {
    id: 'wahRate',
    label: 'Rate',
    group: 'Wah',
    min: 0,
    max: 1,
    initial: wahRatePosition(4),
    format: (value) => `${wahRateHz(value).toFixed(2)} Hz`,
  },
  { id: 'wahSweep', label: 'Sweep', group: 'Wah', min: 0, max: 1, initial: 0 },
  { id: 'wahPeak', label: 'Peak', group: 'Wah', min: 0, max: 1, initial: 0.6 },
  { id: 'width', label: 'Width', group: 'Double', min: 0, max: 1, initial: 0 },
  {
    id: 'detune',
    label: 'Detune',
    group: 'Double',
    min: 0,
    max: 1,
    initial: 0.3,
    format: (value) => `${(DETUNE_CENTS * value).toFixed(1)} ct`,
  },
  {
    id: 'loose',
    label: 'Loose',
    group: 'Double',
    min: 0,
    max: 1,
    initial: 0.35,
    format: (value) => `${(1000 * LOOSE_SECONDS * value).toFixed(1)} ms`,
  },
  {
    id: 'accent',
    label: 'Accent',
    group: 'Output',
    min: 0,
    max: 1,
    initial: 5 / ACCENT_DECIBELS,
    format: (value) => decibels(ACCENT_DECIBELS * value),
  },
  { id: 'velocity', label: 'Velocity', group: 'Output', min: 0, max: 1, initial: 0.35 },
  { id: 'volume', label: 'Volume', group: 'Output', min: 0, max: 1, initial: 0.7 },
];
