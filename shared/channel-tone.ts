/**
 * The tone of a channel: a low cut, an equalizer of four bands and the width of the stereo image.
 * Every part is optional and changes nothing where it is left out. See ADR 0024.
 */

/** Decibels per octave that a low cut falls by */
export const LOW_CUT_SLOPES = [12, 24, 48] as const;
export type LowCutSlope = (typeof LOW_CUT_SLOPES)[number];

export interface LowCut {
  /** From 0, which is open and takes nothing away, to 1. `lowCutHz` gives the frequency. */
  readonly cutoff: number;
  readonly slope: LowCutSlope;
}

export const DEFAULT_LOW_CUT: LowCut = { cutoff: 0, slope: 24 };

const LOWEST_CUT_HZ = 10;
const HIGHEST_CUT_HZ = 10_000;

/** The frequency that a low cut has fallen by 3 dB at, for a cutoff or a point of its lane */
export const lowCutHz = (cutoff: number) =>
  LOWEST_CUT_HZ * (HIGHEST_CUT_HZ / LOWEST_CUT_HZ) ** cutoff;

/** The cutoff for a frequency. Anything up to 10 Hz is open. */
export const lowCutAt = (hz: number) =>
  Math.min(1, Math.max(0, Math.log(hz / LOWEST_CUT_HZ) / Math.log(HIGHEST_CUT_HZ / LOWEST_CUT_HZ)));

/** The bands of the equalizer from low to high: a shelf at each end and two bells between them */
export const EQ_BANDS = ['low', 'lowMid', 'highMid', 'high'] as const;
export type EqBandName = (typeof EQ_BANDS)[number];

/** The bands that have a `q`. The width of a shelf is fixed. */
export const isBell = (band: EqBandName) => band === 'lowMid' || band === 'highMid';

export interface EqBand {
  /** The center of a bell, and the place where a shelf has half its gain in decibels */
  readonly hz: number;
  readonly gainDb: number;
  /** How narrow a bell is. Missing on a shelf. */
  readonly q?: number;
}

export type ChannelEq = Readonly<Partial<Record<EqBandName, EqBand>>>;

/** A band as it is before it is touched */
export const DEFAULT_EQ: Readonly<Record<EqBandName, EqBand>> = {
  low: { hz: 100, gainDb: 0 },
  lowMid: { hz: 300, gainDb: 0, q: 1 },
  highMid: { hz: 3000, gainDb: 0, q: 1 },
  high: { hz: 8000, gainDb: 0 },
};

export const TONE_LIMITS = {
  hz: { min: 20, max: 20_000 },
  gainDb: { min: -18, max: 18 },
  q: { min: 0.3, max: 10 },
  width: { min: 0, max: 200 },
  spread: { min: 0, max: 100 },
} as const;

export const DEFAULT_WIDTH = 100;

export interface ChannelTone {
  /** Everything here is switched off and kept */
  readonly bypass?: boolean;
  readonly lowCut?: LowCut;
  readonly eq?: ChannelEq;
  /** Percent of the difference between the sides that is kept. 100 changes nothing. */
  readonly width?: number;
  /** Percent of a difference that is made from the middle, for sounds that have none of their own */
  readonly spread?: number;
}

/** Whether the bands change the sound */
export const eqActive = (tone: ChannelTone | undefined) =>
  !tone?.bypass && EQ_BANDS.some((band) => !!tone?.eq?.[band]?.gainDb);

/** The width and the spread that play, or nothing where they leave the sound as it is */
export function activeWidth(tone: ChannelTone | undefined) {
  const { bypass, width = DEFAULT_WIDTH, spread = 0 } = tone ?? {};
  return bypass || (width === DEFAULT_WIDTH && !spread) ? undefined : { width, spread };
}

/** The cutoff that plays where no lane moves it */
export const activeCutoff = (tone: ChannelTone | undefined) =>
  tone?.bypass ? 0 : (tone?.lowCut?.cutoff ?? 0);

/** Whether any part of the tone is turned away from neutral, bypassed or not */
export const toneTurned = (tone: ChannelTone | undefined) => {
  const heard = tone && { ...tone, bypass: false };
  return activeCutoff(heard) > 0 || eqActive(heard) || !!activeWidth(heard);
};
