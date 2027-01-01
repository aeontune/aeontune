import type { EngineProgram } from '../engine.js';
import { attackPosition, cutoffPosition, decayPosition, lfoPosition } from './params.js';

/*
 * The programs are written in the units of the panel: seconds, hertz and switch positions by
 * name. `level` trims each one so that a single note at full velocity peaks near -12 dBFS.
 */

const SUPER = 0;
const SAW = 1;
const PULSE = 2;
const TRIANGLE = 3;
const OSC2 = { saw: 0, pulse: 1, triangle: 2 };
const MOD = { ring: 1, sync: 2 };
const FILTER = { lp24: 0, lp12: 1, bp: 2, hp: 3 };
const LFO = { triangle: 0, sine: 1, saw: 2, square: 3, random: 4 };
const SYNC = {
  '1/1': 1,
  '1/2': 2,
  '1/4': 3,
  '1/8': 4,
  '1/8T': 5,
  '1/16': 6,
  '1/16T': 7,
  '1/32': 8,
};
const ARP = { up: 1, down: 2, 'up-down': 3, random: 4 };
const RATE = { '1/4': 0, '1/8': 1, '1/8T': 2, '1/16': 3, '1/16T': 4, '1/32': 5 };
const TIME = { '1/16': 0, '1/8T': 1, '1/8': 2, '1/8D': 3, '1/4': 4 };
const MODE = { poly: 0, mono: 1, legato: 2 };

type Values = Record<string, number>;

const filter = (type: number, hz: number, resonance: number, depth: number, key = 0.3): Values => ({
  filterType: type,
  cutoff: cutoffPosition(hz),
  resonance,
  envDepth: depth,
  keyFollow: key,
});
const filterEnv = (attack: number, decay: number, sustain: number, release: number): Values => ({
  fAttack: attackPosition(attack),
  fDecay: decayPosition(decay),
  fSustain: sustain,
  fRelease: decayPosition(release),
});
const ampEnv = (attack: number, decay: number, sustain: number, release: number): Values => ({
  aAttack: attackPosition(attack),
  aDecay: decayPosition(decay),
  aSustain: sustain,
  aRelease: decayPosition(release),
});
const arp = (
  mode: keyof typeof ARP,
  rate: keyof typeof RATE,
  octaves: number,
  gate: number,
): Values => ({ arpMode: ARP[mode], arpRate: RATE[rate], arpOctaves: octaves, arpGate: gate });
const delay = (time: keyof typeof TIME, feedback: number, mix: number): Values => ({
  delayTime: TIME[time],
  delayFeedback: feedback,
  delayMix: mix,
});
const superSaw = (detune: number, mix: number, spread: number): Values => ({
  osc1Wave: SUPER,
  detune,
  superMix: mix,
  spread,
});
const osc2 = (wave: number, semitones: number, cents: number, balance: number): Values => ({
  osc2Wave: wave,
  osc2Semi: semitones,
  osc2Fine: cents,
  balance,
});
const lfo = (wave: number, hz: number, to: Values): Values => ({
  lfoWave: wave,
  lfoRate: lfoPosition(hz),
  ...to,
});

/** The IDs of programs whose names have changed. Songs save the ID, so it stays. */
const SAVED_IDS: Readonly<Record<string, string>> = { 'Northern Lead': 'north-lead' };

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

