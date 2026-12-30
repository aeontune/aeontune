import type { EngineProgram } from '../engine.js';
import {
  ACCENT_DECIBELS,
  cabinetPosition,
  CHORDS,
  drivePosition,
  EFFECT_PLACES,
  flangerPosition,
  glidePosition,
  MUTE_MODES,
  mutePosition,
  tightPosition,
  tonePosition,
  VOICES,
  wahRatePosition,
} from './params.js';

/*
 * The programs are named after their sound and written in hertz, decibels, seconds and the names
 * of the switches. A riff of muted sixteenths and held notes peaks between -7 and -13 dBFS in
 * every one of them, and Volume trims them to the same loudness.
 */

const voices = (name: (typeof VOICES)[number]) => VOICES.indexOf(name);
const chord = (name: (typeof CHORDS)[number]) => CHORDS.indexOf(name);
const mute = (name: (typeof MUTE_MODES)[number]) => MUTE_MODES.indexOf(name);
const place = (name: (typeof EFFECT_PLACES)[number]) => EFFECT_PLACES.indexOf(name);
const accent = (decibels: number) => decibels / ACCENT_DECIBELS;

/**
 * Volume of the programs that need another one than the initial, measured so that the loudest
 * tenth of a second of a riff is as loud in every program.
 */
const VOLUME: Readonly<Record<string, number>> = {
  'machine-chug': 0.78,
  'bright-crunch': 0.8,
  'narrow-band': 0.6,
  'power-fifths': 0.63,
  'heavy-fifths': 0.62,
  'low-fourths': 0.58,
  'octave-riff': 0.6,
  'octave-lead': 0.6,
  'wah-lead': 0.64,
  'open-chords': 0.65,
  'dark-wall': 0.65,
  'jet-wall': 0.63,
  'swirling-drive': 0.64,
  'talking-chords': 0.63,
  'heavy-double': 0.66,
};

const program = (
  id: string,
  name: string,
  category: string,
  values: Record<string, number>,
): EngineProgram => ({
  id,
  name,
  category,
  values: { ...values, ...(VOLUME[id] !== undefined && { volume: VOLUME[id] }) },
});

/** A dark body with a clear pick: little drive, and strings that lose their treble fast */
const DARK = {
  sustain: 0.95,
  damp: 0.75,
  drive: drivePosition(18),
  pick: 0.9,
  voice: 0.2,
  presence: 0.7,
};
/** A saturated amplifier with a brighter cabinet */
const HEAVY = {
  sustain: 0.95,
  damp: 0.45,
  drive: drivePosition(44),
  pick: 0.6,
  tone: tonePosition(9000),
  voice: 0.65,
  presence: 0.7,
  cabinet: cabinetPosition(5600),
};
/** Six strings that ring until the next strum */
const OPEN = {
  voices: voices('Chords'),
  muteMode: mute('Off'),
  sustain: 0.95,
  damp: 0.45,
  pick: 0.5,
  presence: 0.6,
};

