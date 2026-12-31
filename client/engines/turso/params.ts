import type { EngineParam } from '../engine.js';

/**
 * The controls of Turso and the curves that turn a control position into a physical value. The
 * panel and the signal model both read them from here, so what a knob shows is what it does.
 */

export const SUB_OCTAVES = ['As played', 'Octave down', 'Steady'] as const;
export const WAVES = ['Saw', 'Pulse', 'Triangle', 'FM', 'Metal FM'] as const;
export const SECONDS = ['Unison', 'Octave up', 'Octave down', 'Fifth up'] as const;
/** Semitones of the second oscillator from the first */
export const SECOND_SEMITONES = [0, 12, -12, 7] as const;
export const ATTACKS = ['Knock', 'Pick', 'Slap', 'Blip'] as const;
export const SLOPES = ['12 dB', '24 dB'] as const;
export const DRIVES = ['Warm', 'Hard', 'Fold'] as const;
export const MUTE_MODES = ['Off', 'Under 1/64', 'Under 1/32', 'Under 1/16', 'All'] as const;
/** Sixteenth notes that a note must last to ring, by position of the Mute switch */
export const MUTE_STEPS = [0, 0.25, 0.5, 1, Infinity] as const;
export const LFO_RATES = [
  '1/4',
  '1/8 dotted',
  '1/8',
  '1/8 triplet',
  '1/16',
  '1/16 triplet',
  '1/32',
];
/** Turns of the wobble in a quarter note, by position of its Rate switch */
export const LFO_TURNS = [1, 4 / 3, 2, 3, 4, 6, 8] as const;

/** Notes at or above this velocity are accented, as the accent of a note sets 115 of 127. */
export const ACCENT_VELOCITY = 110 / 127;
/** The velocity at which the knobs stand as they are: a plain note of the step editor */
export const PLAIN_VELOCITY = 96 / 127;
/** A note is wholly a ghost note at the lower of these velocities and not one at the upper. */
export const GHOST_VELOCITIES = [40 / 127, 58 / 127] as const;

const log = (value: number, low: number, high: number) =>
  Math.log(value / low) / Math.log(high / low);
/** The corner of the filter, on the scale of the channel filter, so that a lane fits both */
export const cutoffHz = (position: number) => 80 * 250 ** position;
export const cutoffPosition = (hz: number) => log(hz, 80, 20_000);
/** Octaves that the envelope opens the filter at full Env mod */
export const ENVELOPE_OCTAVES = 6;
/** Octaves between the softest note and an accent at full Velocity to tone */
export const VELOCITY_OCTAVES = 5;
export const ACCENT_OCTAVES = 2.5;
/** Octaves that a row of accents adds to an accent at full Build-up */
export const BUILD_OCTAVES = 1.8;
export const WOBBLE_OCTAVES = 5;
export const VELOCITY_DECIBELS = 30;
export const ACCENT_DECIBELS = 8;
/** Seconds in which the filter envelope falls to a tenth */
export const decaySeconds = (position: number) => 0.03 * 60 ** position;
export const decayPosition = (seconds: number) => log(seconds, 0.03, 1.8);
export const attackSeconds = (position: number) => 0.0005 * 200 ** position;
export const attackPosition = (seconds: number) => log(seconds, 0.0005, 0.1);
/** Seconds in which the body falls to a tenth of the way to its sustain level */
export const bodySeconds = (position: number) => 0.05 * 80 ** position;
export const bodyPosition = (seconds: number) => log(seconds, 0.05, 4);
export const releaseSeconds = (position: number) => 0.008 * 60 ** position;
export const releasePosition = (seconds: number) => log(seconds, 0.008, 0.48);
/** Seconds in which a muted or a ghost note falls to a tenth */
export const muteSeconds = (position: number) => 0.015 * 12 ** position;
export const mutePosition = (seconds: number) => log(seconds, 0.015, 0.18);
/** Seconds in which a slide covers most of the way to its note */
export const glideSeconds = (position: number) => 0.01 * 40 ** position;
export const glidePosition = (seconds: number) => log(seconds, 0.01, 0.4);
export const lowCutHz = (position: number) => 20 * 20 ** position;
export const lowCutPosition = (hz: number) => log(hz, 20, 400);
export const toneHz = (position: number) => 500 * 32 ** position;
export const tonePosition = (hz: number) => log(hz, 500, 16_000);
export const attackHz = (position: number) => 150 * 40 ** position;
export const attackHzPosition = (hz: number) => log(hz, 150, 6000);
/** Seconds in which the attack layer falls to a tenth */
export const clickSeconds = (position: number) => 0.004 * 30 ** position;
export const clickPosition = (seconds: number) => log(seconds, 0.004, 0.12);
export const DRIVE_DECIBELS = 42;
export const detuneCents = (position: number) => 50 * position * position;
export const detunePosition = (cents: number) => Math.sqrt(cents / 50);

