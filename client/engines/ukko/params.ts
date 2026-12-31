/**
 * The controls of Ukko and what their positions mean. Knobs that cover several decades, such as
 * cutoff and times, are stored from 0 to 1 and mapped here, so that they turn evenly on the panel.
 */
import type { EngineParam } from '../engine.js';
import { MOTION_NAMES } from './motion.js';
import { TABLE_NAMES } from './tables.js';

export const cutoffHz = (x: number) => 20 * 1000 ** x;
export const attackSeconds = (x: number) => 0.001 * 8000 ** x;
/** Decay and release: the time to fall by 60 dB */
export const decaySeconds = (x: number) => 0.005 * 2000 ** x;
export const lfoHz = (x: number) => 0.05 * 800 ** x;
export const glideSeconds = (x: number) => 2 * x * x;
export const detuneCents = (x: number) => 100 * x * x;
export const levelGain = (x: number) => x * x;
export const spaceSeconds = (x: number) => 0.4 * 20 ** x;
/** Resonance as the quality of the filter, from 0.5 to 20 */
export const filterQ = (x: number) => 0.5 * 40 ** x;
export const FILTER_DRIVE_DB = 24;
export const DISTORTION_DB = 36;
export const LFO_PITCH_SEMITONES = 24;
export const lfoPitch = (x: number) => LFO_PITCH_SEMITONES * x * Math.abs(x);
export const ENV_CUTOFF_OCTAVES = 8;
export const LFO_CUTOFF_OCTAVES = 5;
export const RAMP_CUTOFF_OCTAVES = 10;
export const RAMP_RATE_OCTAVES = 5;
/** Octaves between the cutoff of the softest and the hardest note, around `EVEN_VELOCITY` */
export const VELOCITY_CUTOFF_OCTAVES = 6;
export const EVEN_VELOCITY = 96 / 127;

/** Length of one LFO cycle in beats. The first position leaves the rate to the Rate knob. */
export const SYNC_NAMES = [
  'Hz',
  '1/1',
  '1/2D',
  '1/2',
  '1/4D',
  '1/2T',
  '1/4',
  '1/8D',
  '1/4T',
  '1/8',
  '1/16D',
  '1/8T',
  '1/16',
  '1/32D',
  '1/16T',
  '1/32',
] as const;
export const SYNC_BEATS: readonly number[] = [
  0,
  4,
  3,
  2,
  1.5,
  4 / 3,
  1,
  0.75,
  2 / 3,
  0.5,
  0.375,
  1 / 3,
  0.25,
  0.1875,
  1 / 6,
  0.125,
];

export const RAMP_NAMES = [
  '1/16',
  '1/8',
  '1 beat',
  '2 beats',
  '1 bar',
  '2 bars',
  '4 bars',
  '8 bars',
  '16 bars',
] as const;
/** A bar is four beats. */
export const RAMP_BEATS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64];

