import { readFileSync } from 'node:fs';
import { Biquad, seeded } from '../client/drum-synth/dsp.js';
import { dominant, rms } from '../client/drum-synth/spectrum.js';
import { likeness, noteShape } from './sound-match.js';
import type { Likeness, NoteShape } from './sound-match.js';

/*
 * Fitting a drum that is made in code to a recording of the drum: how far apart the two are, and
 * a search for the numbers of the model that bring them closest. Nobody listens here. The measure
 * is that of `npm run match`, and beside it the level over the whole length of the sound, what
 * it has at the top and in its body over time, how it rings at the tones that a drum is known to
 * have, and how high it peaks. The measure of `npm run match` ends at 14 kHz and at 0.7 s, and it
 * hears nothing that is 50 dB below the loudest band. So it is deaf to a hiss behind a tom and to
 * a cymbal that rings on too brightly, which an ear is not.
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
/** Hz above which the top of a sound is read */
export const TOPS = [1000, 2500, 5000, 9000, 14_000];
/** Seconds between which it is read */
export const SPANS = [0, 0.005, 0.02, 0.06, 0.15, 0.4, 1, 3];
/**
 * Decibels below the loudest 50 ms of a sound under which its top counts as silence. The
 * recordings have their own noise some 70 dB down, which is not the drum.
 */
export const QUIET = -60;
/** Hz between which the body of a sound is read: the octaves below the top */
export const BODIES = [
  [60, 125],
  [125, 250],
  [250, 500],
  [500, 1000],
] as const;
/** Seconds between which the tones of a sound are read: closer together than `SPANS` */
export const BEATS = [0, 0.005, 0.01, 0.02, 0.03, 0.04, 0.06, 0.08, 0.11, 0.15, 0.2, 0.26];
/** What a decibel of the top over time weighs, of the body, and of the tones */
const TOP_WEIGHT = 0.3;
const BODY_WEIGHT = 0.3;
const TONE_WEIGHT = 0.3;
/** What a decibel of the height of the peak weighs */
const PEAK_WEIGHT = 0.3;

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

/**
 * The loudest 50 ms of a sound. The levels of the kits make these as loud in every kit, so a
 * level against them is a level as the studio plays it.
 */
export function loudest(samples: Float32Array, rate: number) {
  const size = Math.round(0.05 * rate);
  let top = 0;
  for (let from = 0; from + size <= samples.length; from += Math.round(size / 10))
    top = Math.max(top, rms(samples, from, from + size));
  return top || rms(samples);
}

/**
 * How high a sound peaks above its loudest 50 ms, in decibels. Two strokes with the same spectrum
 * and level can differ here: the one that peaks higher is the harder one, and it takes more of
 * the room that a mix has.
 */
export function peakHeight(samples: Float32Array, rate: number) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  return 20 * Math.log10((peak + 1e-9) / (loudest(samples, rate) + 1e-9));
}

/**
 * What a sound has above each of `TOPS` in each of `SPANS`, in decibels against its loudest
 * 50 ms. Each is read behind a high-pass of 24 dB an octave, so a loud low tone does not leak in.
 */
export function topCurve(samples: Float32Array, rate: number): number[] {
  return TOPS.flatMap((hz) => {
    const filters = [Biquad.highpass(rate, hz), Biquad.highpass(rate, hz)];
    return spanLevels(samples, rate, filters);
  });
}

/**
 * What a sound has in each of `BODIES` in each of `SPANS`, in decibels against its loudest 50 ms.
 * This is where a tone rings on or is over: the measure of `npm run match` loses a tone once it
 * is 50 dB down, and the level of the whole sound does not tell one tone from the other.
 */
export function bodyCurve(samples: Float32Array, rate: number): number[] {
  return BODIES.flatMap(([low, high]) => {
    const filters = [
      Biquad.highpass(rate, low),
      Biquad.highpass(rate, low),
      Biquad.lowpass(rate, high),
      Biquad.lowpass(rate, high),
    ];
    return spanLevels(samples, rate, filters);
  });
}

/**
 * How a sound rings at each of some pitches in Hz: its level in a narrow band around the pitch in
 * each of `BEATS`, in decibels against its loudest 50 ms. A drum with two ringing circuits has two
 * tones that die at their own speed, and only this tells whether each does as in the recording.
 */
export function toneCurve(samples: Float32Array, rate: number, tones: readonly number[]): number[] {
  return tones.flatMap((hz) => {
    const filters = [Biquad.bandpass(rate, hz, 6), Biquad.bandpass(rate, hz, 6)];
    return spanLevels(samples, rate, filters, BEATS);
  });
}

