import type { EngineParam } from '../engine.js';

/**
 * The controls of Kullervo and the curves that turn a control position into a physical value.
 * The panel and the signal model both read them from here, so what a knob shows is what it does.
 */

export const OSC_WAVES = ['Saw', 'Pulse', 'Triangle', 'Sine'] as const;
export const LFO_WAVES = ['Triangle', 'Sine', 'Saw', 'Square', 'Random'] as const;
export const LFO_SYNCS = [
  'Free',
  '1/1',
  '1/2',
  '1/4',
  '1/8',
  '1/8T',
  '1/16',
  '1/16T',
  '1/32',
] as const;
/** Quarter notes in one cycle of a tempo-synced LFO, by position of the Sync switch */
export const LFO_BEATS = [0, 4, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 6, 1 / 8] as const;
export const ARP_MODES = ['Off', 'Up', 'Down', 'Up-down', 'Random'] as const;
export const ARP_RATES = ['1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32'] as const;
/** Steps in a whole note, by position of the arpeggiator Rate switch */
export const ARP_DIVISIONS = [4, 8, 12, 16, 24, 32] as const;
export const DELAY_TIMES = ['1/16', '1/8T', '1/8', '1/8D', '1/4'] as const;
/** Quarter notes between the echoes, by position of the delay Time switch */
export const DELAY_BEATS = [1 / 4, 1 / 3, 1 / 2, 3 / 4, 1] as const;
export const VOICE_MODES = ['Poly', 'Mono', 'Legato'] as const;
export const UNISON_COUNTS = ['1', '2', '3', '4'] as const;
export const ENSEMBLE_TYPES = ['I', 'II', 'Ens'] as const;

const MIN_CUTOFF_HZ = 20;
const CUTOFF_SPAN = 1000;
const MIN_HIGH_PASS_HZ = 16;
const HIGH_PASS_SPAN = 125;
/** Octaves that the filter envelope moves the cutoff at full depth */
export const ENV_OCTAVES = 8;
/** Octaves that the LFO moves the cutoff at full depth, each way */
export const LFO_FILTER_OCTAVES = 4;
/** Octaves that a silent velocity closes the filter at full depth */
export const VELOCITY_OCTAVES = 4;
export const LFO_PITCH_SEMITONES = 12;
export const LFO_PULSE_WIDTH = 0.45;
export const MAX_FEEDBACK = 0.9;
export const DRIVE_DECIBELS = 24;
/** Feedback of the ladder at full resonance. It oscillates by itself from 4. */
export const MAX_RESONANCE = 4.2;

export const cutoffHz = (cutoff: number) => MIN_CUTOFF_HZ * CUTOFF_SPAN ** cutoff;
export const cutoffPosition = (hz: number) => Math.log(hz / MIN_CUTOFF_HZ) / Math.log(CUTOFF_SPAN);
/** The high-pass is out of the path at zero and starts under the lowest notes. */
export const highPassHz = (position: number) => MIN_HIGH_PASS_HZ * HIGH_PASS_SPAN ** position;
export const highPassPosition = (hz: number) =>
  Math.log(hz / MIN_HIGH_PASS_HZ) / Math.log(HIGH_PASS_SPAN);
/** Feedback around the four stages of the ladder. The top of the travel is the steepest. */
export const resonanceFeedback = (resonance: number) => resonance * (3.4 + 0.8 * resonance);
export const attackSeconds = (position: number) => 0.001 * 10_000 ** position;
export const attackPosition = (seconds: number) => Math.log(seconds / 0.001) / Math.log(10_000);
/** The decay and release controls. The level is 95% of the way after this time. */
export const decaySeconds = (position: number) => 0.005 * 4000 ** position;
export const decayPosition = (seconds: number) => Math.log(seconds / 0.005) / Math.log(4000);
export const lfoHz = (position: number) => 0.05 * 400 ** position;
export const lfoPosition = (hz: number) => Math.log(hz / 0.05) / Math.log(400);
/** Time until the LFO has its full depth on pitch and cutoff after a note starts */
export const fadeSeconds = (position: number) => (position <= 0 ? 0 : 0.05 * 100 ** position);
export const fadePosition = (seconds: number) =>
  seconds <= 0 ? 0 : Math.log(seconds / 0.05) / Math.log(100);
export const lfoPitchSemitones = (depth: number) => LFO_PITCH_SEMITONES * depth * depth;
/** Cents between the note and the outermost unison layers */
export const unisonCents = (detune: number) => 60 * detune * detune;
export const glideSeconds = (position: number) => (position <= 0 ? 0 : 0.005 * 400 ** position);
export const glidePosition = (seconds: number) =>
  seconds <= 0 ? 0 : Math.log(seconds / 0.005) / Math.log(400);
/** Time in which the tail of the reverb falls by 60 dB */
export const reverbSeconds = (position: number) => 0.8 * 15 ** position;
export const reverbPosition = (seconds: number) => Math.log(seconds / 0.8) / Math.log(15);
export const decibelGain = (decibels: number) => 10 ** (decibels / 20);

const percent = (value: number) => `${Math.round(value * 100)}%`;
const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
const hertz = (hz: number) =>
  hz >= 1000
    ? `${(hz / 1000).toFixed(hz < 10_000 ? 2 : 1)} kHz`
    : `${hz.toFixed(hz < 10 ? 2 : hz < 100 ? 1 : 0)} Hz`;
