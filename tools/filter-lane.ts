import { automationValue, holdsAt } from '../shared/automation.js';
import type { AutomationPoint } from '../shared/project.js';
import { bandBins, correlation, eachSpectrum, logEdges, percentile, sumBins } from './spectrum.js';
import { TICKS_PER_BAR } from './transcription.js';

/*
 * The lane of a filter that brings the spectrum of a track closest to a recording on every
 * sixteenth. It knows neither files nor a browser: whoever calls it plays a lane and hands over the
 * sound, so that it can be tested with a synth in Node and a movement that is known.
 *
 * The whole spectrum decides and not its brightness alone. One number for the brightness also
 * hears that an instrument has less body or more hiss than another, and then turns the filter for
 * it: the number comes out right and the sound gets further away.
 */

/** A part of a bar with one place of the filter */
export interface LaneStep {
  tick: number;
  ticks: number;
}

/** The steps of whole bars. With a swing every second one starts that many ticks later. */
export function laneSteps(
  { from, to }: { from: number; to: number },
  { perBar = 16, swing = 0 }: { perBar?: number; swing?: number } = {},
): LaneStep[] {
  const length = TICKS_PER_BAR / perBar;
  const start = (index: number) => Math.round(index * length) + (index % 2 ? swing : 0);
  return Array.from({ length: (to - from + 1) * perBar }, (_, i) => {
    const index = (from - 1) * perBar + i;
    return { tick: start(index), ticks: start(index + 1) - start(index) };
  });
}

/** The ticks that the notes between the eighths are late, as the middle one of them */
export function swingOf(ticks: readonly number[]) {
  const step = TICKS_PER_BAR / 16;
  const late = ticks.flatMap((tick) => {
    const index = Math.round(tick / step);
    return index % 2 ? [tick - index * step] : [];
  });
  return late.length < 4 ? 0 : Math.round(percentile(late, 0.5));
}

/** What is heard of a step */
export interface StepSound {
  /** Level of each band in dB, not further below the loudest band than `DEPTH` */
  bands: number[];
  /** The middle of the spectrum above the low end, in octaves above its first band */
  brightness: number;
  /** The level in dB */
  level: number;
}

const SIZE = 4096;
const HOP = 512;
/** Bands of a third of an octave */
const EDGES = logEdges(80, 6400, 19);
const PER_OCTAVE = 3;
/** The first band that counts for the brightness, at about 320 Hz */
const MIDDLE = 6;
const DEPTH = 45;

/** The spectrum of a sound between two seconds, for each of the spans */
export function stepSounds(
  samples: Float32Array,
  rate: number,
  spans: readonly (readonly [from: number, to: number])[],
): StepSound[] {
  if (!spans.length) return [];
  const first = Math.max(0, Math.round((Math.min(...spans.map(([from]) => from)) - 0.1) * rate));
  const last = Math.round((Math.max(...spans.map(([, to]) => to)) + 0.1) * rate);
  const part = samples.subarray(first, Math.max(first, last));
  const bins = bandBins(EDGES, SIZE, rate);
  const frames: Float64Array[] = [];
  eachSpectrum(part, part, SIZE, HOP, (_, power) => {
    frames.push(
      Float64Array.from(EDGES.slice(1), (_, band) => sumBins(power, bins[band], bins[band + 1])),
    );
  });
  return spans.map(([from, to]) => {
    // A window reaches into its neighbours, so the ones at the edges are left out.
    const edge = Math.min(0.02, (to - from) / 4);
    const at = (seconds: number) => Math.ceil((seconds * rate - first) / HOP);
    const own = frames.slice(Math.max(0, at(from + edge)), Math.max(0, at(to - edge)));
    const power = EDGES.slice(1).map((_, band) => mean(own.map((frame) => frame[band])));
    const least = Math.max(1e-12, Math.max(...power) * 10 ** (-DEPTH / 10));
    const bands = power.map((value) => 10 * Math.log10(Math.max(value, least)));
    // From the samples, because a window would hear the neighbours of a silent step
    const inside = samples.subarray(
      Math.max(0, Math.round((from + edge) * rate)),
      Math.max(0, Math.round((to - edge) * rate)),
    );
    const sum = inside.reduce((total, value) => total + value * value, 0);
    const level = 10 * Math.log10(Math.max(sum / Math.max(1, inside.length), 1e-12));
    return { bands, brightness: brightness(bands), level };
  });
}