export const LFO_SHAPES = ['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'S&H'] as const;
export const FILTER_TYPES = ['LP 12', 'LP 24', 'Band', 'High', 'Notch'] as const;
export const CURVES = ['Soft', 'Hard', 'Fold', 'Rectify', 'Crush'] as const;
export const MODES = ['Legato', 'Mono', 'Poly'] as const;
export const MODE_POLY = 2;
/** What the filter does with resonance, the sub and wide swings. See the README. */
export const FILTER_MODES = ['Classic', 'Steady'] as const;
export const FILTER_STEADY = 1;
export const ARP_MODES = ['Off', 'Up', 'Down', 'Up-down', 'Random'] as const;
export const ARP_RATES = ['1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32'] as const;
/** Steps in a whole note, by position of the arpeggiator Rate switch */
export const ARP_DIVISIONS = [4, 8, 12, 16, 24, 32] as const;

const percent = (value: number) => `${Math.round(value * 100)} %`;
const signedPercent = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)} %`;
const hertz = (hz: number) =>
  hz >= 1000
    ? `${(hz / 1000).toFixed(hz >= 10_000 ? 1 : 2)} kHz`
    : `${hz.toFixed(hz >= 100 ? 0 : hz >= 10 ? 1 : 2)} Hz`;
const seconds = (value: number) =>
  value >= 1
    ? `${value.toFixed(2)} s`
    : `${value >= 0.1 ? Math.round(value * 1000) : (value * 1000).toFixed(1)} ms`;
const decibels = (gain: number) =>
  gain <= 0 ? '-inf dB' : `${(20 * Math.log10(gain)).toFixed(1)} dB`;
const signed = (value: number, digits: number, unit: string) =>
  `${value > 0 ? '+' : ''}${value.toFixed(digits)} ${unit}`;

const knob = (
  id: string,
  label: string,
  group: string,
  initial: number,
  format: (value: number) => string = percent,
  min = 0,
  max = 1,
): EngineParam => ({ id, label, group, min, max, initial, format });

const choice = (
  id: string,
  label: string,
  group: string,
  options: readonly string[],
  initial = 0,
  min = 0,
): EngineParam => ({ id, label, group, min, max: min + options.length - 1, initial, options });

const oscillator = (prefix: 'a' | 'b', group: string, level: number): EngineParam[] => [
  choice(`${prefix}Table`, 'Table', group, TABLE_NAMES),
  knob(`${prefix}Pos`, 'Position', group, 2 / 3),
  choice(`${prefix}Oct`, 'Octave', group, ['-3', '-2', '-1', '0', '+1', '+2', '+3'], 0, -3),
  knob(`${prefix}Semi`, 'Semitone', group, 0, (v) => signed(Math.round(v), 0, 'st'), -12, 12),
  knob(`${prefix}Fine`, 'Fine', group, 0, (v) => signed(v, 0, 'ct'), -100, 100),
  knob(`${prefix}Level`, 'Level', group, level, (v) => decibels(levelGain(v))),
  choice(`${prefix}Uni`, 'Unison', group, ['1', '2', '3', '4', '5'], 1, 1),
  knob(`${prefix}Detune`, 'Detune', group, 0.4, (v) => `${detuneCents(v).toFixed(1)} ct`),
];

const lfo = (prefix: 'l1' | 'l2', group: string, rate: number): EngineParam[] => [
  choice(`${prefix}Shape`, 'Shape', group, LFO_SHAPES),
  choice(`${prefix}Sync`, 'Sync', group, SYNC_NAMES),
  knob(`${prefix}Rate`, 'Rate', group, rate, (v) => hertz(lfoHz(v))),
  choice(`${prefix}Retrig`, 'Retrigger', group, ['Off', 'On'], 1),
];

const octaves = (range: number) => (value: number) => signed(value * range, 1, 'oct');

export const UKKO_PARAMS: readonly EngineParam[] = [
  ...oscillator('a', 'Osc A', 0.8),
  ...oscillator('b', 'Osc B', 0),
  choice('bMod', 'Position mod', 'Osc B', ['Off', 'On'], 1),

  knob('subLevel', 'Sub', 'Sub/Noise', 0, (v) => decibels(levelGain(v))),
  choice('subOct', 'Sub octave', 'Sub/Noise', ['-2', '-1', '0'], -1, -2),
  knob('noiseLevel', 'Noise', 'Sub/Noise', 0, (v) => decibels(levelGain(v))),

  choice('fType', 'Type', 'Filter', FILTER_TYPES, 1),
  choice('fMode', 'Behavior', 'Filter', FILTER_MODES),
  knob('cutoff', 'Cutoff', 'Filter', 1, (v) => hertz(cutoffHz(v))),
  knob('reso', 'Resonance', 'Filter', 0.1, (v) => `Q ${filterQ(v).toFixed(1)}`),
  knob('fDrive', 'Drive', 'Filter', 0, (v) => signed(v * FILTER_DRIVE_DB, 1, 'dB')),
  knob('keyFollow', 'Key follow', 'Filter', 0),
  knob('velCut', 'Velocity', 'Filter', 0, octaves(VELOCITY_CUTOFF_OCTAVES)),

  choice('dCurve', 'Curve', 'Drive', CURVES),
  knob('dAmount', 'Amount', 'Drive', 0, (v) => signed(v * DISTORTION_DB, 1, 'dB')),

  knob('ampA', 'Attack', 'Amp env', 0.05, (v) => seconds(attackSeconds(v))),
  knob('ampD', 'Decay', 'Amp env', 0.55, (v) => seconds(decaySeconds(v))),
  knob('ampS', 'Sustain', 'Amp env', 1),
  knob('ampR', 'Release', 'Amp env', 0.4, (v) => seconds(decaySeconds(v))),

  knob('modA', 'Attack', 'Mod env', 0.05, (v) => seconds(attackSeconds(v))),
  knob('modD', 'Decay', 'Mod env', 0.55, (v) => seconds(decaySeconds(v))),
  knob('modS', 'Sustain', 'Mod env', 0),
  knob('modR', 'Release', 'Mod env', 0.4, (v) => seconds(decaySeconds(v))),
  knob('modCut', 'To cutoff', 'Mod env', 0, octaves(ENV_CUTOFF_OCTAVES), -1),
  knob('modPos', 'To position', 'Mod env', 0, signedPercent, -1),

  ...lfo('l1', 'LFO 1', 0.55),
  choice('l1Motion', 'Pattern', 'LFO 1', MOTION_NAMES),
  knob('l1Pos', 'To position', 'LFO 1', 0, signedPercent, -1),
  knob('l1Cut', 'To cutoff', 'LFO 1', 0, octaves(LFO_CUTOFF_OCTAVES), -1),
  knob('l1Level', 'To level', 'LFO 1', 0, signedPercent, -1),

  ...lfo('l2', 'LFO 2', 0.7),
  knob('l2Pitch', 'To pitch', 'LFO 2', 0, (v) => signed(lfoPitch(v), 2, 'st'), -1),
  knob('l2Cut', 'To cutoff', 'LFO 2', 0, octaves(LFO_CUTOFF_OCTAVES), -1),

  choice('rLength', 'Length', 'Ramp', RAMP_NAMES, 4),
  choice('rDir', 'Direction', 'Ramp', ['Rise', 'Fall']),
  knob('rCurve', 'Curve', 'Ramp', 0, signedPercent, -1),
  knob('rPitch', 'To pitch', 'Ramp', 0, (v) => signed(v, 1, 'st'), -48, 48),
  knob('rCut', 'To cutoff', 'Ramp', 0, octaves(RAMP_CUTOFF_OCTAVES), -1),
  knob('rPos', 'To position', 'Ramp', 0, signedPercent, -1),
  knob('rNoise', 'To noise', 'Ramp', 0, signedPercent, -1),
  knob('rRate', 'To LFO 1 rate', 'Ramp', 0, octaves(RAMP_RATE_OCTAVES), -1),
  knob('rLevel', 'To level', 'Ramp', 0, signedPercent, -1),

  choice('mode', 'Mode', 'Voice', MODES),
  knob('glide', 'Glide', 'Voice', 0.15, (v) => seconds(glideSeconds(v))),
  knob('spread', 'Spread', 'Voice', 0),
  knob('volume', 'Volume', 'Voice', -6, (v) => signed(v, 1, 'dB'), -36, 12),

  knob('spaceMix', 'Mix', 'Space', 0),
  knob('spaceSize', 'Size', 'Space', 0.4, (v) => seconds(spaceSeconds(v))),

  choice('arpMode', 'Mode', 'Arp', ARP_MODES),
  choice('arpRate', 'Rate', 'Arp', ARP_RATES, 3),
  choice('arpOctaves', 'Octaves', 'Arp', ['1', '2', '3', '4'], 1, 1),
  knob('arpGate', 'Gate', 'Arp', 80, (v) => `${Math.round(v)} %`, 5, 100),
];

/**
 * The controls with a lane of their own, whose names have the engine in front (ADR 0025). The
 * cutoff and the resonance here are those of the instrument, beside the filter of the channel.
 */
export const UKKO_AUTOMATED = [
  'subLevel',
  'cutoff',
  'reso',
  'l1Sync',
  'l1Rate',
  'l1Motion',
  'l1Cut',
] as const;

/** The place of each control in the list, by its ID */
export const P = Object.fromEntries(UKKO_PARAMS.map(({ id }, index) => [id, index])) as Readonly<
  Record<string, number>
>;

export const INITIAL_VALUES: Readonly<Record<string, number>> = Object.fromEntries(
  UKKO_PARAMS.map(({ id, initial }) => [id, initial]),
);
