import type { EngineParam, EngineValues } from '../engine.js';

/** The controls of Sampo and the curves that turn a position into a physical value */

export const FILTER_TYPES = ['Off', 'LP', 'BP', 'HP'] as const;
export const DIRECTIONS = ['Forward', 'Reverse'] as const;
export const PLAY_MODES = ['Note', 'Slice'] as const;
/** Octaves that the filter envelope moves the cutoff at full depth */
export const ENV_OCTAVES = 6;

export const cutoffHz = (position: number) => 20 * 1000 ** position;
/** 0 at the start of the travel, so that a slice begins with its own first sample */
export const attackSeconds = (position: number) => (position <= 0 ? 0 : 0.0005 * 4000 ** position);
/** The level is 95% of the way after this time. */
export const decaySeconds = (position: number) => 0.003 * 3000 ** position;
/** The length of the tail that goes on after a slice, or 0 for none */
export const tailSeconds = (position: number) => (position <= 0 ? 0 : 0.03 * 100 ** position);
export const decibelGain = (decibels: number) => 10 ** (decibels / 20);

const percent = (value: number) => `${Math.round(value * 100)}%`;
const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
const hertz = (hz: number) =>
  hz >= 1000 ? `${(hz / 1000).toFixed(hz < 10_000 ? 2 : 1)} kHz` : `${Math.round(hz)} Hz`;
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
): EngineParam => ({ id, label, group, min: 0, max: options.length - 1, initial: 0, options });

export const SAMPO_PARAMS: readonly EngineParam[] = [
  knob('Pitch', 'transpose', 'Transpose', 0, (x) => `${signed(Math.round(x))} st`, -24, 24),
  knob('Pitch', 'fine', 'Fine', 0, (x) => `${signed(x, 1)} ct`, -50, 50),

  choice('Play', 'direction', 'Direction', DIRECTIONS),
  choice('Play', 'mode', 'Length', PLAY_MODES),
  knob('Play', 'tail', 'Tail', 0.4, (x) => (x <= 0 ? 'Off' : time(tailSeconds(x)))),

  choice('Filter', 'filterType', 'Type', FILTER_TYPES),
  knob('Filter', 'cutoff', 'Cutoff', 1, (x) => hertz(cutoffHz(x))),
  knob('Filter', 'resonance', 'Resonance', 0.1),
  knob('Filter', 'envDepth', 'Env depth', 0, (x) => `${signed(x * ENV_OCTAVES, 1)} oct`, -1, 1),
  knob('Filter', 'fDecay', 'Env decay', 0.5, (x) => time(decaySeconds(x))),

  knob('Amp env', 'attack', 'Attack', 0, (x) => time(attackSeconds(x))),
  knob('Amp env', 'decay', 'Decay', 0.6, (x) => time(decaySeconds(x))),
  knob('Amp env', 'sustain', 'Sustain', 1),
  knob('Amp env', 'release', 'Release', 0.1, (x) => time(decaySeconds(x))),

  knob('Output', 'velocity', 'Velocity', 0.6),
  knob('Output', 'level', 'Level', 0, (x) => `${signed(x, 1)} dB`, -24, 12),
];

export const SAMPO_INITIAL: EngineValues = Object.fromEntries(
  SAMPO_PARAMS.map(({ id, initial }) => [id, initial]),
);