/** Amplitudes count and not powers, so that a quiet top is heard beside a loud low end. */
function brightness(bands: readonly number[]) {
  let sum = 0;
  let weighted = 0;
  for (let band = MIDDLE; band < bands.length; band++) {
    const amplitude = 10 ** (bands[band] / 20);
    sum += amplitude;
    weighted += (amplitude * (band - MIDDLE)) / PER_OCTAVE;
  }
  return weighted / sum;
}

/** How far two spectra are apart in dB, band for band, when both are as loud */
function apart(a: readonly number[], b: readonly number[]) {
  const off = a.map((value, band) => value - b[band]);
  const gain = percentile(off, 0.5);
  return mean(off.map((value) => Math.abs(value - gain)));
}

/** Which steps sound, against the loud ones of the same sound */
export function sounding(steps: readonly StepSound[], floorDb = 30) {
  const levels = steps.map(({ level }) => level);
  const loud = percentile(levels, 0.9);
  return levels.map((level) => level > Math.max(-90, loud - floorDb));
}

/** What became of a step: written, or why it was left alone */
export type StepState =
  | 'written'
  /** Neither sounds. What is before it goes on. */
  | 'silent'
  | 'stem silent'
  | 'track silent'
  /** The recording is darker than the track with its filter closed, or brighter than with it open */
  | 'too dark'
  | 'too bright';

export interface LaneFit {
  states: StepState[];
  /** The place of the filter for each step that is written */
  values: (number | undefined)[];
  /** The track with these values, from the last check of them */
  heard: StepSound[];
  /** Mean distance of the written steps in dB after each round */
  rounds: number[];
}

/** Places of the filter that are tried on the whole part first */
const PLACES = Array.from({ length: 9 }, (_, i) => i / 8);
/** Octaves of brightness beyond the end of the filter from which on a step is out of reach */
const MARGIN = 0.25;
/** Distances in dB that are as good as the same. The filter then stays near the step before. */
const SAME = 0.05;

export interface FitOptions {
  /** Checks with a correction after them */
  rounds?: number;
  /** Steps whose places are this close to their common middle share one */
  tolerance?: number;
  /** Turn the filter as far as it goes for a step that it cannot reach */
  nearest?: boolean;
  /** Decibels below the loud steps from which on a step is silent */
  floorDb?: number;
}

/**
 * Find the place of the filter for each step. The track is played with the filter at nine places,
 * which shows what each step can sound like. Then the lane is played and corrected, because a
 * filter between two of the places, or after another step, sounds a little different.
 * @param play Plays the values, where `undefined` leaves a step as it was, and measures the steps
 */
