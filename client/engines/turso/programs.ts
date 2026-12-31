import type { EngineProgram } from '../engine.js';
import {
  ATTACKS,
  attackHzPosition,
  attackPosition,
  bodyPosition,
  clickPosition,
  cutoffPosition,
  decayPosition,
  detunePosition,
  DRIVE_DECIBELS,
  DRIVES,
  ENVELOPE_OCTAVES,
  glidePosition,
  LFO_RATES,
  lowCutPosition,
  MUTE_MODES,
  mutePosition,
  releasePosition,
  SECONDS,
  SLOPES,
  SUB_OCTAVES,
  tonePosition,
  WAVES,
  WOBBLE_OCTAVES,
} from './params.js';

/*
 * The programs are named after their sound and written in hertz, octaves, decibels, seconds and
 * the names of the switches.
 */

const at = <T extends string>(options: readonly T[], name: T) => options.indexOf(name);

interface Sound {
  sub?: number;
  subOctave?: (typeof SUB_OCTAVES)[number];
  subWarmth?: number;
  subHold?: number;
  subFeel?: number;
  body?: number;
  wave?: (typeof WAVES)[number];
  shape?: number;
  /** The second oscillator: its level, interval and detune in cents */
  second?: readonly [number, (typeof SECONDS)[number], number];
  lowCut?: number;
  /** The attack layer: its type, level, tone in hertz and length in milliseconds */
  click?: readonly [(typeof ATTACKS)[number], number, number, number];
  /** Corner in hertz */
  cutoff?: number;
  resonance?: number;
  /** Octaves and seconds of the filter envelope */
  sweep?: readonly [number, number];
  track?: number;
  slope?: (typeof SLOPES)[number];
  /** Decibels and type of the drive, and its tone in hertz */
  drive?: readonly [number, (typeof DRIVES)[number], number?];
  velocityTone?: number;
  velocityLevel?: number;
  ghost?: number;
  accent?: number;
  buildUp?: number;
  mute?: readonly [(typeof MUTE_MODES)[number], number];
  /** Seconds */
  glide?: number;
  /** Attack in seconds, decay in seconds, sustain and release in seconds */
  envelope?: readonly [number, number, number, number];
  wobble?: readonly [number, string];
  width?: number;
  volume?: number;
}

const program = (id: string, name: string, category: string, sound: Sound): EngineProgram => {
  const { second, click, sweep, drive, mute, envelope, wobble } = sound;
  const values: Record<string, number | undefined> = {
    sub: sound.sub,
    subOctave: sound.subOctave && at(SUB_OCTAVES, sound.subOctave),
    subWarmth: sound.subWarmth,
    subHold: sound.subHold,
    subFeel: sound.subFeel,
    body: sound.body,
    wave: sound.wave && at(WAVES, sound.wave),
    shape: sound.shape,
    second: second?.[0],
    interval: second && at(SECONDS, second[1]),
    detune: second && detunePosition(second[2]),
    lowCut: sound.lowCut && lowCutPosition(sound.lowCut),
    clickType: click && at(ATTACKS, click[0]),
    click: click?.[1],
    clickTone: click && attackHzPosition(click[2]),
    clickLength: click && clickPosition(click[3] / 1000),
    cutoff: sound.cutoff && cutoffPosition(sound.cutoff),
    resonance: sound.resonance,
    envMod: sweep && sweep[0] / ENVELOPE_OCTAVES,
    decay: sweep && decayPosition(sweep[1]),
    track: sound.track,
    slope: sound.slope && at(SLOPES, sound.slope),
    drive: drive && drive[0] / DRIVE_DECIBELS,
    driveType: drive && at(DRIVES, drive[1]),
    tone: drive?.[2] && tonePosition(drive[2]),
    velocityTone: sound.velocityTone,
    velocityLevel: sound.velocityLevel,
    ghost: sound.ghost,
    accent: sound.accent,
    buildUp: sound.buildUp,
    muteMode: mute && at(MUTE_MODES, mute[0]),
    muteTime: mute && mutePosition(mute[1]),
    glide: sound.glide && glidePosition(sound.glide),
    attack: envelope && attackPosition(envelope[0]),
    bodyDecay: envelope && bodyPosition(envelope[1]),
    sustain: envelope?.[2],
    release: envelope && releasePosition(envelope[3]),
    wobble: wobble && wobble[0] / WOBBLE_OCTAVES,
    wobbleRate: wobble && at(LFO_RATES, wobble[1]),
    width: sound.width,
    volume: sound.volume,
  };
  return {
    id,
    name,
    category,
    values: Object.fromEntries(
      Object.entries(values).filter((entry): entry is [string, number] => entry[1] !== undefined),
    ),
  };
};

