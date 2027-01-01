import { seeded } from '../client/drum-synth/dsp.js';
import { likeness, noteShape } from './sound-match.js';
import type { Likeness, NoteShape } from './sound-match.js';

/*
 * Fitting a drum that is made in code to a recording of the drum: how far apart the two are, and
 * a search for the numbers of the model that bring them closest. Nobody listens here. The measure
 * is that of `npm run match` with the level over the whole length of the sound beside it.
 */

/** Milliseconds at which the level of a sound is read: close together at the stroke */
const TIMES = [
  0, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072,
];
const WINDOW = 0.008;
/** Decibels below its loudest place under which a level counts as silence */
const SILENCE = -60;
/** Decibels beyond which a difference in level does not count more */
const ENOUGH = 24;
/** What a decibel of level over time weighs against a decibel of the measure of `npm run match` */
const LEVEL_WEIGHT = 0.3;

/** The level of a sound over time in decibels against its loudest place */
export function levelCurve(samples: Float32Array, rate: number): number[] {
  const size = Math.round(WINDOW * rate);
  const levels = TIMES.map((ms) => {
    const from = Math.round((ms / 1000) * rate);
    let sum = 0;
    for (let i = from; i < Math.min(samples.length, from + size); i++) sum += samples[i] ** 2;
    return 10 * Math.log10(sum / size + 1e-12);
  });
  const top = Math.max(...levels);
  return levels.map((level) => Math.max(SILENCE, level - top));
}

/** Decibels between two level curves, over the times at which either of them sounds */
export function levelsApart(a: readonly number[], b: readonly number[]) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] <= SILENCE + 5 && b[i] <= SILENCE + 5) continue;
    sum += Math.min(ENOUGH, Math.abs(a[i] - b[i])) ** 2;
    count++;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

export interface Wanted {
  rate: number;
  shape: NoteShape;
  levels: number[];
}

export const wantedOf = (samples: Float32Array, rate: number): Wanted => ({
  rate,
  shape: noteShape(samples, rate, [0]),
  levels: levelCurve(samples, rate),
});

export interface Apart extends Likeness {
  /** Decibels between the levels over time */
  level: number;
  /** What the search makes small */
  total: number;
}

export function apart(samples: Float32Array, wanted: Wanted): Apart {
  const match = likeness(noteShape(samples, wanted.rate, [0]), wanted.shape);
  const level = levelsApart(levelCurve(samples, wanted.rate), wanted.levels);
  return { ...match, level, total: match.distance + LEVEL_WEIGHT * level };
}

export type Range = readonly [min: number, max: number];
export type Numbers = Record<string, number>;

/** A number of a range from a place between 0 and 1. Ratios count, so the scale is logarithmic. */
const placed = ([min, max]: Range, place: number) => min * (max / min) ** place;
const placeOf = ([min, max]: Range, value: number) =>
  Math.min(1, Math.max(0, Math.log(value / min) / Math.log(max / min)));

/** Four digits, which is finer than anything here can tell apart */
export const rounded = (value: number) => Number(value.toPrecision(4));

export interface Found {
  numbers: Numbers;
  apart: Apart;
}

/**
 * The numbers inside their ranges with which a render comes closest. Half of the tries are spread
 * over the whole ranges, and the other half move the best one by steps that get smaller. The
 * same seed gives the same result.
 */
export function search(
  ranges: Readonly<Record<string, Range>>,
  render: (numbers: Numbers) => Float32Array,
  wanted: Wanted,
  { tries, seed, start }: { tries: number; seed: number; start?: Readonly<Numbers> },
): Found {
  const names = Object.keys(ranges);
  const random = seeded(seed);
  const judge = (places: readonly number[]): Found => {
    const numbers = Object.fromEntries(
      names.map((name, i) => [name, rounded(placed(ranges[name], places[i]))]),
    );
    const samples = render(numbers);
    const result = apart(samples, wanted);
    // A sound that is not a number anywhere is as far away as a sound can be
    return { numbers, apart: Number.isFinite(result.total) ? result : { ...result, total: 1e9 } };
  };
  let places = names.map((name) =>
    start?.[name] !== undefined ? placeOf(ranges[name], start[name]) : 0.5,
  );
  let best = judge(places);
  const keep = (candidate: number[]) => {
    const found = judge(candidate);
    if (found.apart.total < best.apart.total) [places, best] = [candidate, found];
  };
  const wide = Math.floor(tries / 2);
  for (let i = 0; i < wide; i++) keep(names.map(() => random()));
  for (let i = 0; i < tries - wide; i++) {
    const step = 0.25 * (1 - i / (tries - wide)) ** 2 + 0.01;
    const only = Math.floor(random() * names.length);
    keep(
      places.map((place, at) =>
        at === only || random() < 0.25
          ? Math.min(1, Math.max(0, place + step * (2 * random() - 1)))
          : place,
      ),
    );
  }
  return best;
}
