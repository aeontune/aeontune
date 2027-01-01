import type { EngineParam } from '../engine.js';
import { WAVE_TABLES } from './tables.js';

/**
 * The controls of Ahjo Kantele and the curves that turn a control position into a physical value. The
 * panel and the player both read them from here, so what a knob shows is what it does. The
 * controls that are registers of the chip keep the range of the register.
 */

export const WAVES = [
  'Off',
  'Triangle',
  'Saw',
  'Pulse',
  'Noise',
  'Tri+Saw',
  'Tri+Pulse',
  'Saw+Pulse',
  'Tri+Saw+Pulse',
] as const;
/** The waveform bits of the control register, by position of the Wave switch */
export const WAVE_BITS = [0, 0x10, 0x20, 0x40, 0x80, 0x30, 0x50, 0x60, 0x70] as const;
export const FILTER_MODES = ['Off', 'LP', 'BP', 'HP', 'Notch', 'LP+BP', 'BP+HP', 'All'] as const;
/** The mode bits of the volume register, by position of the Mode switch */
export const FILTER_BITS = [0, 0x10, 0x20, 0x40, 0x50, 0x30, 0x60, 0x70] as const;
export const LFO_WAVES = ['Triangle', 'Saw', 'Square', 'Random'] as const;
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
export const PITCH_TARGETS = ['All', 'Osc 1', 'Osc 2', 'Osc 3'] as const;
export const MODES = ['Mono', 'Legato', 'Poly', 'Arp up', 'Arp down', 'Arp up-down'] as const;
export const MODE_MONO = 0;
export const MODE_LEGATO = 1;
export const MODE_POLY = 2;
export const MODE_ARP_UP = 3;
/** The 6581 and the 8580, its later version */
export const CHIPS = ['Early', 'Late'] as const;
export const SPEEDS = ['1×', '2×', '4×', '8×'] as const;

/** Seconds of a full attack for each rate, from the data sheet of the chip */
export const ATTACK_SECONDS = [
  0.002, 0.008, 0.016, 0.024, 0.038, 0.056, 0.068, 0.08, 0.1, 0.25, 0.5, 0.8, 1, 3, 5, 8,
] as const;
/** A decay or release takes three times as long as the attack of the same rate. */
export const DECAY_SECONDS = ATTACK_SECONDS.map((seconds) => seconds * 3);

export const MAX_CUTOFF = 2047;
/** Cutoff values that a semitone moves the filter at full key tracking */
export const KEY_TRACK_STEPS = 24;
/** Cutoff values that the LFO moves the filter at full depth, each way */
export const LFO_CUTOFF_STEPS = 1023;
export const LFO_PITCH_SEMITONES = 24;
/** Part of the pulse width that the sweep covers at full depth, each way */
export const PWM_WIDTH = 0.48;
export const MAX_DELAY_FRAMES = 32;

export const vibratoHz = (position: number) => 16 ** position;
export const vibratoPosition = (hz: number) => Math.log(hz) / Math.log(16);
export const vibratoCents = (depth: number) => 200 * depth * depth;
export const vibratoDepth = (cents: number) => Math.sqrt(cents / 200);
export const vibratoDelaySeconds = (position: number) => 2 * position * position;
export const vibratoDelayPosition = (seconds: number) => Math.sqrt(seconds / 2);
export const lfoHz = (position: number) => 0.05 * 400 ** position;
export const lfoPosition = (hz: number) => Math.log(hz / 0.05) / Math.log(400);
export const lfoPitchSemitones = (depth: number) => LFO_PITCH_SEMITONES * depth * depth;
export const lfoPitchDepth = (semitones: number) => Math.sqrt(semitones / LFO_PITCH_SEMITONES);
export const filterAttackSeconds = (position: number) =>
  position <= 0 ? 0 : 0.005 * 400 ** position;
export const filterAttackPosition = (seconds: number) =>
  seconds <= 0 ? 0 : Math.log(seconds / 0.005) / Math.log(400);
/** The filter envelope is 95% of the way after this time. */
export const filterDecaySeconds = (position: number) => 0.02 * 400 ** position;
export const filterDecayPosition = (seconds: number) => Math.log(seconds / 0.02) / Math.log(400);
export const pitchSeconds = (position: number) => 0.01 * 300 ** position;
export const pitchPosition = (seconds: number) => Math.log(seconds / 0.01) / Math.log(300);
export const glideSeconds = (position: number) => (position <= 0 ? 0 : 0.004 * 300 ** position);
export const glidePosition = (seconds: number) =>
  seconds <= 0 ? 0 : Math.log(seconds / 0.004) / Math.log(300);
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
const whole = (value: number) => String(Math.round(value));
const rate = (seconds: readonly number[]) => (value: number) =>
  `${Math.round(value)} · ${time(seconds[Math.min(15, Math.max(0, Math.round(value)))])}`;
const frames = (value: number) => `${Math.round(value)} fr`;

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

const toggle = (group: string, id: string, label: string, initial = 0) =>
  choice(group, id, label, ['Off', 'On'], initial);

