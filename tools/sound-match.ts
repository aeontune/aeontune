import { DRUM_SETTINGS, turnedShapes } from '../shared/drum-shapes.js';
import type { DrumControl, DrumShape } from '../shared/drum-shapes.js';
import { eachSpectrum, logEdges, bandBins, median } from './spectrum.js';

/*
 * How alike two sounds are that play the same notes: the average note of each as levels in bands
 * after the attack. It hears timbre, attack and decay, and not the pitch or the level.
 */

const SIZE = 2048;
const HOP = 256;
const BANDS = 24;
const EDGES = logEdges(50, 14_000, BANDS);
/** Slices after the attack in seconds: the attack is finer than the decay */
const SLICES = [0, 0.015, 0.03, 0.06, 0.1, 0.16, 0.25, 0.4, 0.7];
/** Bands below this against the loudest are as good as silent */
const FLOOR = 50;

/** The average note: decibels against its loudest slice, by slice and band */
export interface NoteShape {
  bands: Float64Array[];
}

export interface ShapeOptions {
  /** Seconds of each note, up to 0.7 */
  length?: number;
  /** The range that counts, in Hz */
  range?: readonly [from: number, to: number];
  /** Take away what sounds just before each attack, such as the tail of another drum */
  clean?: boolean;
}

/** The shape of the notes that start at these seconds */
export function noteShape(
  samples: Float32Array,
  rate: number,
  starts: readonly number[],
  { length = SLICES.at(-1)!, range = [0, Infinity], clean = false }: ShapeOptions = {},
): NoteShape {
  const bins = bandBins(EDGES, SIZE, rate);
  const frames: Float64Array[] = [];
  // Room before the first sample, so that a window can end soon after an attack at 0
  const padded = new Float32Array(samples.length + 2 * SIZE);
  padded.set(samples, SIZE);
  eachSpectrum(padded, padded, SIZE, HOP, (_, power) => {
    frames.push(
      Float64Array.from({ length: BANDS }, (_, band) => {
        let sum = 0;
        for (let k = bins[band]; k < Math.max(bins[band] + 1, bins[band + 1]); k++) sum += power[k];
        return sum;
      }),
    );
  });
  const slices = SLICES.slice(0, -1).flatMap((from, i) =>
    from < length - 0.005 ? [[from, Math.min(length, SLICES[i + 1])]] : [],
  );
  const bands = slices.map(([from, to]) => {
    const each = starts.map((start) => {
      const at = (seconds: number) =>
        Math.round(((start + seconds) * rate + SIZE - SIZE / 4) / HOP);
      const part = frames.slice(at(from), Math.max(at(from) + 1, at(to)));
      const before = clean ? frames[Math.max(0, at(-0.03))] : undefined;
      return Float64Array.from({ length: BANDS }, (_, band) => {
        if (EDGES[band + 1] <= range[0] || EDGES[band] >= range[1]) return 0;
        const heard = part.reduce((sum, row) => sum + row[band], 0) / Math.max(1, part.length);
        return Math.max(0, heard - (before?.[band] ?? 0));
      });
    });
    // The middle one of the notes, so that another sound over one of them does not count
    return Float64Array.from({ length: BANDS }, (_, band) => median(each.map((row) => row[band])));
  });
  const loudest = Math.max(1e-12, ...bands.flatMap((row) => [...row]));
  return {
    bands: bands.map((row) => row.map((value) => 10 * Math.log10(value / loudest + 1e-9))),
  };
}

export interface Likeness {
  /** Decibels that the two are apart in all, less is better */
  distance: number;
  /** Apart in the spectrum of the whole note, and in how the level moves over time */
  spectrum: number;
  time: number;
  /** Octaves that the middle of the spectrum is above the wanted sound */
  brightness: number;
}

const power = (row: Float64Array) => row.reduce((sum, value) => sum + 10 ** (value / 10), 0);
const db = (value: number) => 10 * Math.log10(value + 1e-9);

export function likeness(candidate: NoteShape, wanted: NoteShape): Likeness {
  const slices = Math.min(candidate.bands.length, wanted.bands.length);
  const envelope = ({ bands }: NoteShape) => {
    const row = Float64Array.from({ length: BANDS }, (_, band) => {
      let sum = 0;
      for (let i = 0; i < slices; i++) sum += 10 ** (bands[i][band] / 10);
      return db(sum / slices);
    });
    const top = Math.max(...row);
    return row.map((value) => Math.max(-FLOOR, value - top));
  };
  const [a, b] = [envelope(candidate), envelope(wanted)];
  // A band that is silent in both, or outside the range, has no weight.
  const weights = b.map((value, band) => 1 + Math.max(value, a[band]) / FLOOR);
  const total = weights.reduce((sum, value) => sum + value, 0);
  const shift = a.reduce((sum, value, i) => sum + weights[i] * (value - b[i]), 0) / total;
  const spectrum = Math.sqrt(
    a.reduce((sum, value, i) => sum + weights[i] * (value - b[i] - shift) ** 2, 0) / total,
  );
  const curve = ({ bands }: NoteShape) => {
    const row = bands.slice(0, slices).map((slice) => db(power(slice)));
    const top = Math.max(...row);
    return row.map((value) => Math.max(-40, value - top));
  };
  const [x, y] = [curve(candidate), curve(wanted)];
  const time = Math.sqrt(x.reduce((sum, value, i) => sum + (value - y[i]) ** 2, 0) / slices);
  const center = (row: Float64Array) => {
    const values = row.map((value) => 10 ** (value / 20));
    const all = values.reduce((sum, value) => sum + value, 0);
    return values.reduce((sum, value, i) => sum + value * i, 0) / all;
  };
  const octaves = ((center(a) - center(b)) / BANDS) * Math.log2(EDGES.at(-1)! / EDGES[0]);
  return {
    distance: Math.hypot(spectrum, 0.7 * time),
    spectrum,
    time,
    brightness: octaves,
  };
}

/** The settings of the controls with which a drum comes closest, turned one at a time */
export function closestShape(
  controls: readonly DrumControl[],
  distance: (shape: DrumShape) => number,
): DrumShape {
  let shape: DrumShape = {};
  let best = distance(shape);
  // Rough steps over the whole range first, then finer ones around the best place
  for (const pass of [0, 1, 2])
    for (const control of controls) {
      const from = shape[control] ?? DRUM_SETTINGS[control].initial;
      const factor = DRUM_SETTINGS[control].initial === 1;
      const steps =
        pass === 0
          ? factor
            ? [0.35, 0.5, 0.7, 1.4, 2, 2.8, 4]
            : [-12, -9, -6, -4, -2, 2, 4, 6, 9, 12]
          : factor
            ? [0.8, 0.9, 1.1, 1.25].map((step) => Math.min(4, Math.max(0.25, from * step)))
            : [-1, -0.5, 0.5, 1].map((step) => Math.min(12, Math.max(-12, from + step)));
      for (const amount of steps) {
        const tried = { ...shape, [control]: Math.round(amount * 100) / 100 };
        const apart = distance(tried);
        // A control stays where it is unless it is worth turning.
        if (apart < best - 0.05) [shape, best] = [tried, apart];
      }
    }
  return turnedShapes({ 0: shape })[0] ?? {};
}