export async function fitLane(
  wanted: readonly StepSound[],
  play: (lanes: (number | undefined)[][]) => Promise<StepSound[][]>,
  { rounds = 3, tolerance = 0.01, nearest = false, floorDb }: FitOptions = {},
): Promise<LaneFit> {
  const tried = await play(PLACES.map((place) => wanted.map(() => place)));
  const loud = sounding(wanted, floorDb);
  const ours = tried.map((steps) => sounding(steps, floorDb));
  /** What the last round heard beside what was expected, for each step and band */
  const surprise = wanted.map(({ bands }) => bands.map(() => 0));
  const expected = (step: number, place: number) => {
    const from = Math.min(PLACES.length - 2, Math.floor(place * (PLACES.length - 1)));
    const share = place * (PLACES.length - 1) - from;
    const [a, b] = [tried[from][step].bands, tried[from + 1][step].bands];
    return a.map((value, band) => value + share * (b[band] - value));
  };
  const choose = () => {
    let last: number | undefined;
    return wanted.map(({ bands }, step) => {
      const goal = bands.map((value, band) => value - surprise[step][band]);
      const off = Array.from({ length: 201 }, (_, i) => apart(expected(step, i / 200), goal));
      const least = Math.min(...off);
      const good = off.flatMap((value, i) => (value <= least + SAME ? [i / 200] : []));
      const from = last ?? off.indexOf(least) / 200;
      last = good.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
      return last;
    });
  };
  let places = choose();
  const states = wanted.map(({ brightness: goal }, step): StepState => {
    const plays = ours.some((steps) => steps[step]);
    if (!loud[step]) return plays ? 'stem silent' : 'silent';
    if (!plays) return 'track silent';
    const ends = tried.map((steps) => steps[step].brightness);
    if (places[step] < 0.02 && goal < Math.min(...ends) - MARGIN) return 'too dark';
    return places[step] > 0.98 && goal > Math.max(...ends) + MARGIN ? 'too bright' : 'written';
  });
  const turned = states.map(
    (state) => state === 'written' || (nearest && state.startsWith('too ')),
  );
  const silent = states.map((state) => state === 'silent');
  let best: LaneFit | undefined;
  const errors: number[] = [];
  for (let round = 0; round <= rounds; round++) {
    const values = joined(
      places.map((place, step) => (turned[step] ? place : undefined)),
      silent,
      tolerance,
    );
    const [heard] = await play([values]);
    const off = mean(
      heard.flatMap(({ bands }, step) => (turned[step] ? [apart(bands, wanted[step].bands)] : [])),
    );
    if (!best || off < Math.min(...errors)) best = { states, values, heard, rounds: errors };
    errors.push(off);
    values.forEach((value, step) => {
      if (value === undefined) return;
      const thought = expected(step, value);
      surprise[step] = heard[step].bands.map((level, band) => level - thought[band]);
    });
    places = choose();
  }
  return best!;
}

/** Neighbours that are nearly equal get one place. Silence between them does not part them. */
function joined(
  places: readonly (number | undefined)[],
  silent: readonly boolean[],
  tolerance: number,
) {
  const out = [...places];
  let run: number[] = [];
  const close = () => {
    const own = run.map((step) => places[step]!);
    const middle = Math.round(((Math.min(...own) + Math.max(...own)) / 2) * 1000) / 1000;
    for (const step of run) out[step] = middle;
    run = [];
  };
  places.forEach((place, step) => {
    if (place === undefined) {
      if (!silent[step] && run.length) close();
      return;
    }
    const all = [...run.map((other) => places[other]!), place];
    if (run.length && Math.max(...all) - Math.min(...all) > 2 * tolerance) close();
    run.push(step);
  });
  if (run.length) close();
  return out;
}

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

/**
 * Put the values of the steps into the lane as points that hold. The lane stays as it was outside
 * the steps and on those without a value, and a step that is silent in both gets no point.
 * @param base The value of the control, which applies before the first point
 */
export function laneWith(
  before: readonly AutomationPoint[],
  base: number,
  steps: readonly LaneStep[],
  values: readonly (number | undefined)[],
  silent: readonly boolean[],
  duration: number,
): AutomationPoint[] {
  const start = steps[0].tick;
  const end = steps.at(-1)!.tick + steps.at(-1)!.ticks;
  const was = (tick: number) => automationValue(before, tick, base);
  const points: AutomationPoint[] = before.filter(({ tick }) => tick < start);
  /** Let the old lane end at a tick, where it would lead to the next new point in place of its own */
  const leave = (tick: number) => {
    const last = points.at(-1);
    if (last && !last.hold && last.tick < tick) points.push({ tick, value: was(tick) });
  };
  /** The old lane between two ticks */
  const keep = (from: number, to: number) => {
    const holds = !before.length || from < before[0].tick || holdsAt(before, from);
    points.push({ tick: from, value: was(from), ...(holds && { hold: true as const }) });
    points.push(...before.filter(({ tick }) => tick > from && tick < to));
    leave(to - 1);
  };
  leave(start - 1);
  /** Steps without a value, which are kept as one part */
  let alone: { from: number; to: number } | undefined;
  const settle = () => {
    if (alone) keep(alone.from, alone.to);
    alone = undefined;
  };
  steps.forEach(({ tick, ticks }, step) => {
    const value = values[step];
    if (value !== undefined) {
      settle();
      points.push({ tick, value, hold: true });
    } else if (alone) alone.to = tick + ticks;
    else if (!silent[step] || !step) alone = { from: tick, to: tick + ticks };
  });
  settle();
  const after = before.filter(({ tick }) => tick >= end);
  if (end < duration && after[0]?.tick !== end)
    points.push({ tick: end, value: was(end), ...(holdsAt(before, end) && { hold: true }) });
  return tidy([...points, ...after]);
}