export const ILMARINEN_PROGRAMS: readonly EngineProgram[] = [
  // Riffs: one note at a time, and the notes that are shorter than a sixteenth are muted.
  program('tight-riff', 'Tight riff', 'Riff', { ...DARK, width: 0.5 }),
  program('dark-chug', 'Dark chug', 'Riff', {
    ...DARK,
    tone: tonePosition(2800),
    muteTone: 0.3,
    width: 0,
  }),
  program('heavy-double', 'Heavy double', 'Riff', { ...HEAVY, width: 1 }),
  program('machine-chug', 'Machine chug', 'Riff', {
    ...HEAVY,
    muteMode: mute('All'),
    muteTime: mutePosition(0.03),
    muteTone: 0.6,
    tight: tightPosition(260),
    pick: 0.8,
    accent: accent(7),
    width: 0.7,
    loose: 0.1,
  }),
  program('bright-crunch', 'Bright crunch', 'Riff', {
    sustain: 0.85,
    damp: 0.35,
    drive: drivePosition(14),
    pick: 0.8,
    pickTone: 0.8,
    pickPosition: 0.15,
    tone: tonePosition(8000),
    voice: 0.75,
    presence: 0.6,
    cabinet: cabinetPosition(6500),
    velocity: 0.6,
    width: 0.4,
  }),
  program('narrow-band', 'Narrow band', 'Riff', {
    ...DARK,
    drive: drivePosition(34),
    lowCut: 0.9,
    voice: 0.45,
    presence: 1,
    tone: tonePosition(3000),
    cabinet: cabinetPosition(3000),
    width: 0,
  }),

  // Power chords: the Chord switch adds strings above every note.
  program('power-fifths', 'Power fifths', 'Power chord', {
    ...DARK,
    chord: chord('Fifth'),
    drive: drivePosition(26),
    width: 0.5,
  }),
  program('heavy-fifths', 'Heavy fifths', 'Power chord', {
    ...HEAVY,
    chord: chord('Fifth + octave'),
    tight: tightPosition(230),
    width: 1,
    loose: 0.5,
  }),
  program('low-fourths', 'Low fourths', 'Power chord', {
    ...DARK,
    chord: chord('Fourth'),
    drive: drivePosition(30),
    tone: tonePosition(3200),
    tight: tightPosition(240),
    width: 0.6,
  }),
  program('octave-riff', 'Octave riff', 'Power chord', {
    ...HEAVY,
    chord: chord('Octave'),
    drive: drivePosition(36),
    width: 0.8,
  }),

  // Leads: no mutes, notes that hold, and slides for bends.
  program('singing-lead', 'Singing lead', 'Lead', {
    ...HEAVY,
    muteMode: mute('Off'),
    sustain: 1,
    damp: 0.4,
    drive: drivePosition(48),
    pickPosition: 0.6,
    glide: glidePosition(0.08),
    width: 0.3,
    detune: 0.2,
  }),
  program('slow-bends', 'Slow bends', 'Lead', {
    ...DARK,
    muteMode: mute('Off'),
    sustain: 1,
    drive: drivePosition(38),
    tone: tonePosition(5000),
    glide: glidePosition(0.22),
    width: 0.4,
  }),
  program('octave-lead', 'Octave lead', 'Lead', {
    ...HEAVY,
    muteMode: mute('Off'),
    chord: chord('Octave'),
    sustain: 1,
    glide: glidePosition(0.05),
    width: 0.6,
  }),
  program('wah-lead', 'Wah lead', 'Lead', {
    ...HEAVY,
    muteMode: mute('Off'),
    sustain: 1,
    drive: drivePosition(40),
    wah: place('Before drive'),
    wahPedal: 0.25,
    wahEnvelope: 0.8,
    wahPeak: 0.7,
    glide: glidePosition(0.08),
    width: 0.3,
  }),

  // Chords: up to six strings through the one amplifier.
  program('open-chords', 'Open chords', 'Chords', {
    ...OPEN,
    drive: drivePosition(46),
    width: 0.5,
  }),
  program('crunch-chords', 'Crunch chords', 'Chords', {
    ...OPEN,
    drive: drivePosition(16),
    damp: 0.35,
    pick: 0.7,
    tone: tonePosition(7000),
    cabinet: cabinetPosition(6000),
    velocity: 0.6,
    width: 0.6,
  }),
  program('dark-wall', 'Dark wall', 'Chords', {
    ...OPEN,
    drive: drivePosition(52),
    damp: 0.6,
    tone: tonePosition(2600),
    voice: 0.25,
    width: 1,
    loose: 0.6,
  }),

  // Chords through the flanger and the wah, before the drive or after it.
  program('flanger-wall', 'Flanger wall', 'Flanger and wah', {
    ...OPEN,
    drive: drivePosition(46),
    flanger: place('After drive'),
    flangerRate: flangerPosition(3.5),
    flangerDepth: 0.7,
    flangerFeedback: 0.7,
    width: 0.5,
  }),
  program('jet-wall', 'Jet wall', 'Flanger and wah', {
    ...OPEN,
    drive: drivePosition(46),
    flanger: place('After drive'),
    flangerRate: flangerPosition(0.2),
    flangerDepth: 1,
    flangerFeedback: 0.85,
    width: 0.7,
  }),
  program('swirling-drive', 'Swirling drive', 'Flanger and wah', {
    ...OPEN,
    drive: drivePosition(40),
    flanger: place('Before drive'),
    flangerRate: flangerPosition(1.2),
    flangerDepth: 0.8,
    flangerFeedback: 0.5,
    width: 0.5,
  }),
  program('wah-wall', 'Auto-wah wall', 'Flanger and wah', {
    ...OPEN,
    drive: drivePosition(46),
    wah: place('After drive'),
    wahRate: wahRatePosition(4),
    wahSweep: 0.6,
    wahPedal: 0.15,
    wahEnvelope: 0.25,
    width: 0.5,
  }),
  program('talking-chords', 'Talking chords', 'Flanger and wah', {
    ...OPEN,
    drive: drivePosition(42),
    wah: place('Before drive'),
    wahRate: wahRatePosition(2),
    wahSweep: 0.7,
    wahPedal: 0.1,
    wahEnvelope: 0.3,
    wahPeak: 0.75,
    width: 0.5,
  }),
  program('wah-riff', 'Wah riff', 'Flanger and wah', {
    ...DARK,
    drive: drivePosition(30),
    wah: place('Before drive'),
    wahPedal: 0.2,
    wahEnvelope: 0.9,
    wahPeak: 0.7,
    width: 0.4,
  }),
];