export const OTAVA_PROGRAMS: readonly EngineProgram[] = [
  // The signature sound: a short, bright pluck of the seven saws with dotted echoes
  program(
    'Arp',
    'Plough Pluck',
    0.5,
    superSaw(0.42, 0.8, 0.7),
    filter(FILTER.lp24, 500, 0.22, 0.5, 0.45),
    filterEnv(0.001, 0.16, 0.12, 0.2),
    ampEnv(0.001, 0.35, 0.25, 0.22),
    { velCutoff: 0.3, velLevel: 0.5, chorus: 0.3 },
    delay('1/8D', 0.45, 0.28),
    arp('up', '1/16', 2, 55),
  ),
  // Wide open saws chopped short by the gate
  program(
    'Arp',
    'Gate Runner',
    -3.5,
    superSaw(0.55, 0.9, 1),
    filter(FILTER.lp12, 6000, 0.1, 0.1),
    filterEnv(0.001, 0.3, 0.6, 0.05),
    ampEnv(0.002, 0.3, 1, 0.03),
    { chorus: 0.45 },
    delay('1/8', 0.3, 0.15),
    arp('up-down', '1/16', 1, 40),
  ),
  // A square wave, hollow like a clarinet
  program(
    'Arp',
    'Hollow Step',
    -1.5,
    { osc1Wave: PULSE, pulseWidth: 0.5 },
    filter(FILTER.lp12, 1400, 0.3, 0.3),
    filterEnv(0.001, 0.22, 0.2, 0.2),
    ampEnv(0.001, 0.3, 0.4, 0.15),
    { chorus: 0.15 },
    delay('1/8D', 0.4, 0.25),
    arp('down', '1/8', 2, 65),
  ),
  // Ring modulation between two triangles gives partials that are not harmonics
  program(
    'Arp',
    'Glass Bell',
    0,
    { osc1Wave: TRIANGLE, osc2Mod: MOD.ring, octave: 1 },
    osc2(OSC2.triangle, 14, 0, 0.55),
    filter(FILTER.lp12, 5000, 0.05, 0.25, 0.5),
    filterEnv(0.001, 0.5, 0, 0.6),
    ampEnv(0.001, 1.1, 0, 0.9),
    { velLevel: 0.6, chorus: 0.2 },
    delay('1/8D', 0.5, 0.3),
    arp('up', '1/8', 2, 50),
  ),
  program(
    'Arp',
    'Soft Lantern',
    -1,
    { osc1Wave: TRIANGLE },
    osc2(OSC2.saw, 0, 7, 0.35),
    filter(FILTER.lp24, 700, 0.1, 0.2, 0.5),
    filterEnv(0.02, 0.4, 0.3, 0.4),
    ampEnv(0.012, 0.6, 0.5, 0.4),
    { chorus: 0.4 },
    delay('1/4', 0.35, 0.22),
    arp('up-down', '1/8T', 2, 80),
  ),
  // The Bright arp of the first sound set: one open saw that runs up the chord in sixteenths
  program(
    'Arp',
    'Bright Arp',
    0,
    { osc1Wave: SAW },
    filter(FILTER.lp12, 2300, 0.05, 0.3, 0.3),
    filterEnv(0.001, 0.25, 0, 0.2),
    ampEnv(0.002, 0.4, 0.6, 0.12),
    { velLevel: 0.4 },
    arp('up', '1/16', 1, 65),
  ),
  // One saw and a sub that climb three octaves
  program(
    'Arp',
    'Octave Hopper',
    -4,
    { osc1Wave: SAW, sub: 0.5 },
    filter(FILTER.lp24, 900, 0.3, 0.45),
    filterEnv(0.001, 0.12, 0.1, 0.12),
    ampEnv(0.001, 0.2, 0.5, 0.08),
    { chorus: 0.1 },
    delay('1/16', 0.3, 0.18),
    arp('up', '1/16', 3, 45),
  ),
  // Thirty-second notes of a narrow pulse in a random order
  program(
    'Arp',
    'Blip Stream',
    -0.5,
    { osc1Wave: PULSE, pulseWidth: 0.25, octave: 1 },
    filter(FILTER.lp12, 2500, 0.35, 0.3, 0.6),
    filterEnv(0.001, 0.04, 0, 0.04),
    ampEnv(0.001, 0.05, 0, 0.04),
    delay('1/8D', 0.4, 0.25),
    arp('random', '1/32', 2, 40),
  ),
  // A dark bass line an octave down, one note at a time
  program(
    'Arp',
    'Night Runner',
    -5,
    { osc1Wave: SAW, sub: 0.6, octave: -1, voiceMode: MODE.mono },
    filter(FILTER.lp24, 180, 0.35, 0.42, 0.2),
    filterEnv(0.001, 0.14, 0.05, 0.1),
    ampEnv(0.001, 0.25, 0.6, 0.06),
    arp('up', '1/16', 1, 70),
  ),
  // Oscillator 2 restarts with oscillator 1, which gives a hard, vocal edge
  program(
    'Arp',
    'Sync Sparks',
    0,
    { osc1Wave: SAW, osc2Mod: MOD.sync },
    osc2(OSC2.saw, 19, 0, 0.8),
    filter(FILTER.lp12, 4000, 0.2, 0.35),
    filterEnv(0.001, 0.18, 0.15, 0.15),
    ampEnv(0.001, 0.22, 0.3, 0.12),
    { chorus: 0.2 },
    delay('1/8', 0.4, 0.22),
    arp('up', '1/16T', 2, 55),
  ),
  program(
    'Arp',
    'Rubber Square',
    -3.5,
    { osc1Wave: PULSE, pulseWidth: 0.5 },
    lfo(LFO.triangle, 0.8, { lfoPw: 0.6 }),
    filter(FILTER.lp24, 600, 0.45, 0.4),
    filterEnv(0.001, 0.2, 0.2, 0.15),
    ampEnv(0.001, 0.3, 0.7, 0.1),
    delay('1/16', 0.3, 0.12),
    arp('up-down', '1/16', 1, 85),
  ),
  // A saw through a filter that almost whistles
  program(
    'Arp',
    'Acid Thread',
    -2.5,
    { osc1Wave: SAW, voiceMode: MODE.mono },
    filter(FILTER.lp24, 300, 0.78, 0.55, 0.1),
    filterEnv(0.001, 0.13, 0.05, 0.1),
    ampEnv(0.001, 0.2, 0.8, 0.05),
    delay('1/8D', 0.35, 0.15),
    arp('up', '1/16', 2, 75),
  ),
  // The seven saws with a fifth on top, falling
  program(
    'Arp',
    'Fifth Cascade',
    -0.5,
    superSaw(0.35, 0.7, 0.6),
    osc2(OSC2.saw, 7, 0, 0.4),
    filter(FILTER.lp24, 800, 0.2, 0.45),
    filterEnv(0.001, 0.2, 0.15, 0.2),
    ampEnv(0.001, 0.3, 0.3, 0.25),
    { chorus: 0.3 },
    delay('1/8', 0.55, 0.3),
    arp('down', '1/16', 2, 60),
  ),
  // Thin high-passed ticks scattered over three octaves
  program(
    'Arp',
    'Tin Rain',
    -2.5,
    { osc1Wave: PULSE, pulseWidth: 0.12, octave: 1 },
    filter(FILTER.hp, 1800, 0.3, 0),
    ampEnv(0.001, 0.07, 0, 0.07),
    { chorus: 0.2 },
    delay('1/8T', 0.5, 0.3),
    arp('random', '1/16', 3, 30),
  ),
  // Slow notes that run into each other like a pad
  program(
    'Arp',
    'Slow Tide',
    -2.5,
    superSaw(0.5, 0.85, 0.9),
    filter(FILTER.lp24, 1000, 0.1, 0.25),
    filterEnv(0.08, 0.8, 0.5, 0.8),
    ampEnv(0.03, 0.8, 0.8, 0.7),
    { chorus: 0.5 },
    delay('1/4', 0.45, 0.3),
    arp('up-down', '1/8', 2, 100),
  ),
  program(
    'Arp',
    'Triplet Chimes',
    -0.5,
    { osc1Wave: TRIANGLE, octave: 1 },
    osc2(OSC2.triangle, 12, 4, 0.4),
    filter(FILTER.lp12, 3000, 0.1, 0.2, 0.5),
    filterEnv(0.001, 0.3, 0, 0.4),
    ampEnv(0.001, 0.6, 0, 0.5),
    { velLevel: 0.6, chorus: 0.25 },
    delay('1/8D', 0.5, 0.32),
    arp('random', '1/8T', 2, 60),
  ),
  // The LFO opens and closes the filter once a beat under the steps
  program(
    'Arp',
    'Wobble Steps',
    -4,
    { osc1Wave: SAW, lfoSync: SYNC['1/4'] },
    osc2(OSC2.saw, 0, -9, 0.5),
    lfo(LFO.triangle, 2, { lfoFilter: 0.45 }),
    filter(FILTER.lp24, 700, 0.4, 0.1),
    ampEnv(0.001, 0.2, 0.9, 0.06),
    delay('1/16', 0.3, 0.12),
    arp('up', '1/16', 1, 90),
  ),

  program(
    'Lead',
    'Northern Lead',
    -2,
    superSaw(0.4, 0.7, 0.5),
    { voiceMode: MODE.legato, glide: 0.45, chorus: 0.25 },
    lfo(LFO.sine, 5.5, { lfoPitch: 0.11 }),
    filter(FILTER.lp24, 2200, 0.15, 0.25, 0.5),
    filterEnv(0.002, 0.4, 0.5, 0.3),
    ampEnv(0.003, 0.4, 0.85, 0.25),
    delay('1/8D', 0.45, 0.25),
  ),
  program(
    'Lead',
    'Sync Blade',
    -2,
    { osc1Wave: SAW, osc2Mod: MOD.sync, voiceMode: MODE.legato, glide: 0.5, chorus: 0.15 },
    osc2(OSC2.saw, 17, 0, 0.85),
    lfo(LFO.sine, 5.2, { lfoPitch: 0.1 }),
    filter(FILTER.lp12, 5000, 0.15, 0.2, 0.5),
    filterEnv(0.002, 0.5, 0.6, 0.3),
    ampEnv(0.002, 0.3, 0.9, 0.2),
    delay('1/8D', 0.4, 0.22),
  ),
  program(
    'Lead',
    'Square One',
    -3.5,
    { osc1Wave: PULSE, pulseWidth: 0.5, voiceMode: MODE.mono, glide: 0.4 },
    osc2(OSC2.pulse, -12, 0, 0.3),
    lfo(LFO.triangle, 5, { lfoPitch: 0.1 }),
    filter(FILTER.lp24, 1800, 0.25, 0.3, 0.5),
    filterEnv(0.002, 0.3, 0.5, 0.25),
    ampEnv(0.002, 0.3, 0.9, 0.15),
    delay('1/8', 0.4, 0.2),
  ),
  program(
    'Lead',
    'Soft Whistle',
    2,
    { osc1Wave: TRIANGLE, voiceMode: MODE.legato, glide: 0.5, chorus: 0.2 },
    lfo(LFO.sine, 5, { lfoPitch: 0.13 }),
    filter(FILTER.lp12, 2500, 0.1, 0.1, 0.6),
    ampEnv(0.03, 0.3, 0.9, 0.3),
    delay('1/4', 0.4, 0.3),
  ),
  program(
    'Lead',
    'Storm Lead',
    -4.5,
    { osc1Wave: PULSE, pulseWidth: 0.5, chorus: 0.5 },
    osc2(OSC2.saw, -12, 8, 0.45),
    lfo(LFO.triangle, 1.2, { lfoPw: 0.7 }),
    filter(FILTER.lp24, 3000, 0.2, 0.2, 0.4),
    filterEnv(0.002, 0.4, 0.6, 0.3),
    ampEnv(0.002, 0.3, 0.9, 0.2),
    delay('1/8D', 0.4, 0.2),
  ),

  program(
    'Pad',
    'Seven Sisters',
    -3,
    superSaw(0.52, 0.9, 1),
    filter(FILTER.lp24, 1600, 0.08, 0.2, 0.4),
    filterEnv(0.6, 1.5, 0.6, 1.5),
    ampEnv(0.35, 1, 0.9, 1.4),
    { chorus: 0.5, velLevel: 0.3 },
    delay('1/4', 0.4, 0.2),
  ),
  program(
    'Pad',
    'Polar Strings',
    -4.5,
    { osc1Wave: PULSE, pulseWidth: 0.5, chorus: 0.65, velLevel: 0.3 },
    osc2(OSC2.pulse, 0, 9, 0.5),
    lfo(LFO.triangle, 0.6, { lfoPw: 0.55 }),
    filter(FILTER.lp12, 2400, 0.05, 0.1, 0.4),
    filterEnv(0.3, 1, 0.7, 1),
    ampEnv(0.25, 0.8, 0.85, 0.9),
  ),
  program(
    'Pad',
    'Dark Hall',
    -5.5,
    { osc1Wave: SAW, sub: 0.25, chorus: 0.5, velLevel: 0.3 },
    osc2(OSC2.saw, 0, -11, 0.5),
    lfo(LFO.sine, 0.15, { lfoFilter: 0.15 }),
    filter(FILTER.lp24, 350, 0.2, 0.15),
    filterEnv(1.2, 2, 0.5, 2),
    ampEnv(0.5, 1.5, 0.9, 1.8),
    delay('1/4', 0.45, 0.25),
  ),
  // The band-pass leaves only the breath of the saws
  program(
    'Pad',
    'Glass Pad',
    -2.5,
    superSaw(0.3, 0.6, 0.8),
    { octave: 1, chorus: 0.6, velLevel: 0.3 },
    filter(FILTER.bp, 1800, 0.1, 0.1, 0.6),
    filterEnv(0.5, 1.5, 0.6, 1.5),
    ampEnv(0.4, 1, 0.9, 1.5),
    delay('1/8D', 0.5, 0.3),
  ),
  // The LFO sweeps the filter once a bar
  program(
    'Pad',
    'Tidal Sweep',
    -3,
    superSaw(0.45, 0.85, 0.9),
    { lfoSync: SYNC['1/1'], chorus: 0.4, velLevel: 0.3 },
    lfo(LFO.triangle, 0.5, { lfoFilter: 0.5 }),
    filter(FILTER.lp24, 900, 0.35, 0),
    ampEnv(0.2, 1, 0.9, 1),
    delay('1/4', 0.4, 0.2),
  ),

  // The Warm pad of the first sound set: one saw behind a low filter, with a slow start
  program(
    'Pad',
    'Warm Pad',
    0,
    { osc1Wave: SAW },
    filter(FILTER.lp12, 500, 0.05, 0.3, 0.3),
    filterEnv(0.001, 0.25, 0, 0.3),
    ampEnv(0.08, 1, 1, 0.35),
    { chorus: 0.25, velLevel: 0.3 },
  ),
  program(
    'Bass',
    'Deep Sub',
    -1.5,
    { osc1Wave: TRIANGLE, sub: 0.7, octave: -1, voiceMode: MODE.mono },
    filter(FILTER.lp24, 250, 0.1, 0.15),
    filterEnv(0.001, 0.2, 0.3, 0.1),
    ampEnv(0.002, 0.3, 0.9, 0.08),
  ),
  program(
    'Bass',
    'Rolling Bass',
    -3.5,
    { osc1Wave: SAW, sub: 0.4, octave: -1, voiceMode: MODE.mono },
    filter(FILTER.lp24, 220, 0.3, 0.4, 0.2),
    filterEnv(0.001, 0.15, 0.1, 0.1),
    ampEnv(0.001, 0.25, 0.75, 0.06),
  ),
  program(
    'Bass',
    'Rubber Bass',
    -2.5,
    { osc1Wave: PULSE, pulseWidth: 0.35, octave: -1, voiceMode: MODE.legato, glide: 0.4 },
    filter(FILTER.lp24, 160, 0.6, 0.5, 0.2),
    filterEnv(0.001, 0.2, 0, 0.1),
    ampEnv(0.001, 0.3, 0.6, 0.07),
  ),
  // Two saws that beat against each other
  program(
    'Bass',
    'Growl Bass',
    -2,
    { osc1Wave: SAW, octave: -1, voiceMode: MODE.mono, chorus: 0.2 },
    osc2(OSC2.saw, 0, 14, 0.5),
    lfo(LFO.sine, 0.3, { lfoFilter: 0.1 }),
    filter(FILTER.lp24, 500, 0.15, 0.1, 0.2),
    ampEnv(0.004, 0.3, 0.95, 0.1),
  ),

  program(
    'Stab',
    'Warehouse Stab',
    -0.5,
    superSaw(0.5, 0.85, 0.8),
    filter(FILTER.lp24, 1200, 0.2, 0.45),
    filterEnv(0.001, 0.25, 0.1, 0.2),
    ampEnv(0.001, 0.35, 0, 0.2),
    { chorus: 0.35 },
    delay('1/8D', 0.4, 0.25),
  ),
  program(
    'Stab',
    'Fifth Stab',
    -2.5,
    { osc1Wave: SAW, chorus: 0.3 },
    osc2(OSC2.saw, 7, 0, 0.45),
    filter(FILTER.lp12, 1500, 0.25, 0.4),
    filterEnv(0.001, 0.2, 0.05, 0.2),
    ampEnv(0.001, 0.3, 0, 0.18),
    delay('1/8', 0.35, 0.2),
  ),
  program(
    'Stab',
    'Organ Stab',
    -3,
    { osc1Wave: PULSE, pulseWidth: 0.5, sub: 0.3, chorus: 0.3 },
    osc2(OSC2.triangle, 12, 0, 0.4),
    filter(FILTER.lp12, 3000, 0.05, 0.1),
    ampEnv(0.001, 0.25, 0.5, 0.08),
  ),
  program(
    'Stab',
    'Brass Stab',
    -3,
    { osc1Wave: SAW, chorus: 0.2 },
    osc2(OSC2.saw, 0, 6, 0.5),
    filter(FILTER.lp24, 450, 0.15, 0.45),
    filterEnv(0.03, 0.3, 0.4, 0.2),
    ampEnv(0.01, 0.3, 0.7, 0.15),
    delay('1/8D', 0.35, 0.15),
  ),
];