const percent = (value: number) => `${Math.round(value * 100)}%`;
const hertz = (hz: number) =>
  hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(1)} kHz`;
const time = (seconds: number) =>
  seconds < 0.01
    ? `${(seconds * 1000).toFixed(1)} ms`
    : seconds < 1
      ? `${Math.round(seconds * 1000)} ms`
      : `${seconds.toFixed(1)} s`;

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

export const TURSO_PARAMS: readonly EngineParam[] = [
  knob('Sub', 'sub', 'Level', 0.7),
  choice('Sub', 'subOctave', 'Octave', SUB_OCTAVES),
  knob('Sub', 'subWarmth', 'Warmth', 0.15),
  knob('Sub', 'subHold', 'Hold', 1),
  knob('Sub', 'subFeel', 'Feel', 0),
  knob('Body', 'body', 'Level', 0.7),
  choice('Body', 'wave', 'Wave', WAVES),
  knob('Body', 'shape', 'Shape', 0.5),
  knob('Body', 'second', 'Second', 0),
  choice('Body', 'interval', 'Interval', SECONDS),
  knob('Body', 'detune', 'Detune', detunePosition(8), (p) => `${detuneCents(p).toFixed(1)} ct`),
  knob('Body', 'lowCut', 'Low cut', lowCutPosition(70), (p) => hertz(lowCutHz(p))),
  knob('Attack', 'click', 'Level', 0.35),
  choice('Attack', 'clickType', 'Type', ATTACKS),
  knob('Attack', 'clickTone', 'Tone', attackHzPosition(900), (p) => hertz(attackHz(p))),
  knob('Attack', 'clickLength', 'Length', clickPosition(0.012), (p) => time(clickSeconds(p))),
  knob('Filter', 'cutoff', 'Cutoff', cutoffPosition(420), (p) => hertz(cutoffHz(p))),
  knob('Filter', 'resonance', 'Resonance', 0.25),
  knob('Filter', 'envMod', 'Env mod', 0.35, (p) => `${(ENVELOPE_OCTAVES * p).toFixed(1)} oct`),
  knob('Filter', 'decay', 'Decay', decayPosition(0.16), (p) => time(decaySeconds(p))),
  knob('Filter', 'track', 'Key track', 0.4),
  choice('Filter', 'slope', 'Slope', SLOPES, 1),
  knob('Drive', 'drive', 'Drive', 0.15, (p) => `${(DRIVE_DECIBELS * p).toFixed(1)} dB`),
  choice('Drive', 'driveType', 'Type', DRIVES),
  knob('Drive', 'tone', 'Tone', 1, (p) => hertz(toneHz(p))),
  knob('Playing', 'velocityTone', 'Vel tone', 0.5),
  knob('Playing', 'velocityLevel', 'Vel level', 0.5),
  knob('Playing', 'ghost', 'Ghosts', 0.6),
  knob('Playing', 'accent', 'Accent', 0.6),
  knob('Playing', 'buildUp', 'Build-up', 0.5),
  choice('Playing', 'muteMode', 'Mute', MUTE_MODES, 2),
  knob('Playing', 'muteTime', 'Mute time', mutePosition(0.05), (p) => time(muteSeconds(p))),
  knob('Playing', 'glide', 'Slide', glidePosition(0.06), (p) => time(glideSeconds(p))),
  knob('Envelope', 'attack', 'Attack', attackPosition(0.001), (p) => time(attackSeconds(p))),
  knob('Envelope', 'bodyDecay', 'Decay', bodyPosition(0.6), (p) => time(bodySeconds(p))),
  knob('Envelope', 'sustain', 'Sustain', 0.6),
  knob('Envelope', 'release', 'Release', releasePosition(0.03), (p) => time(releaseSeconds(p))),
  knob('Wobble', 'wobble', 'Depth', 0, (p) => `${(WOBBLE_OCTAVES * p).toFixed(1)} oct`),
  choice('Wobble', 'wobbleRate', 'Rate', LFO_RATES, 2),
  knob('Output', 'width', 'Width', 0),
  knob('Output', 'volume', 'Volume', 0.7),
];

/** The controls that the lanes of the track with the same names turn */
export const TURSO_LANES = ['cutoff', 'resonance', 'envMod', 'decay', 'accent'] as const;

/** The controls with a lane of their own, whose names have the engine in front (ADR 0025) */
export const TURSO_AUTOMATED = ['sub', 'wobble', 'wobbleRate'] as const;
