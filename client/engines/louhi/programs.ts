import type { EngineProgram } from '../engine.js';
import {
  ARP_MODES,
  ARP_RATES,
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
  /** Direction, rate, octaves and gate in percent */
  arp?: readonly [(typeof ARP_MODES)[number], (typeof ARP_RATES)[number], number, number];
  /** How much the velocity does to the percussion, the level, the strike and the filter */
  velocity?: readonly [number, number, number?, number?];
  volume?: number;
}

const program = (id: string, name: string, category: string, sound: Sound): EngineProgram => {
  const { bars, strike, click, envelope, filter, movement, arp, velocity } = sound;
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
    arpMode: arp && at(ARP_MODES, arp[0]),
    arpRate: arp && at(ARP_RATES, arp[1]),
    arpOctaves: arp?.[2],
    arpGate: arp?.[3],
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
  program('wooden-barge', 'Wooden barge', 'Bass', {
    bars: '707000000',
    strike: [0.7, '2⅔′', 0.25, 0.07],
    click: [0.3, 900],
    envelope: [0.002, 0.3, 0.6, 0.04],
    filter: [1800, 0.1, 1, 0.08],
    mode: 'Mono',
    velocity: [0.5, 0.3, 0.3],
    volume: 0.811,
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
  program('hollow-log', 'Hollow log', 'Bass', {
    bars: '870000000',
    strike: [0.5, '5⅓′', 0.3, 0.15],
    click: [0.08, 1500],
    envelope: [0.002, 0.5, 1, 0.04],
    filter: [2600],
    mode: 'Mono',
    velocity: [0.4, 0.3],
    volume: 0.69,
  }),
  program('offbeat-pier', 'Offbeat pier', 'Bass', {
    bars: '838000000',
    strike: [0.7, '4′', 0.5, 0.11],
    click: [0.15, 2200],
    envelope: [0.001, 0.25, 0.55, 0.02],
    filter: [1400, 0.2, 1.6, 0.12],
    mode: 'Mono',
    velocity: [0.4, 0.3, 0, 0.3],
    volume: 0.692,
  }),
  program('sliding-ice', 'Sliding ice', 'Bass', {
    bars: '868400000',
    strike: [0.5, '2⅔′', 0.3, 0.2],
    click: [0.1, 2000],
    envelope: [0.002, 0.5, 1, 0.04],
    drive: 6,
    filter: [2400],
    mode: 'Mono',
    slide: 0.12,
    velocity: [0.4, 0.3],
    volume: 0.584,
  }),
  program('deep-tick', 'Deep tick', 'Bass', {
    bars: '800000000',
    strike: [0.35, '2⅔′', 0, 0.05],
    click: [0.35, 3000],
    envelope: [0.002, 0.5, 1, 0.05],
    mode: 'Mono',
    velocity: [0.4, 0],
    volume: 0.83,
  }),
  program('offbeat-stab', 'Offbeat stab', 'House', {
    bars: '006604000',
    strike: [0.75, '4′', 0.45, 0.22],
    click: [0.25, 3000],
    envelope: [0.001, 0.3, 0.35, 0.05],
    drive: 5,
    filter: [3000, 0.1, 1.8, 0.12],
    velocity: [0.35, 0.35, 0.3, 0.3],
    volume: 0.563,
  }),
  program('short-chord', 'Short chord', 'House', {
    bars: '006505000',
    strike: [0.6, '2⅔′', 0.4, 0.12],
    click: [0.2, 3000],
    envelope: [0.001, 0.14, 0.1, 0.04],
    filter: [4000, 0.1, 1.5, 0.1],
    velocity: [0.35, 0.35, 0.2, 0.2],
    volume: 0.614,
  }),
  program('garage-door', 'Garage door', 'House', {
    bars: '007406030',
    strike: [0.85, '2⅔′', 0.2, 0.25],
    click: [0.2, 2600],
    envelope: [0.001, 0.4, 0.5, 0.05],
    filter: [6000],
    movement: ['Chorus', 0.4, 'Slow'],
    velocity: [0.4, 0.35],
    volume: 0.52,
  }),
  program('midnight-stab', 'Midnight stab', 'House', {
    bars: '606600400',
    strike: [0.6, '5⅓′', 0.5, 0.3],
    click: [0.15, 2200],
    envelope: [0.001, 0.5, 0.4, 0.12],
    drive: 8,
    filter: [1100, 0.35, 2.4, 0.2],
    velocity: [0.35, 0.35, 0, 0.4],
    volume: 0.67,
  }),
  program('slow-lantern', 'Slow lantern', 'House', {
    bars: '838400000',
    strike: [0.35, '2⅔′', 0, 0.35, 'First'],
    click: [0.12, 2000],
    envelope: [0.006, 0.5, 1, 0.09],
    drive: 2,
    filter: [7000],
    movement: ['Rotary', 0.7, 'Slow'],
    velocity: [0.1, 0.15],
    volume: 0.522,
  }),
  program('all-pipes-open', 'All pipes open', 'Organ', {
    bars: '888888888',
    click: [0.25, 2800],
    envelope: [0.002, 0.5, 1, 0.07],
    drive: 9,
    filter: [8000],
    movement: ['Rotary', 0.8, 'Fast'],
    velocity: [0, 0],
    volume: 0.373,
  }),
  program('soft-candle', 'Soft candle', 'Organ', {
    bars: '805300000',
    click: [0.02, 1500],
    envelope: [0.02, 0.5, 1, 0.15],
    filter: [3500],
    movement: ['Rotary', 0.5, 'Slow'],
    velocity: [0, 0.1],
    volume: 0.662,
  }),
  program('blue-smoke', 'Blue smoke', 'Organ', {
    bars: '888000000',
    strike: [0.55, '2⅔′', 0, 0.25, 'First'],
    click: [0.3, 2400],
    envelope: [0.002, 0.5, 1, 0.04],
    drive: 2,
    filter: [6500],
    movement: ['Rotary', 0.5, 'Slow'],
    velocity: [0, 0],
    volume: 0.518,
  }),
  program('sunday-morning', 'Sunday morning', 'Organ', {
    bars: '888800008',
    click: [0.25, 2800],
    envelope: [0.002, 0.5, 1, 0.06],
    drive: 5,
    filter: [7500],
    movement: ['Rotary', 0.8, 'Fast'],
    velocity: [0, 0],
    volume: 0.463,
  }),
  program('burning-hull', 'Burning hull', 'Organ', {
    bars: '888600000',
    strike: [0.4, '4′', 0, 0.2, 'First'],
    click: [0.35, 2400],
    envelope: [0.002, 0.5, 1, 0.05],
    drive: 20,
    filter: [5500],
    movement: ['Rotary', 0.7, 'Fast'],
    velocity: [0, 0],
    volume: 0.51,
  }),
  program('kitchen-organ', 'Kitchen organ', 'Organ', {
    bars: '008060400',
    click: [0.05, 2000],
    envelope: [0.008, 0.5, 1, 0.04],
    filter: [4500],
    movement: ['Chorus', 0.6, 'Fast'],
    velocity: [0, 0],
    volume: 0.715,
  }),
  program('glass-sixteenths', 'Glass sixteenths', 'Techno', {
    bars: '004020300',
    strike: [0.8, '2⅔′', 0.5, 0.09],
    click: [0.45, 4200],
    envelope: [0.001, 0.12, 0.12, 0.06],
    movement: ['Chorus', 0.35, 'Slow'],
    arp: ['Up', '1/16', 2, 60],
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
  program('dry-pulse', 'Dry pulse', 'Techno', {
    bars: '008000000',
    strike: [0.7, '4′', 0.2, 0.06],
    click: [0.3, 3500],
    envelope: [0.001, 0.06, 0, 0.02],
    velocity: [0.5, 0.5, 0.3],
    volume: 0.735,
  }),
  program('filtered-run', 'Filtered run', 'Techno', {
    bars: '868644000',
    strike: [0.5, '5⅓′', 0.6, 0.15],
    click: [0.1, 2500],
    envelope: [0.001, 0.3, 0.6, 0.04],
    drive: 8,
    filter: [300, 0.6, 3.5, 0.18],
    arp: ['Up-down', '1/16', 2, 70],
    velocity: [0.4, 0.3, 0, 0.5],
    volume: 0.527,
  }),
  program('dark-drone', 'Dark drone', 'Techno', {
    bars: '886000000',
    envelope: [0.4, 0.5, 1, 0.4],
    drive: 12,
    filter: [420, 0.35],
    movement: ['Rotary', 1, 'Slow'],
    velocity: [0, 0.2, 0, 0.3],
    volume: 0.542,
  }),
  program('metal-strike', 'Metal strike', 'Techno', {
    bars: '000000046',
    strike: [0.95, '2⅔′', 1, 0.5],
    click: [0.6, 6000],
    envelope: [0.001, 0.2, 0.2, 0.3],
    movement: ['Chorus', 0.3, 'Slow'],
    velocity: [0.6, 0.5],
    volume: 0.277,
  }),
];
