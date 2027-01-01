import type { EngineProgram } from '../engine.js';
import {
  filterAttackPosition,
  filterDecayPosition,
  glidePosition,
  lfoPitchDepth,
  lfoPosition,
  MAX_CUTOFF,
  LFO_CUTOFF_STEPS,
  pitchPosition,
  vibratoDelayPosition,
  vibratoDepth,
  vibratoPosition,
} from './params.js';
import { WAVE_TABLES } from './tables.js';

/*
 * The programs are written in the units of the panel: register values for what is a register of
 * the chip, and seconds, hertz, cents and switch positions by name for the rest. `level` trims
 * each one so that a single note at full velocity peaks near -12 dBFS.
 */

const OFF = 0;
const TRIANGLE = 1;
const SAW = 2;
const PULSE = 3;
const NOISE = 4;
const TRI_PULSE = 6;
const SAW_PULSE = 7;
const FILTER = { lp: 1, bp: 2, hp: 3, notch: 4 };
const LFO = { triangle: 0, saw: 1, square: 2, random: 3 };
const SYNC = { '1/1': 1, '1/2': 2, '1/4': 3, '1/8': 4, '1/8T': 5, '1/16': 6 };
const TARGET = { all: 0, osc1: 1, osc2: 2, osc3: 3 };
const MODE = { mono: 0, legato: 1, poly: 2, arpUp: 3, arpDown: 4, arpUpDown: 5 };
const MOS8580 = { model: 1 };

type Values = Record<string, number>;

interface OscOptions {
  tune?: number;
  fine?: number;
  pw?: number;
  sync?: boolean;
  ring?: boolean;
  /** Whether the oscillator passes through the filter. It does unless this is false. */
  filter?: boolean;
}

const osc = (n: 1 | 2 | 3, wave: number, options: OscOptions = {}): Values => ({
  [`o${n}Wave`]: wave,
  [`o${n}Tune`]: options.tune ?? 0,
  [`o${n}Fine`]: options.fine ?? 0,
  [`o${n}Pw`]: options.pw ?? 0.5,
  [`o${n}Sync`]: options.sync ? 1 : 0,
  [`o${n}Ring`]: options.ring ? 1 : 0,
  [`o${n}Filter`]: options.filter === false ? 0 : 1,
});
/** The envelope of an oscillator, in the rates and the level of the chip, from 0 to 15 */
const env = (
  n: 1 | 2 | 3,
  attack: number,
  decay: number,
  sustain: number,
  release: number,
  delay = 0,
): Values => ({
  [`o${n}Attack`]: attack,
  [`o${n}Decay`]: decay,
  [`o${n}Sustain`]: sustain,
  [`o${n}Release`]: release,
  [`o${n}Delay`]: delay,
});
/** The same envelope for all three oscillators */
const envs = (attack: number, decay: number, sustain: number, release: number): Values => ({
  ...env(1, attack, decay, sustain, release),
  ...env(2, attack, decay, sustain, release),
  ...env(3, attack, decay, sustain, release),
});
const filter = (mode: number, cutoff: number, resonance: number, keyTrack = 0): Values => ({
  filterMode: mode,
  cutoff,
  resonance,
  keyTrack,
});
/** A sweep of the filter by so many cutoff values, with times in seconds */
const filterEnv = (amount: number, attack: number, decay: number, sustain = 0): Values => ({
  fEnv: amount / MAX_CUTOFF,
  fAttack: filterAttackPosition(attack),
  fDecay: filterDecayPosition(decay),
  fSustain: sustain,
});
const vibrato = (hz: number, cents: number, delay = 0): Values => ({
  vibRate: vibratoPosition(hz),
  vibDepth: vibratoDepth(cents),
  vibDelay: vibratoDelayPosition(delay),
});
const pwm = (hz: number, depth: number): Values => ({
  pwmRate: lfoPosition(hz),
  pwmDepth: depth,
});
/** The LFO at a rate in hertz or in time with the song, to pitch in semitones and to the cutoff */
const lfo = (
  wave: number,
  rate: number | keyof typeof SYNC,
  { pitch = 0, cutoff = 0 }: { pitch?: number; cutoff?: number },
): Values => ({
  lfoWave: wave,
  ...(typeof rate === 'number'
    ? { lfoSync: 0, lfoRate: lfoPosition(rate) }
    : { lfoSync: SYNC[rate] }),
  lfoPitch: lfoPitchDepth(pitch),
  lfoCutoff: cutoff / LFO_CUTOFF_STEPS,
});
const pitch = (semitones: number, seconds: number, target = TARGET.all): Values => ({
  pitchEnv: semitones,
  pitchTime: pitchPosition(seconds),
  pitchTarget: target,
});
const glide = (seconds: number): Values => ({ glide: glidePosition(seconds) });
const table = (name: string, speed = 1): Values => {
  const index = WAVE_TABLES.findIndex((candidate) => candidate.name === name);
  if (index < 0) throw new RangeError(`No wave table ${name}`);
  return { table: index, tableSpeed: speed };
};
const arp = (mode: number, speed: number, octaves = 1): Values => ({
  mode,
  arpSpeed: speed,
  arpOctaves: octaves,
});