/** The controls of one oscillator of the chip and of its envelope */
const oscillator = (n: number, wave: number, sustain: number): EngineParam[] => [
  choice(`Osc ${n}`, `o${n}Wave`, 'Wave', WAVES, wave),
  knob(`Osc ${n}`, `o${n}Tune`, 'Tune', 0, (value) => `${signed(Math.round(value))} st`, -24, 24),
  knob(`Osc ${n}`, `o${n}Fine`, 'Fine', 0, (value) => `${signed(value, 1)} ct`, -50, 50),
  knob(`Osc ${n}`, `o${n}Pw`, 'PW', 0.5),
  toggle(`Osc ${n}`, `o${n}Sync`, 'Sync'),
  toggle(`Osc ${n}`, `o${n}Ring`, 'Ring'),
  toggle(`Osc ${n}`, `o${n}Filter`, 'Filter', 1),
  knob(`Env ${n}`, `o${n}Attack`, 'Attack', 0, rate(ATTACK_SECONDS), 0, 15),
  knob(`Env ${n}`, `o${n}Decay`, 'Decay', 9, rate(DECAY_SECONDS), 0, 15),
  knob(`Env ${n}`, `o${n}Sustain`, 'Sustain', sustain, whole, 0, 15),
  knob(`Env ${n}`, `o${n}Release`, 'Release', 4, rate(DECAY_SECONDS), 0, 15),
  knob(`Env ${n}`, `o${n}Delay`, 'Delay', 0, frames, 0, MAX_DELAY_FRAMES),
];

export const C64_PARAMS: readonly EngineParam[] = [
  ...oscillator(1, 3, 10),
  ...oscillator(2, 0, 10),
  ...oscillator(3, 0, 10),

  choice('Filter', 'filterMode', 'Mode', FILTER_MODES),
  knob('Filter', 'cutoff', 'Cutoff', 1024, whole, 0, MAX_CUTOFF),
  knob('Filter', 'resonance', 'Resonance', 0, whole, 0, 15),
  knob('Filter', 'keyTrack', 'Key track', 0),
  knob('Filter', 'fEnv', 'Env', 0, (value) => signed(Math.round(value * MAX_CUTOFF)), -1, 1),
  knob('Filter', 'fAttack', 'Attack', 0, (value) => time(filterAttackSeconds(value))),
  knob('Filter', 'fDecay', 'Decay', 0.5, (value) => time(filterDecaySeconds(value))),
  knob('Filter', 'fSustain', 'Sustain', 0),

  knob('Vibrato', 'vibRate', 'Rate', vibratoPosition(6), (value) => hertz(vibratoHz(value))),
  knob('Vibrato', 'vibDepth', 'Depth', 0, (value) => `±${Math.round(vibratoCents(value))} ct`),
  knob('Vibrato', 'vibDelay', 'Delay', 0, (value) => time(vibratoDelaySeconds(value))),

  knob('PWM', 'pwmRate', 'Rate', lfoPosition(0.5), (value) => hertz(lfoHz(value))),
  knob('PWM', 'pwmDepth', 'Depth', 0, (value) => `±${Math.round(value * PWM_WIDTH * 100)}%`),

  choice('LFO', 'lfoWave', 'Wave', LFO_WAVES),
  choice('LFO', 'lfoSync', 'Sync', LFO_SYNCS),
  knob('LFO', 'lfoRate', 'Rate', lfoPosition(4), (value) => hertz(lfoHz(value))),
  knob('LFO', 'lfoPitch', 'Pitch', 0, (value) => {
    const semitones = lfoPitchSemitones(value);
    return semitones < 1 ? `±${(semitones * 100).toFixed(0)} ct` : `±${semitones.toFixed(1)} st`;
  }),
  knob('LFO', 'lfoCutoff', 'Cutoff', 0, (value) => `±${Math.round(value * LFO_CUTOFF_STEPS)}`),

  knob('Pitch', 'pitchEnv', 'Env', 0, (value) => `${signed(Math.round(value))} st`, -48, 48),
  knob('Pitch', 'pitchTime', 'Time', pitchPosition(0.15), (value) => time(pitchSeconds(value))),
  choice('Pitch', 'pitchTarget', 'To', PITCH_TARGETS),
  knob('Pitch', 'glide', 'Glide', 0, (value) => time(glideSeconds(value))),

  choice(
    'Table',
    'table',
    'Table',
    WAVE_TABLES.map(({ name }) => name),
  ),
  knob('Table', 'tableSpeed', 'Speed', 1, frames, 1, 8),

  choice('Voice', 'mode', 'Mode', MODES),
  knob('Voice', 'arpSpeed', 'Arp speed', 1, frames, 1, 8),
  choice('Voice', 'arpOctaves', 'Arp oct', ['1', '2', '3'], 1, 1),
  choice('Voice', 'octave', 'Octave', ['-2', '-1', '0', '+1', '+2'], 0, -2),

  choice('Chip', 'model', 'Model', CHIPS),
  choice('Chip', 'speed', 'Speed', SPEEDS),
  toggle('Chip', 'hardRestart', 'Restart', 1),
  knob('Chip', 'velocity', 'Velocity', 0.5),
  knob('Chip', 'level', 'Level', 0, (value) => `${signed(value, 1)} dB`, -24, 12),
];

/** The value of every control where nothing else is given */
export const C64_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  C64_PARAMS.map(({ id, initial }) => [id, initial]),
);