const time = (seconds: number) =>
  seconds < 1
    ? `${(seconds * 1000).toFixed(seconds < 0.01 ? 1 : 0)} ms`
    : `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;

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

export const KULLERVO_PARAMS: readonly EngineParam[] = [
  choice('Oscillators', 'osc1Wave', 'Wave 1', OSC_WAVES),
  choice('Oscillators', 'osc2Wave', 'Wave 2', OSC_WAVES),
  knob('Oscillators', 'osc2Semi', 'Semi', 0, (value) => `${signed(Math.round(value))} st`, -24, 24),
  knob('Oscillators', 'osc2Fine', 'Fine', 6, (value) => `${signed(value, 1)} ct`, -50, 50),
  knob('Oscillators', 'pulseWidth', 'PW', 0.5, percent, 0.05, 0.95),
  knob('Oscillators', 'spread', 'Spread', 0.6),

  knob(
    'Mix',
    'balance',
    'Balance',
    0.5,
    (value) => `${Math.round((1 - value) * 100)}:${Math.round(value * 100)}`,
  ),
  knob('Mix', 'sub', 'Sub', 0),
  knob('Mix', 'noise', 'Noise', 0),
  knob('Mix', 'level', 'Level', 0, (value) => `${signed(value, 1)} dB`, -24, 6),

  knob('Filter', 'cutoff', 'Cutoff', 0.55, (value) => hertz(cutoffHz(value))),
  knob('Filter', 'resonance', 'Resonance', 0.1),
  knob('Filter', 'drive', 'Drive', 0, (value) => `${signed(value * DRIVE_DECIBELS, 1)} dB`),
  knob('Filter', 'highPass', 'HPF', 0, (value) => (value <= 0 ? 'Off' : hertz(highPassHz(value)))),
  knob('Filter', 'keyFollow', 'Key follow', 0.3),
  knob(
    'Filter',
    'envDepth',
    'Env depth',
    0.3,
    (value) => `${signed(value * ENV_OCTAVES, 1)} oct`,
    -1,
    1,
  ),
  knob('Filter', 'velCutoff', 'Velocity', 0.3),

  knob('Filter env', 'fAttack', 'Attack', 0.6, (value) => time(attackSeconds(value))),
  knob('Filter env', 'fDecay', 'Decay', 0.7, (value) => time(decaySeconds(value))),
  knob('Filter env', 'fSustain', 'Sustain', 0.6),
  knob('Filter env', 'fRelease', 'Release', 0.7, (value) => time(decaySeconds(value))),

  knob('Amp env', 'aAttack', 'Attack', 0.5, (value) => time(attackSeconds(value))),
  knob('Amp env', 'aDecay', 'Decay', 0.7, (value) => time(decaySeconds(value))),
  knob('Amp env', 'aSustain', 'Sustain', 0.85),
  knob('Amp env', 'aRelease', 'Release', 0.7, (value) => time(decaySeconds(value))),
  knob('Amp env', 'velLevel', 'Velocity', 0.4),

  choice('LFO', 'lfoWave', 'Wave', LFO_WAVES),
  choice('LFO', 'lfoSync', 'Sync', LFO_SYNCS),
  knob('LFO', 'lfoRate', 'Rate', 0.77, (value) => hertz(lfoHz(value))),
  knob('LFO', 'lfoFade', 'Fade in', 0, (value) => time(fadeSeconds(value))),
  knob('LFO', 'lfoPitch', 'Pitch', 0, (value) => {
    const semitones = lfoPitchSemitones(value);
    return semitones < 1 ? `±${(semitones * 100).toFixed(0)} ct` : `±${semitones.toFixed(1)} st`;
  }),
  knob('LFO', 'lfoPw', 'PW', 0, (value) => `±${Math.round(value * LFO_PULSE_WIDTH * 100)}%`),
  knob(
    'LFO',
    'lfoFilter',
    'Filter',
    0,
    (value) => `±${(value * LFO_FILTER_OCTAVES).toFixed(1)} oct`,
  ),

  choice('Voice', 'voiceMode', 'Mode', VOICE_MODES),
  choice('Voice', 'unison', 'Unison', UNISON_COUNTS, 1, 1),
  knob('Voice', 'detune', 'Detune', 0.4, (value) => `±${unisonCents(value).toFixed(1)} ct`),
  knob('Voice', 'drift', 'Drift', 0.3),
  knob('Voice', 'glide', 'Glide', 0.3, (value) => time(glideSeconds(value))),
  choice('Voice', 'octave', 'Octave', ['-2', '-1', '0', '+1', '+2'], 0, -2),

  choice('Arp', 'arpMode', 'Mode', ARP_MODES),
  choice('Arp', 'arpRate', 'Rate', ARP_RATES, 3),
  choice('Arp', 'arpOctaves', 'Octaves', ['1', '2', '3', '4'], 1, 1),
  knob('Arp', 'arpGate', 'Gate', 60, (value) => `${Math.round(value)}%`, 5, 100),

  choice('Effects', 'ensembleType', 'Chorus', ENSEMBLE_TYPES),
  knob('Effects', 'ensemble', 'Ensemble', 0),
  choice('Effects', 'delayTime', 'Delay time', DELAY_TIMES, 3),
  knob('Effects', 'delayFeedback', 'Feedback', 0.45, (value) => percent(value * MAX_FEEDBACK)),
  knob('Effects', 'delayMix', 'Delay', 0),
  knob('Effects', 'reverb', 'Reverb', 0),
  knob('Effects', 'reverbTime', 'Rev time', 0.6, (value) => time(reverbSeconds(value))),
];

/** The value of every control where nothing else is given */
export const KULLERVO_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  KULLERVO_PARAMS.map(({ id, initial }) => [id, initial]),
);

/** The place of every control in the arrays that the signal model keeps its numbers in */
export const PLACES: Readonly<Record<string, number>> = Object.fromEntries(
  KULLERVO_PARAMS.map(({ id }, place) => [id, place]),
);