/** The IDs of programs whose names have changed. Songs save the ID, so it stays. */
const SAVED_IDS: Readonly<Record<string, string>> = {
  'Acid Bass': 'acid-64',
  'Wobble Bass': 'wobble-64',
  Clav: 'clavi-64',
};

const program = (
  category: string,
  name: string,
  level: number,
  ...parts: Values[]
): EngineProgram => ({
  id: SAVED_IDS[name] ?? name.toLowerCase().replaceAll(' ', '-'),
  name,
  category,
  values: Object.assign({ level }, ...parts) as Values,
});

export const C64_PROGRAMS: readonly EngineProgram[] = [
  // The sound of the machine: one pulse whose width sweeps slowly, with a vibrato that arrives late
  program(
    'Lead',
    'PWM Lead',
    -3.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 9, 10, 5),
    pwm(0.45, 0.72),
    vibrato(6, 28, 0.35),
  ),
  // Saw and pulse a few cents apart through the low-pass of the old chip
  program(
    'Lead',
    'Loader Lead',
    -3,
    osc(1, SAW),
    osc(2, PULSE, { fine: 9, pw: 0.35 }),
    envs(0, 9, 11, 6),
    filter(FILTER.lp, 900, 9, 0.5),
    filterEnv(500, 0, 0.5, 0.3),
    pwm(0.8, 0.3),
    vibrato(5.5, 22, 0.4),
  ),
  // Two pulses of different widths that beat against each other, played legato with a glide
  program(
    'Lead',
    'Twin Pulse',
    -9,
    osc(1, PULSE, { pw: 0.28, filter: false }),
    osc(2, PULSE, { fine: 13, pw: 0.62, filter: false }),
    envs(0, 8, 11, 5),
    pwm(0.3, 0.35),
    vibrato(6.5, 18, 0.3),
    glide(0.07),
    { mode: MODE.legato },
  ),
  // Oscillator 1 restarts with the silent oscillator 3 while the LFO pulls its pitch up and down
  program(
    'Lead',
    'Sync Lead',
    -3,
    osc(1, SAW, { tune: 12, sync: true, filter: false }),
    osc(3, OFF),
    env(1, 0, 9, 12, 5),
    lfo(LFO.triangle, 0.35, { pitch: 9 }),
    pitch(0, 0.2, TARGET.osc1),
    vibrato(6, 12, 0.5),
  ),
  // The same sync as a sweep that falls from two octaves up at the start of every note
  program(
    'Lead',
    'Sync Sweep',
    -3.5,
    osc(1, PULSE, { tune: 7, pw: 0.4, sync: true, filter: false }),
    osc(3, OFF),
    env(1, 0, 10, 9, 6),
    pitch(24, 0.6, TARGET.osc1),
  ),
  // A triangle ring modulated by a silent oscillator a fifth and an octave up: hollow and metallic
  program(
    'Lead',
    'Ring Lead',
    -3,
    osc(1, TRIANGLE, { ring: true, filter: false }),
    osc(3, OFF, { tune: 19 }),
    env(1, 0, 10, 10, 7),
    vibrato(5, 20, 0.45),
  ),
  // A soft triangle with a slow attack, as a flute
  program(
    'Lead',
    'Triangle Flute',
    -0.5,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 4, 8, 13, 6),
    vibrato(5.2, 24, 0.25),
    table('Octave blip'),
    { octave: 1 },
  ),
  // The combined triangle and pulse of the chip: thin and nasal, and unlike either of the two
  program(
    'Lead',
    'Hollow Lead',
    -3,
    osc(1, TRI_PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 9, 12, 5),
    pwm(0.6, 0.5),
    vibrato(6, 20, 0.3),
    MOS8580,
  ),
  // The pitch leaps an octave up and back on every other frame
  program(
    'Lead',
    'Octave Lead',
    -3,
    osc(1, PULSE, { pw: 0.4, filter: false }),
    env(1, 0, 9, 10, 5),
    table('Octaves', 2),
    pwm(0.5, 0.4),
  ),
  // A saw that slides from note to note, with the filter following the keys
  program(
    'Lead',
    'Glide Lead',
    -2.5,
    osc(1, SAW),
    osc(2, SAW, { fine: -8 }),
    envs(0, 9, 12, 5),
    filter(FILTER.lp, 1000, 6, 0.8),
    filterEnv(350, 0, 0.3, 0.4),
    glide(0.12),
    vibrato(5.5, 20, 0.5),
    { mode: MODE.legato },
  ),
  // The band-pass swept by the LFO in time with the song
  program(
    'Lead',
    'Wah Lead',
    -2.5,
    osc(1, SAW),
    osc(2, PULSE, { tune: -12, pw: 0.3 }),
    envs(0, 9, 12, 5),
    filter(FILTER.bp, 900, 12),
    lfo(LFO.triangle, '1/4', { cutoff: 220 }),
  ),
  // Three saws that swell in, with a wide vibrato that comes late
  program(
    'Lead',
    'Lazy Lead',
    -3.5,
    osc(1, SAW),
    osc(2, SAW, { fine: 10 }),
    osc(3, SAW, { tune: -12, fine: -7 }),
    envs(8, 9, 13, 8),
    filter(FILTER.lp, 1000, 4, 0.5),
    vibrato(4.5, 45, 0.6),
    glide(0.2),
    { mode: MODE.legato },
  ),

  // The bass of the old chip: a saw through its low-pass, which the envelope opens on every note
  program(
    'Bass',
    'Filter Bass',
    0.5,
    osc(1, SAW),
    env(1, 0, 8, 9, 3),
    filter(FILTER.lp, 620, 13),
    filterEnv(420, 0, 0.16, 0.1),
  ),
  // A narrow pulse with an octave leap on its first frame
  program(
    'Bass',
    'Pulse Bass',
    -3,
    osc(1, PULSE, { pw: 0.22, filter: false }),
    env(1, 0, 8, 8, 3),
    table('Octave blip'),
    pwm(1.2, 0.2),
  ),
  // A frame of noise before the tone, as a pick on the string
  program(
    'Bass',
    'Click Bass',
    -3,
    osc(1, PULSE, { pw: 0.35 }),
    osc(2, TRIANGLE, { tune: -12, filter: false }),
    envs(0, 8, 7, 3),
    filter(FILTER.lp, 800, 6),
    filterEnv(300, 0, 0.12),
    table('Noise click'),
  ),
  // A plain triangle, for the bottom of the mix
  program('Bass', 'Triangle Sub', -2, osc(1, TRIANGLE, { filter: false }), env(1, 0, 9, 13, 4), {
    hardRestart: 0,
  }),
  // A saw through the stronger resonance of the new chip, with slides between overlapping notes
  program(
    'Bass',
    'Acid Bass',
    -5.5,
    osc(1, SAW),
    env(1, 0, 8, 10, 2),
    filter(FILTER.lp, 60, 14),
    filterEnv(520, 0, 0.14),
    glide(0.05),
    { mode: MODE.legato, hardRestart: 0 },
    MOS8580,
  ),
  // Saw and pulse an octave apart, driven hard into the filter of the old chip
  program(
    'Bass',
    'Buzz Bass',
    -4.5,
    osc(1, SAW),
    osc(2, PULSE, { tune: -12, pw: 0.3 }),
    osc(3, SAW, { fine: 11 }),
    envs(0, 9, 10, 3),
    filter(FILTER.lp, 700, 10),
    filterEnv(250, 0, 0.3, 0.3),
  ),
  // A very narrow pulse that starts as a saw
  program(
    'Bass',
    'Hard Bass',
    -6,
    osc(1, PULSE, { pw: 0.1, filter: false }),
    osc(2, PULSE, { tune: 12, pw: 0.16, filter: false }),
    env(1, 0, 8, 9, 2),
    env(2, 0, 6, 3, 2),
    table('Saw start'),
  ),
  // The pitch drops into the note from a fifth above
  program(
    'Bass',
    'Rubber Bass',
    -4,
    osc(1, TRI_PULSE, { pw: 0.45 }),
    osc(2, TRIANGLE, { tune: -12, filter: false }),
    envs(0, 8, 8, 4),
    filter(FILTER.lp, 1000, 5),
    pitch(7, 0.06),
    MOS8580,
  ),
  // The LFO opens and closes the low-pass on every eighth note
  program(
    'Bass',
    'Wobble Bass',
    -11.5,
    osc(1, SAW),
    osc(2, PULSE, { tune: -12, pw: 0.4 }),
    envs(0, 9, 13, 3),
    filter(FILTER.lp, 240, 12),
    lfo(LFO.triangle, '1/8', { cutoff: 200 }),
    MOS8580,
  ),

  // A chord on three voices cannot spare any, so its notes take turns on one, a frame each
  program(
    'Arp',
    'Chord Arp',
    -3.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 9, 11, 6),
    pwm(0.5, 0.5),
    arp(MODE.arpUp, 1),
  ),
  // The same slower, so that the notes are heard apart
  program(
    'Arp',
    'Slow Chord',
    -7.5,
    osc(1, TRIANGLE, { filter: false }),
    osc(2, PULSE, { tune: 12, pw: 0.3, filter: false }),
    env(1, 0, 9, 12, 7),
    env(2, 0, 8, 6, 7),
    arp(MODE.arpUp, 3),
  ),
  // Up and down over two octaves, through the low-pass
  program(
    'Arp',
    'Ladder Chord',
    0.5,
    osc(1, SAW),
    env(1, 0, 9, 11, 6),
    filter(FILTER.lp, 1000, 8),
    filterEnv(350, 0, 0.8, 0.3),
    arp(MODE.arpUpDown, 2, 2),
  ),
  // Every chord rings out as a falling arpeggio
  program(
    'Arp',
    'Arp Pluck',
    -3.5,
    osc(1, PULSE, { pw: 0.3, filter: false }),
    env(1, 0, 9, 0, 9),
    pwm(2, 0.3),
    arp(MODE.arpDown, 2, 2),
  ),
  // Two pulses an octave apart whose widths sweep against each other
  program(
    'Arp',
    'Wide Chord',
    -9.5,
    osc(1, PULSE, { pw: 0.4, filter: false }),
    osc(2, PULSE, { tune: 12, fine: 8, pw: 0.6, filter: false }),
    envs(1, 9, 11, 7),
    pwm(0.35, 0.7),
    arp(MODE.arpUp, 2),
  ),
  // One key plays a major chord from the wave table
  program(
    'Arp',
    'Major Shimmer',
    -3.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 9, 11, 6),
    table('Major'),
    pwm(0.6, 0.5),
  ),
  program(
    'Arp',
    'Minor Shimmer',
    -3,
    osc(1, PULSE, { pw: 0.35, filter: false }),
    env(1, 0, 9, 11, 6),
    table('Minor'),
    pwm(0.4, 0.4),
  ),
  program(
    'Arp',
    'Seventh Shimmer',
    1.5,
    osc(1, SAW),
    env(1, 0, 9, 11, 6),
    filter(FILTER.lp, 1040, 6),
    table('Seventh', 2),
  ),
  // The octave leap on every frame, which turns one pulse into a bubbling pair
  program(
    'Arp',
    'Octave Bubble',
    -3.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 8, 6, 6),
    table('Octaves'),
  ),
  program(
    'Arp',
    'Fifth Bubble',
    -3,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 0, 9, 9, 7),
    table('Fifths', 2),
    { octave: 1 },
  ),

  // Three notes at once, a voice each, with the sound of oscillator 1
  program(
    'Keys',
    'Pulse Pluck',
    -3.5,
    osc(1, PULSE, { pw: 0.3, filter: false }),
    env(1, 0, 9, 0, 9),
    pwm(1.5, 0.25),
    { mode: MODE.poly },
  ),
  // A very narrow pulse through the high-pass
  program(
    'Keys',
    'Clav',
    -3,
    osc(1, PULSE, { pw: 0.08 }),
    env(1, 0, 8, 0, 6),
    filter(FILTER.hp, 500, 8),
    { mode: MODE.poly },
    MOS8580,
  ),
  // Saw and pulse combined, bright and short as a plucked string
  program(
    'Keys',
    'Harpsichord',
    -3.5,
    osc(1, SAW_PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 9, 0, 8),
    table('Octave blip'),
    { mode: MODE.poly },
    MOS8580,
  ),
  // The partials of ring modulation are not harmonics, which is what a bell needs
  program(
    'Keys',
    'Ring Bell',
    -3,
    osc(1, TRIANGLE, { ring: true, filter: false }),
    osc(3, OFF, { tune: 17, fine: 20 }),
    env(1, 0, 11, 0, 11),
    { octave: 1 },
  ),
  // A short triangle with a fifth on its first frame
  program(
    'Keys',
    'Marimba',
    -2.5,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 0, 7, 0, 7),
    table('Fifth blip'),
    { mode: MODE.poly },
  ),
  program(
    'Keys',
    'Soft Keys',
    -2,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 1, 10, 5, 8),
    vibrato(5, 10, 0.6),
    { mode: MODE.poly },
  ),
  // Triangle and pulse combined and held at full level
  program(
    'Keys',
    'Chip Organ',
    -3,
    osc(1, TRI_PULSE, { pw: 0.55, filter: false }),
    env(1, 0, 6, 14, 3),
    vibrato(6.5, 9),
    { mode: MODE.poly, hardRestart: 0 },
    MOS8580,
  ),

  // Three notes of one pulse each, whose widths sweep slowly
  program(
    'Pad',
    'PWM Strings',
    -4.5,
    osc(1, PULSE, { pw: 0.5 }),
    env(1, 9, 10, 12, 10),
    filter(FILTER.lp, 1300, 3),
    pwm(0.7, 0.8),
    vibrato(5, 10, 0.8),
    { mode: MODE.poly, hardRestart: 0 },
    MOS8580,
  ),
  // All three oscillators on one note, a few cents apart
  program(
    'Pad',
    'Fat Strings',
    -4,
    osc(1, PULSE, { pw: 0.5 }),
    osc(2, PULSE, { fine: 9, pw: 0.4 }),
    osc(3, SAW, { fine: -9 }),
    envs(9, 10, 12, 10),
    filter(FILTER.lp, 1050, 4, 0.4),
    pwm(0.55, 0.7),
    { mode: MODE.legato, hardRestart: 0 },
  ),
  program(
    'Pad',
    'Glass Pad',
    0.5,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 10, 10, 12, 11),
    vibrato(4.5, 14, 0.9),
    { mode: MODE.poly, hardRestart: 0, octave: 1 },
  ),
  // The notch moves through the saws with the LFO
  program(
    'Pad',
    'Notch Pad',
    -5.5,
    osc(1, SAW),
    osc(2, SAW, { fine: 11 }),
    osc(3, PULSE, { tune: -12, pw: 0.45 }),
    envs(9, 10, 12, 10),
    filter(FILTER.notch, 950, 6),
    lfo(LFO.triangle, 0.12, { cutoff: 160 }),
    pwm(0.4, 0.5),
    { mode: MODE.legato, hardRestart: 0 },
  ),
  // The low-pass of the old chip opens over two seconds
  program(
    'Pad',
    'Sweep Pad',
    -4.5,
    osc(1, SAW),
    osc(2, PULSE, { fine: 8, pw: 0.35 }),
    osc(3, SAW, { tune: 12, fine: -6 }),
    envs(8, 10, 13, 10),
    filter(FILTER.lp, 560, 11),
    filterEnv(520, 2, 3, 0.5),
    { mode: MODE.legato, hardRestart: 0 },
  ),

  // Drums from the wave table: noise for the stick, then a tone that falls
  program(
    'Drums',
    'Kick',
    -2.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 6, 0, 6),
    table('Kick'),
    { octave: -2, velocity: 0.7 },
  ),
  program(
    'Drums',
    'Snare',
    -2.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 7, 0, 7),
    table('Snare'),
    { velocity: 0.7 },
  ),
  program(
    'Drums',
    'Tom',
    -3,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 0, 8, 0, 8),
    table('Tom', 2),
    { octave: -1, velocity: 0.7 },
  ),
  program(
    'Drums',
    'Hi-hat',
    5.5,
    osc(1, NOISE, { tune: 24 }),
    env(1, 0, 3, 0, 3),
    filter(FILTER.hp, 1200, 0),
    { octave: 2, velocity: 0.8 },
    MOS8580,
  ),
  program(
    'Drums',
    'Open Hat',
    2.5,
    osc(1, NOISE, { tune: 24 }),
    env(1, 0, 9, 0, 8),
    filter(FILTER.hp, 1300, 4),
    { octave: 2, velocity: 0.8 },
    MOS8580,
  ),
  // Two pulses a little less than a fifth apart
  program(
    'Drums',
    'Cowbell',
    -0.5,
    osc(1, PULSE, { pw: 0.5 }),
    osc(2, PULSE, { tune: 7, fine: -40, pw: 0.5 }),
    envs(0, 7, 0, 7),
    filter(FILTER.bp, 1150, 6),
    { octave: 1, velocity: 0.7 },
  ),

  // The pitch falls three octaves in a quarter of a second
  program(
    'FX',
    'Laser',
    -3.5,
    osc(1, PULSE, { pw: 0.3, filter: false }),
    env(1, 0, 8, 0, 8),
    pitch(36, 0.25),
    { octave: 1 },
  ),
  program(
    'FX',
    'Falling Bomb',
    -2.5,
    osc(1, TRIANGLE, { filter: false }),
    env(1, 0, 12, 0, 10),
    pitch(40, 2.4),
    vibrato(9, 40),
  ),
  // Noise that falls in pitch as it fades, through the low-pass
  program(
    'FX',
    'Explosion',
    4.5,
    osc(1, NOISE),
    env(1, 0, 12, 0, 11),
    filter(FILTER.lp, 1100, 4),
    filterEnv(-500, 0, 1.5),
    pitch(30, 1.2),
  ),
  // Two notes a fourth apart, as when a coin is picked up
  program(
    'FX',
    'Pickup',
    -3.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 9, 0, 9),
    table('Sus 4', 3),
    { octave: 2 },
  ),
  program(
    'FX',
    'Siren',
    -2,
    osc(1, PULSE, { pw: 0.4, filter: false }),
    env(1, 2, 9, 13, 6),
    lfo(LFO.triangle, 0.6, { pitch: 7 }),
    { hardRestart: 0 },
  ),
  program(
    'FX',
    'Alarm',
    -3.5,
    osc(1, SAW, { filter: false }),
    env(1, 0, 9, 13, 3),
    lfo(LFO.square, 5, { pitch: 5 }),
    { hardRestart: 0, octave: 1 },
  ),
  // A new random pitch a dozen times a second
  program(
    'FX',
    'Mainframe',
    -3.5,
    osc(1, PULSE, { pw: 0.5, filter: false }),
    env(1, 0, 6, 10, 2),
    lfo(LFO.random, 12, { pitch: 14 }),
    { hardRestart: 0, octave: 1 },
  ),
  // Noise through a band-pass that wanders
  program(
    'FX',
    'Wind',
    2.5,
    osc(1, NOISE, { tune: 12 }),
    env(1, 11, 10, 12, 11),
    filter(FILTER.bp, 1000, 13),
    lfo(LFO.random, 0.7, { cutoff: 120 }),
    { hardRestart: 0, octave: 1 },
  ),
];