/** Leave out points that repeat the value that holds already */
const tidy = (points: readonly AutomationPoint[]) => {
  const out: AutomationPoint[] = [];
  for (const point of points) {
    const last = out.at(-1);
    if (last?.hold && point.hold && last.value === point.value) continue;
    out.push(point);
  }
  return out;
};

/** How close a track is to the recording */
export interface Closeness {
  /** Mean distance of the spectra in dB */
  off: number;
  /** How far the brightness moves, in octaves */
  moves: number;
  /** Whether it moves at the same time: 1 in step with the recording, 0 on its own */
  together: number;
}

export interface PartReport {
  name: string;
  from: number;
  to: number;
  /** Steps on which both sound */
  steps: number;
  /** Of these, the ones that the filter cannot reach */
  beyond: number;
  stem: { moves: number };
  before: Closeness;
  after: Closeness;
}

/** From the dark to the bright steps in octaves, without the tenth at each end */
const movement = (values: readonly number[]) => percentile(values, 0.9) - percentile(values, 0.1);

/** How close the track is to the recording in a part of the steps */
export function partReport(
  part: { name: string; from: number; to: number },
  steps: readonly LaneStep[],
  wanted: readonly StepSound[],
  before: readonly StepSound[],
  fit: Pick<LaneFit, 'states' | 'heard'>,
): PartReport | undefined {
  const own = steps.flatMap(({ tick, ticks }, step) => {
    const bar = Math.floor((tick + ticks / 2) / TICKS_PER_BAR) + 1;
    const both = fit.states[step] === 'written' || fit.states[step].startsWith('too ');
    return both && bar >= part.from && bar <= part.to ? [step] : [];
  });
  if (!own.length) return undefined;
  const goal = own.map((step) => wanted[step].brightness);
  const against = (heard: readonly StepSound[]): Closeness => {
    const bright = own.map((step) => heard[step].brightness);
    return {
      off: mean(own.map((step) => apart(heard[step].bands, wanted[step].bands))),
      moves: movement(bright),
      together: correlation(bright, goal),
    };
  };
  return {
    ...part,
    steps: own.length,
    beyond: own.filter((step) => fit.states[step] !== 'written').length,
    stem: { moves: movement(goal) },
    before: against(before),
    after: against(fit.heard),
  };
}

/** A step as a person counts it: the bar and the sixteenth in it, both from 1 */
export const stepName = (tick: number) => {
  const index = Math.round(tick / (TICKS_PER_BAR / 16));
  return `${Math.floor(index / 16) + 1}.${(index % 16) + 1}`;
};

/** Steps as ranges, such as `17.3-5, 18.1` */
export function stepRanges(ticks: readonly number[]) {
  const at = ticks.map((tick) => Math.round(tick / (TICKS_PER_BAR / 16)));
  const ranges: [number, number][] = [];
  for (const index of at) {
    const last = ranges.at(-1);
    if (last && index === last[1] + 1 && index % 16) last[1] = index;
    else ranges.push([index, index]);
  }
  return ranges
    .map(([from, to]) => {
      const name = stepName(from * (TICKS_PER_BAR / 16));
      return to > from ? `${name}-${(to % 16) + 1}` : name;
    })
    .join(', ');
}
