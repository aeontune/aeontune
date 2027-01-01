import type { EngineProgram } from '../engine.js';
import {
  attackPosition,
  barPosition,
  clickPosition,
  cutoffPosition,
  DRAWBARS,
  DRIVE_DECIBELS,
  ENVELOPE_OCTAVES,
  fadePosition,
  MOVEMENTS,
  PLAY_MODES,
  releasePosition,
  slidePosition,
  SPEEDS,
  STRIKE_MODES,
  strikePosition,
  STRIKES,
  sweepPosition,
} from './params.js';

/*
 * The programs are named after their sound and written in the steps or the decibels of the
 * drawbars, in hertz, seconds and the names of the switches.
 */

const at = <T extends string>(options: readonly T[], name: T) => options.indexOf(name);

interface Sound {
  /**
   * The drawbars from 16′ to 1′: a digit from 0 to 8 for each, or the level of each in decibels
   * with `undefined` for one that is pushed in
   */
  bars: string | readonly (number | undefined)[];
  /** The percussion: its level, harmonic, strike, seconds and when it plays */
  strike?: readonly [
    number,
    (typeof STRIKES)[number],
    number,
    number,
    (typeof STRIKE_MODES)[number]?,
  ];
  /** Level and tone in hertz */
  click?: readonly [number, number?];
  /** Attack in seconds, fade in seconds, hold and release in seconds */
  envelope?: readonly [number, number, number, number];
  /** Decibels */
  drive?: number;
  /** Corner in hertz, resonance, and the octaves and seconds of its envelope */
  filter?: readonly [number, number?, number?, number?];
  movement?: readonly [(typeof MOVEMENTS)[number], number, (typeof SPEEDS)[number]];
  mode?: (typeof PLAY_MODES)[number];
  /** Seconds */
  slide?: number;
  /** How much the velocity does to the percussion, the level, the strike and the filter */
  velocity?: readonly [number, number, number?, number?];
  volume?: number;
}

const program = (id: string, name: string, category: string, sound: Sound): EngineProgram => {
  const { bars, strike, click, envelope, filter, movement, velocity } = sound;
  const position = (bar: number) => {
    if (typeof bars === 'string') return Number(bars[bar]) / 8;
    const decibels = bars[bar];
    return decibels === undefined ? 0 : barPosition(decibels);
  };
  const values: Record<string, number | undefined> = {
    ...Object.fromEntries(DRAWBARS.map((drawbar, index) => [drawbar.id, position(index)])),
    percussion: strike?.[0] ?? 0,
    harmonic: strike && at(STRIKES, strike[1]),
    strike: strike?.[2],
    percussionDecay: strike && strikePosition(strike[3]),
    percussionMode: strike?.[4] && at(STRIKE_MODES, strike[4]),
    click: click?.[0],
    clickTone: click?.[1] && clickPosition(click[1]),
    attack: envelope && attackPosition(envelope[0]),
    fade: envelope && fadePosition(envelope[1]),
    hold: envelope?.[2],
    release: envelope && releasePosition(envelope[3]),
    drive: sound.drive && sound.drive / DRIVE_DECIBELS,
    cutoff: filter && cutoffPosition(filter[0]),
    resonance: filter?.[1],
    envMod: filter?.[2] && filter[2] / ENVELOPE_OCTAVES,
    envDecay: filter?.[3] && sweepPosition(filter[3]),
    movement: movement && at(MOVEMENTS, movement[0]),
    depth: movement?.[1],
    speed: movement && at(SPEEDS, movement[2]),
    mode: sound.mode && at(PLAY_MODES, sound.mode),
    slide: sound.slide && slidePosition(sound.slide),
    velocityPercussion: velocity?.[0],
    velocityLevel: velocity?.[1],
    velocityStrike: velocity?.[2],
    velocityFilter: velocity?.[3],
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

export const LOUHI_PROGRAMS: readonly EngineProgram[] = [
  // The fifth is held, and its overtones strike and fade.
  program('struck-pipes', 'Struck pipes', 'Bass', {
    bars: [0, -2.5, -5.5, -18],
    strike: [0.76, '5⅓′', 0.79, 0.29],
    click: [0],
    envelope: [0.002, 0.5, 1, 0.03],
    mode: 'Mono',
    velocity: [0, 0.35],
    volume: 0.58,
  }),
  program('round-floor', 'Round floor', 'Bass', {
    bars: '808000000',
    strike: [0.45, '4′', 0.1, 0.12],
    click: [0.05, 1200],
    envelope: [0.002, 0.5, 1, 0.04],
    filter: [2500],
    mode: 'Mono',
    velocity: [0.4, 0.2],
    volume: 0.612,
  }),
  program('hollow-growl', 'Hollow growl', 'Bass', {
    bars: '875300000',
    strike: [0.6, '2⅔′', 0.35, 0.16],
    click: [0.2, 1800],
    envelope: [0.002, 0.35, 0.7, 0.03],
    drive: 14,
    filter: [3200],
    mode: 'Mono',
    velocity: [0.4, 0.3],
    volume: 0.62,
  }),
  program('offbeat-stab', 'Offbeat stab', 'Stab', {
    bars: '006604000',
    strike: [0.75, '4′', 0.45, 0.22],
    click: [0.25, 3000],
    envelope: [0.001, 0.3, 0.35, 0.05],
    drive: 5,
    filter: [3000, 0.1, 1.8, 0.12],
    velocity: [0.35, 0.35, 0.3, 0.3],
    volume: 0.563,
  }),
  program('slow-lantern', 'Slow lantern', 'Chords', {
    bars: '838400000',
    strike: [0.35, '2⅔′', 0, 0.35, 'First note'],
    click: [0.12, 2000],
    envelope: [0.006, 0.5, 1, 0.09],
    drive: 2,
    filter: [7000],
    movement: ['Rotary', 0.7, 'Slow'],
    velocity: [0.1, 0.15],
    volume: 0.522,
  }),
  program('all-pipes-open', 'All pipes open', 'Full', {
    bars: '888888888',
    click: [0.25, 2800],
    envelope: [0.002, 0.5, 1, 0.07],
    drive: 9,
    filter: [8000],
    movement: ['Rotary', 0.8, 'Fast'],
    velocity: [0, 0],
    volume: 0.373,
  }),
  program('glass-sixteenths', 'Glass sixteenths', 'Techno', {
    bars: '004020300',
    strike: [0.8, '2⅔′', 0.5, 0.09],
    click: [0.45, 4200],
    envelope: [0.001, 0.12, 0.12, 0.06],
    movement: ['Chorus', 0.35, 'Slow'],
    velocity: [0.6, 0.4],
    volume: 0.515,
  }),
  program('rusted-engine', 'Rusted engine', 'Techno', {
    bars: '860060030',
    strike: [0.7, '5⅓′', 0.6, 0.14],
    click: [0.35, 2200],
    envelope: [0.001, 0.25, 0.4, 0.03],
    drive: 24,
    filter: [700, 0.5, 2.8, 0.14],
    velocity: [0.5, 0.4, 0.3, 0.5],
    volume: 0.418,
  }),
];