/** The level of a sound behind filters between the seconds of `spans`, against its loudest 50 ms */
function spanLevels(
  samples: Float32Array,
  rate: number,
  filters: readonly Biquad[],
  spans: readonly number[] = SPANS,
) {
  const whole = loudest(samples, rate) ** 2 + 1e-14;
  const sums = new Float64Array(spans.length - 1);
  let span = 0;
  for (let i = 0; i < samples.length && span < sums.length; i++) {
    while (span < sums.length && i >= spans[span + 1] * rate) span++;
    if (span === sums.length) break;
    let value = samples[i];
    for (const filter of filters) value = filter.process(value);
    sums[span] += value ** 2;
  }
  return Array.from(sums, (sum, at) => {
    const size = (spans[at + 1] - spans[at]) * rate;
    return Math.max(QUIET, 10 * Math.log10(sum / size / whole + 1e-14));
  });
}

/** Decibels between two curves, over the places at which either of them sounds */
export function levelsApart(a: readonly number[], b: readonly number[], silence = SILENCE) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] <= silence + 5 && b[i] <= silence + 5) continue;
    sum += Math.min(ENOUGH, Math.abs(a[i] - b[i])) ** 2;
    count++;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

export interface Wanted {
  rate: number;
  shape: NoteShape;
  levels: number[];
  tops: number[];
  bodies: number[];
  peak: number;
  /** The pitches in Hz at which the sound is known to ring, and how it rings at each */
  tones: readonly number[];
  ringing: number[];
}

export const wantedOf = (
  samples: Float32Array,
  rate: number,
  tones: readonly number[] = [],
): Wanted => ({
  rate,
  shape: noteShape(samples, rate, [0]),
  levels: levelCurve(samples, rate),
  tops: topCurve(samples, rate),
  bodies: bodyCurve(samples, rate),
  tones,
  ringing: toneCurve(samples, rate, tones),
  peak: peakHeight(samples, rate),
});

/** What was measured from the recording of a drum. Nothing of its sound is in it. */
export interface Measured {
  wanted: Wanted;
  /** Until the recording has fallen for good by 60 dB, with a little room behind it */
  seconds: number;
  /** Its loudest 50 ms at the level that it had in the kit */
  loudness: number;
  /** Its strongest line from 30 Hz to 4 kHz */
  pitch: number;
}

/** Seconds of the steps in which the end of a recording is looked for */
const STEP = 0.01;

/** Measures a recording of a drum that is played at a level */
export function measure(
  samples: Float32Array,
  rate: number,
  level: number,
  tones: readonly number[] = [],
): Measured {
  const size = Math.round(STEP * rate);
  const floor = loudest(samples, rate) * 10 ** (SILENCE / 20);
  let end = samples.length;
  while (end > size && rms(samples, end - size, end) < floor) end -= size;
  return {
    wanted: wantedOf(samples, rate, tones),
    seconds: rounded(Math.min(samples.length / rate, end / rate + 0.03)),
    loudness: rounded(level * loudest(samples, rate)),
    pitch: rounded(dominant(samples, rate, 30, 4000)),
  };
}

type Stored = Omit<Measured, 'wanted'> & Omit<Wanted, 'shape'> & { bands: number[][] };

/** The measurements of a machine by the ID of the sound, from `<machine>-measurements.json` */
export function measurements(machine: string): Readonly<Record<string, Measured>> {
  const file = new URL(`./${machine}-measurements.json`, import.meta.url);
  const stored = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Stored>;
  return Object.fromEntries(
    Object.entries(stored).map(([id, { seconds, loudness, pitch, bands, ...wanted }]) => [
      id,
      {
        seconds,
        loudness,
        pitch,
        wanted: { ...wanted, shape: { bands: bands.map((row) => Float64Array.from(row)) } },
      },
    ]),
  );
}

export interface Apart extends Likeness {
  /** Decibels between the levels over time */
  level: number;
  /** Decibels between what the two have at the top over time */
  top: number;
  /** Decibels between what the two have in the octaves from 60 Hz to 1 kHz over time */
  body: number;
  /** Decibels between how the two ring at the tones that were named, or 0 without any */
  tone: number;
  /** Decibels between the heights of their peaks */
  peak: number;
  /** What the search makes small */
  total: number;
}

export function apart(samples: Float32Array, wanted: Wanted): Apart {
  const match = likeness(noteShape(samples, wanted.rate, [0]), wanted.shape);
  const level = levelsApart(levelCurve(samples, wanted.rate), wanted.levels);
  const top = levelsApart(topCurve(samples, wanted.rate), wanted.tops, QUIET);
  const peak = Math.abs(peakHeight(samples, wanted.rate) - wanted.peak);
  const body = levelsApart(bodyCurve(samples, wanted.rate), wanted.bodies, QUIET);
  const ringing = toneCurve(samples, wanted.rate, wanted.tones);
  const tone = levelsApart(ringing, wanted.ringing, QUIET);
  const total =
    match.distance +
    LEVEL_WEIGHT * level +
    TOP_WEIGHT * top +
    BODY_WEIGHT * body +
    TONE_WEIGHT * tone +
    PEAK_WEIGHT * peak;
  return { ...match, level, top, body, tone, peak, total };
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