export const TURSO_PROGRAMS: readonly EngineProgram[] = [
  program('rolling-tide', 'Rolling tide', 'Rolling', {
    cutoff: 330,
    resonance: 0.3,
    sweep: [2.4, 0.13],
    click: ['Knock', 0.3, 700, 9],
    drive: [8, 'Warm'],
    envelope: [0.001, 0.35, 0.35, 0.03],
    velocityTone: 0.6,
    volume: 0.68,
  }),
  program('undertow', 'Undertow', 'Rolling', {
    wave: 'Pulse',
    shape: 0.2,
    cutoff: 260,
    resonance: 0.45,
    sweep: [3, 0.1],
    click: ['Pick', 0.3, 2400, 6],
    drive: [10, 'Warm'],
    envelope: [0.001, 0.25, 0.25, 0.025],
    velocityTone: 0.7,
    accent: 0.7,
    volume: 0.64,
  }),
  program('long-swell', 'Long swell', 'Rolling', {
    second: [0.8, 'Unison', 9],
    cutoff: 380,
    resonance: 0.2,
    sweep: [1.8, 0.3],
    click: ['Knock', 0.15, 500, 10],
    drive: [6, 'Warm'],
    envelope: [0.002, 0.9, 0.7, 0.06],
    width: 0.35,
    volume: 0.63,
  }),
  program('acid-current', 'Acid current', 'Rolling', {
    sub: 0.55,
    cutoff: 300,
    resonance: 0.72,
    sweep: [3, 0.18],
    click: ['Knock', 0.1, 900, 6],
    drive: [14, 'Warm'],
    envelope: [0.001, 1.2, 0.5, 0.015],
    velocityTone: 0.45,
    accent: 0.85,
    buildUp: 0.9,
    lowCut: 90,
    volume: 0.73,
  }),
  program('offbeat-buoy', 'Offbeat buoy', 'Offbeat', {
    subOctave: 'Steady',
    second: [0.7, 'Unison', 7],
    cutoff: 520,
    resonance: 0.25,
    sweep: [2.2, 0.12],
    click: ['Knock', 0.35, 900, 8],
    drive: [6, 'Warm'],
    envelope: [0.001, 0.3, 0.4, 0.04],
    volume: 0.68,
  }),
  program('wooden-pier', 'Wooden pier', 'Offbeat', {
    wave: 'FM',
    shape: 0.42,
    cutoff: 2600,
    resonance: 0.05,
    sweep: [1, 0.08],
    click: ['Knock', 0.4, 380, 14],
    drive: [3, 'Warm'],
    envelope: [0.001, 0.22, 0.1, 0.03],
    velocityTone: 0.8,
    volume: 0.68,
  }),
  program('octave-gull', 'Octave gull', 'Offbeat', {
    subOctave: 'Steady',
    wave: 'Pulse',
    shape: 0.45,
    second: [0.5, 'Octave up', 5],
    cutoff: 620,
    resonance: 0.3,
    sweep: [2.6, 0.09],
    click: ['Blip', 0.25, 900, 10],
    drive: [5, 'Warm'],
    envelope: [0.001, 0.2, 0.2, 0.03],
    volume: 0.63,
  }),
  program('plucked-line', 'Plucked line', 'Plucked', {
    subHold: 0.35,
    cutoff: 240,
    resonance: 0.3,
    sweep: [3.6, 0.09],
    click: ['Pick', 0.45, 2000, 8],
    drive: [4, 'Warm'],
    envelope: [0.001, 0.3, 0, 0.05],
    velocityTone: 0.8,
    volume: 0.74,
  }),
  program('taut-net', 'Taut net', 'Plucked', {
    wave: 'Triangle',
    shape: 0.35,
    subHold: 0.4,
    cutoff: 900,
    resonance: 0.15,
    sweep: [2.2, 0.06],
    click: ['Pick', 0.6, 1300, 10],
    drive: [6, 'Warm'],
    envelope: [0.001, 0.4, 0.05, 0.04],
    velocityTone: 0.9,
    volume: 0.68,
  }),
  program('drip', 'Drip', 'Plucked', {
    wave: 'FM',
    shape: 0.3,
    subHold: 0.2,
    cutoff: 1800,
    resonance: 0.3,
    sweep: [2, 0.05],
    click: ['Blip', 0.3, 900, 12],
    drive: [0, 'Warm'],
    envelope: [0.001, 0.16, 0, 0.04],
    velocityTone: 0.7,
    volume: 0.81,
  }),
  program('slapping-waves', 'Slapping waves', 'Funk', {
    wave: 'Pulse',
    shape: 0.35,
    subFeel: 0.5,
    subHold: 0.7,
    cutoff: 520,
    resonance: 0.3,
    sweep: [2.6, 0.08],
    slope: '12 dB',
    click: ['Slap', 0.6, 2600, 28],
    drive: [7, 'Warm'],
    envelope: [0.001, 0.6, 0.3, 0.025],
    velocityTone: 0.9,
    velocityLevel: 0.6,
    ghost: 1,
    accent: 0.75,
    mute: ['Under 1/32', 0.045],
    volume: 0.6,
  }),
  program('quack', 'Quack', 'Funk', {
    subFeel: 0.4,
    cutoff: 300,
    resonance: 0.7,
    sweep: [3.4, 0.14],
    slope: '12 dB',
    click: ['Pick', 0.35, 1800, 7],
    drive: [8, 'Warm'],
    envelope: [0.001, 0.8, 0.5, 0.025],
    velocityTone: 1,
    ghost: 0.9,
    accent: 0.7,
    volume: 0.66,
  }),
  program('finger-bass', 'Finger bass', 'Funk', {
    wave: 'Triangle',
    shape: 0.6,
    subFeel: 0.4,
    subHold: 0.6,
    second: [0.35, 'Octave up', 0],
    cutoff: 700,
    resonance: 0.1,
    sweep: [1.6, 0.1],
    click: ['Slap', 0.3, 900, 18],
    drive: [9, 'Warm', 5000],
    envelope: [0.002, 0.9, 0.35, 0.035],
    velocityTone: 0.8,
    ghost: 1,
    volume: 0.65,
  }),
  program('grinding-ice', 'Grinding ice', 'Distorted', {
    second: [0.9, 'Unison', 14],
    cutoff: 420,
    resonance: 0.35,
    sweep: [2.6, 0.14],
    click: ['Pick', 0.4, 2600, 9],
    drive: [26, 'Hard', 6500],
    lowCut: 120,
    envelope: [0.001, 0.5, 0.6, 0.025],
    velocityTone: 0.8,
    velocityLevel: 0.8,
    width: 0.3,
    volume: 0.74,
  }),
  program('folding-hull', 'Folding hull', 'Distorted', {
    wave: 'Triangle',
    shape: 0.1,
    cutoff: 1400,
    resonance: 0.2,
    sweep: [1.4, 0.16],
    click: ['Knock', 0.3, 1200, 8],
    drive: [20, 'Fold', 7000],
    lowCut: 110,
    envelope: [0.001, 0.5, 0.55, 0.025],
    velocityTone: 0.6,
    velocityLevel: 0.9,
    volume: 0.6,
  }),
  program('iron-chain', 'Iron chain', 'Distorted', {
    wave: 'Metal FM',
    shape: 0.45,
    cutoff: 1600,
    resonance: 0.25,
    sweep: [2, 0.1],
    click: ['Pick', 0.4, 3200, 7],
    drive: [16, 'Hard', 6000],
    lowCut: 130,
    envelope: [0.001, 0.35, 0.4, 0.02],
    velocityTone: 0.8,
    velocityLevel: 0.7,
    volume: 0.74,
  }),
  program('growler', 'Growler', 'Distorted', {
    second: [0.8, 'Octave down', 12],
    cutoff: 260,
    resonance: 0.55,
    sweep: [1, 0.2],
    wobble: [2.6, '1/8'],
    click: ['Knock', 0.25, 900, 8],
    drive: [22, 'Hard', 5500],
    lowCut: 110,
    envelope: [0.002, 1.5, 0.85, 0.03],
    velocityTone: 0.6,
    volume: 0.73,
  }),
  program('deep-calm', 'Deep calm', 'Deep', {
    sub: 0.95,
    body: 0.45,
    wave: 'Triangle',
    shape: 0.2,
    cutoff: 260,
    resonance: 0.1,
    sweep: [1.2, 0.2],
    click: ['Knock', 0.2, 300, 14],
    drive: [4, 'Warm'],
    envelope: [0.003, 1.5, 0.8, 0.05],
    volume: 0.65,
  }),
  program('sea-floor', 'Sea floor', 'Deep', {
    sub: 0.9,
    subWarmth: 0.6,
    body: 0.5,
    second: [1, 'Unison', 16],
    cutoff: 170,
    resonance: 0.15,
    sweep: [1.6, 0.35],
    click: ['Knock', 0.15, 250, 16],
    drive: [8, 'Warm'],
    envelope: [0.004, 2, 0.9, 0.08],
    glide: 0.12,
    width: 0.25,
    volume: 0.67,
  }),
  program('sounding-line', 'Sounding line', 'Deep', {
    sub: 0.9,
    body: 0.5,
    wave: 'FM',
    shape: 0.25,
    cutoff: 900,
    resonance: 0.05,
    sweep: [1, 0.12],
    click: ['Knock', 0.35, 220, 22],
    drive: [3, 'Warm'],
    envelope: [0.002, 0.7, 0.45, 0.06],
    velocityTone: 0.6,
    volume: 0.66,
  }),
];
