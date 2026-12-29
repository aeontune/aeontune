import type { EngineParam } from '../engine.js';

/**
 * The controls of Otava and the curves that turn a control position into a physical value. The
 * panel and the signal model both read them from here, so what a knob shows is what it does.
 */

export const OSC1_WAVES = ['Super saw', 'Saw', 'Pulse', 'Triangle', 'Noise'] as const;
export const OSC2_WAVES = ['Saw', 'Pulse', 'Triangle'] as const;
export const OSC2_MODS = ['Off', 'Ring', 'Sync'] as const;
export const FILTER_TYPES = ['LP 24', 'LP 12', 'BP', 'HP'] as const;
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

const MIN_CUTOFF_HZ = 20;
const CUTOFF_SPAN = 1000;
/** Octaves that the filter envelope moves the cutoff at full depth */
export const ENV_OCTAVES = 8;
/** Octaves that the LFO moves the cutoff at full depth, each way */
export const LFO_FILTER_OCTAVES = 4;
/** Octaves that a silent velocity closes the filter at full depth */
export const VELOCITY_OCTAVES = 4;
export const LFO_PITCH_SEMITONES = 12;
export const LFO_PULSE_WIDTH = 0.45;
export const MAX_FEEDBACK = 0.9;

/**
 * Cents between the centre saw and the outermost side saws. The curve is gentle over most of the
 * travel, where the useful ensemble widths lie, and steep at the end.
 */
export const detuneCents = (detune: number) => 1.2 + 45 * detune + 150 * detune ** 6;
export const cutoffHz = (cutoff: number) => MIN_CUTOFF_HZ * CUTOFF_SPAN ** cutoff;
export const cutoffPosition = (hz: number) => Math.log(hz / MIN_CUTOFF_HZ) / Math.log(CUTOFF_SPAN);
export const attackSeconds = (position: number) => 0.0005 * 8000 ** position;
export const attackPosition = (seconds: number) => Math.log(seconds / 0.0005) / Math.log(8000);
/** The decay and release controls. The level is 95% of the way after this time. */
export const decaySeconds = (position: number) => 0.003 * 4000 ** position;
export const decayPosition = (seconds: number) => Math.log(seconds / 0.003) / Math.log(4000);
export const lfoHz = (position: number) => 0.05 * 400 ** position;
export const lfoPosition = (hz: number) => Math.log(hz / 0.05) / Math.log(400);
export const lfoPitchSemitones = (depth: number) => LFO_PITCH_SEMITONES * depth * depth;
export const chorusHz = (position: number) => 0.1 * 50 ** position;
export const glideSeconds = (position: number) => (position <= 0 ? 0 : 0.004 * 300 ** position);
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

export const OTAVA_PARAMS: readonly EngineParam[] = [
  choice('Osc 1', 'osc1Wave', 'Wave', OSC1_WAVES),
  knob('Osc 1', 'detune', 'Detune', 0.45, (value) => `±${detuneCents(value).toFixed(1)} ct`),
  knob('Osc 1', 'superMix', 'Mix', 0.75),
  knob('Osc 1', 'spread', 'Spread', 0.6),
  knob('Osc 1', 'pulseWidth', 'PW', 0.5, percent, 0.05, 0.95),

  choice('Osc 2', 'osc2Wave', 'Wave', OSC2_WAVES),
  knob('Osc 2', 'osc2Semi', 'Semi', 0, (value) => `${signed(Math.round(value))} st`, -24, 24),
  knob('Osc 2', 'osc2Fine', 'Fine', 0, (value) => `${signed(value, 1)} ct`, -50, 50),
  choice('Osc 2', 'osc2Mod', 'Mod', OSC2_MODS),

  knob(
    'Mix',
    'balance',
    'Balance',
    0,
    (value) => `${Math.round((1 - value) * 100)}:${Math.round(value * 100)}`,
  ),
  knob('Mix', 'sub', 'Sub', 0),
  knob('Mix', 'level', 'Level', 0, (value) => `${signed(value, 1)} dB`, -24, 6),

  choice('Filter', 'filterType', 'Type', FILTER_TYPES),
  knob('Filter', 'cutoff', 'Cutoff', 0.7, (value) => hertz(cutoffHz(value))),
  knob('Filter', 'resonance', 'Resonance', 0.15),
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
  knob('Filter', 'velCutoff', 'Velocity', 0.2),

  knob('Filter env', 'fAttack', 'Attack', 0, (value) => time(attackSeconds(value))),
  knob('Filter env', 'fDecay', 'Decay', 0.5, (value) => time(decaySeconds(value))),
  knob('Filter env', 'fSustain', 'Sustain', 0.3),
  knob('Filter env', 'fRelease', 'Release', 0.5, (value) => time(decaySeconds(value))),

  knob('Amp env', 'aAttack', 'Attack', 0.05, (value) => time(attackSeconds(value))),
  knob('Amp env', 'aDecay', 'Decay', 0.55, (value) => time(decaySeconds(value))),
  knob('Amp env', 'aSustain', 'Sustain', 0.7),
  knob('Amp env', 'aRelease', 'Release', 0.5, (value) => time(decaySeconds(value))),
  knob('Amp env', 'velLevel', 'Velocity', 0.5),

  choice('LFO', 'lfoWave', 'Wave', LFO_WAVES),
  choice('LFO', 'lfoSync', 'Sync', LFO_SYNCS),
  knob('LFO', 'lfoRate', 'Rate', 0.75, (value) => hertz(lfoHz(value))),
  knob('LFO', 'lfoPitch', 'Pitch', 0, (value) => {
    const semitones = lfoPitchSemitones(value);
    return semitones < 1 ? `±${(semitones * 100).toFixed(0)} ct` : `±${semitones.toFixed(1)} st`;
  }),
  knob(
    'LFO',
    'lfoFilter',
    'Filter',
    0,
    (value) => `±${(value * LFO_FILTER_OCTAVES).toFixed(1)} oct`,
  ),
  knob('LFO', 'lfoAmp', 'Amp', 0),
  knob('LFO', 'lfoPw', 'PW', 0, (value) => `±${Math.round(value * LFO_PULSE_WIDTH * 100)}%`),

  choice('Arp', 'arpMode', 'Mode', ARP_MODES),
  choice('Arp', 'arpRate', 'Rate', ARP_RATES, 3),
  choice('Arp', 'arpOctaves', 'Octaves', ['1', '2', '3', '4'], 1, 1),
  knob('Arp', 'arpGate', 'Gate', 60, (value) => `${Math.round(value)}%`, 5, 100),

  knob('Effects', 'chorus', 'Chorus', 0),
  knob('Effects', 'chorusRate', 'Chorus rate', 0.45, (value) => hertz(chorusHz(value))),
  choice('Effects', 'delayTime', 'Delay time', DELAY_TIMES, 3),
  knob('Effects', 'delayFeedback', 'Feedback', 0.45, (value) => percent(value * MAX_FEEDBACK)),
  knob('Effects', 'delayMix', 'Delay', 0),

  choice('Voice', 'voiceMode', 'Mode', VOICE_MODES),
  knob('Voice', 'glide', 'Glide', 0.3, (value) => time(glideSeconds(value))),
  choice('Voice', 'octave', 'Octave', ['-2', '-1', '0', '+1', '+2'], 0, -2),
];

/** The value of every control where nothing else is given */
export const OTAVA_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  OTAVA_PARAMS.map(({ id, initial }) => [id, initial]),
);
