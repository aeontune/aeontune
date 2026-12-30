import { eachSpectrum, median } from './spectrum.js';
import { noteName } from './transcribe-line.js';
import type { Grid } from './transcription.js';

/** Chords for each beat, half bar or bar, with the notes that sound in them */

/** The rate that the samples have to have */
export const CHORD_RATE = 12_000;
const SIZE = 4096;
const HOP = 512;
const LOW = 33;
const HIGH = 88;

interface Shape {
  suffix: string;
  /** Weight of each interval */
  notes: readonly (readonly [interval: number, weight: number])[];
  /** What a rarer chord has to be better by */
  cost: number;
}

const SHAPES: readonly Shape[] = [
  {
    suffix: '',
    notes: [
      [0, 1],
      [4, 0.9],
      [7, 0.85],
    ],
    cost: 0,
  },
  {
    suffix: 'm',
    notes: [
      [0, 1],
      [3, 0.9],
      [7, 0.85],
    ],
    cost: 0,
  },
  {
    suffix: '7',
    notes: [
      [0, 1],
      [4, 0.9],
      [7, 0.8],
      [10, 0.7],
    ],
    cost: 0.035,
  },
  {
    suffix: 'm7',
    notes: [
      [0, 1],
      [3, 0.9],
      [7, 0.8],
      [10, 0.7],
    ],
    cost: 0.03,
  },
  {
    suffix: 'maj7',
    notes: [
      [0, 1],
      [4, 0.9],
      [7, 0.8],
      [11, 0.7],
    ],
    cost: 0.035,
  },
  {
    suffix: 'sus2',
    notes: [
      [0, 1],
      [2, 0.9],
      [7, 0.9],
    ],
    cost: 0.05,
  },
  {
    suffix: 'sus4',
    notes: [
      [0, 1],
      [5, 0.9],
      [7, 0.9],
    ],
    cost: 0.05,
  },
  {
    suffix: 'dim',
    notes: [
      [0, 1],
      [3, 0.9],
      [6, 0.9],
    ],
    cost: 0.06,
  },
  {
    suffix: 'aug',
    notes: [
      [0, 1],
      [4, 0.9],
      [8, 0.9],
    ],
    cost: 0.08,
  },
];

const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export interface HeardChord {
  /** Bar and beat from 1 */
  bar: number;
  beat: number;
  /** Length in bars */
  bars: number;
  /** As `chords` of the song kit takes it, such as `Am7` */
  name: string;
  /** How well the notes fit, up to 1, and by how much the next chord fits worse */
  fit: number;
  margin: number;
  /** The lowest strong note */
  bass?: string;
  /** The notes that sound in most of the time, low to high */
  pitches: number[];
}

export interface ChordTranscription {
  kind: 'chords';
  bpm: number;
  chords: HeardChord[];
}

export interface ChordOptions {
  /** Units of a bar: 4 for each beat, 2 for each half bar, 1 for each bar */
  perBar?: 1 | 2 | 4;
  /** What a change of the chord has to be better by */
  hold?: number;
}

/** How strong each note from LOW to HIGH is in each frame, without the overtones of lower notes */
function notesOf(samples: Float32Array): Float64Array[] {
  const rows: Float64Array[] = [];
  eachSpectrum(samples, samples, SIZE, HOP, (_, power) => {
    const row = new Float64Array(HIGH - LOW + 1);
    for (let k = 2; k < power.length - 1; k++) {
      if (power[k] < power[k - 1] || power[k] <= power[k + 1] || power[k] < 1e-14) continue;
      // Low notes are closer to each other than the bins, so the peak is found between them.
      const [left, top, right] = [power[k - 1], power[k], power[k + 1]].map((value) =>
        Math.log(value + 1e-20),
      );
      const exact = k + (0.5 * (left - right)) / (left - 2 * top + right);
      const note = Math.round(69 + 12 * Math.log2((exact * CHORD_RATE) / SIZE / 440)) - LOW;
      if (note >= 0 && note < row.length) row[note] = Math.max(row[note], Math.sqrt(power[k]));
    }
    // From low to high, each note takes away what its overtones may add above it.
    for (let i = 0; i < row.length; i++)
      for (const [up, share] of [
        [12, 0.45],
        [19, 0.35],
        [24, 0.25],
        [28, 0.2],
        [31, 0.15],
      ])
        if (i + up < row.length) row[i + up] = Math.max(0, row[i + up] - share * row[i]);
    rows.push(row);
  });
  return rows;
}

export function transcribeChords(
  samples: Float32Array,
  grid: Grid,
  { perBar = 2, hold = 0.06 }: ChordOptions = {},
): ChordTranscription {
  const rows = notesOf(samples);
  const length = 240 / grid.bpm / perBar;
  const units = Array.from({ length: grid.bars * perBar }, (_, unit) => {
    const from = grid.bar1 + unit * length;
    // The window reaches into the chord before, so its first part counts less.
    const start = Math.max(
      0,
      Math.round(((from + Math.min(0.12, length * 0.2)) * CHORD_RATE) / HOP),
    );
    const end = Math.max(start + 1, Math.round(((from + length - 0.06) * CHORD_RATE) / HOP));
    const part = rows.slice(start, end);
    return Float64Array.from({ length: HIGH - LOW + 1 }, (_, i) =>
      part.length ? median(part.map((row) => row[i])) : 0,
    );
  });
  const loudest = Math.max(1e-9, ...units.map((unit) => Math.max(...unit)));
  const names = ROOTS.flatMap((root, index) =>
    SHAPES.map((shape) => ({ root: index, shape, name: root + shape.suffix })),
  );
  const scores = units.map((unit) => {
    const peak = Math.max(...unit);
    if (peak < loudest * 0.01) return undefined;
    const classes = new Float64Array(12);
    unit.forEach((value, i) => (classes[(LOW + i) % 12] += Math.sqrt(value / peak)));
    const size = Math.sqrt(classes.reduce((sum, value) => sum + value * value, 0));
    const low = unit.findIndex((value, i) => LOW + i < 60 && value > 0.3 * peak);
    const bass = low < 0 ? undefined : LOW + low;
    const fits = names.map(({ root, shape }) => {
      let sum = 0;
      let norm = 0;
      for (const [interval, weight] of shape.notes) {
        sum += weight * classes[(root + interval) % 12];
        norm += weight * weight;
      }
      return (
        sum / (size * Math.sqrt(norm)) -
        shape.cost +
        (bass !== undefined && bass % 12 === root ? 0.07 : 0)
      );
    });
    return { fits, bass, unit, peak };
  });

  // The best path: a new chord has to fit better by `hold` to be a change.
  const totals: number[][] = [];
  const back: number[][] = [];
  scores.forEach((score, unit) => {
    const before = totals[unit - 1];
    const best = before ? before.indexOf(Math.max(...before)) : 0;
    totals.push([]);
    back.push([]);
    names.forEach((_, chord) => {
      const stay = before ? before[chord] : 0;
      const change = before ? before[best] - hold : 0;
      totals[unit].push(Math.max(stay, change) + (score?.fits[chord] ?? 0));
      back[unit].push(stay >= change ? chord : best);
    });
  });
  const path: number[] = [];
  let at = totals.length ? totals.at(-1)!.indexOf(Math.max(...totals.at(-1)!)) : 0;
  for (let unit = totals.length - 1; unit >= 0; unit--) {
    path[unit] = at;
    at = back[unit][at];
  }

  const chords: (HeardChord & { units: number[] })[] = [];
  scores.forEach((score, unit) => {
    if (!score) return;
    const { name } = names[path[unit]];
    const last = chords.at(-1);
    if (last?.name === name && last.units.at(-1) === unit - 1) last.units.push(unit);
    else
      chords.push({
        bar: Math.floor(unit / perBar) + 1,
        beat: ((unit % perBar) * 4) / perBar + 1,
        bars: 0,
        name,
        fit: 0,
        margin: 0,
        pitches: [],
        units: [unit],
      });
  });
  const mean = (values: readonly number[]) =>
    values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return {
    kind: 'chords',
    bpm: grid.bpm,
    chords: chords.map(({ units: list, ...chord }) => {
      const own = list.map((unit) => scores[unit]!);
      const chosen = path[list[0]];
      const fits = names.map((_, index) => mean(own.map(({ fits }) => fits[index])));
      const next = Math.max(...fits.filter((_, index) => index !== chosen));
      const basses = own.flatMap(({ bass }) => (bass === undefined ? [] : [bass]));
      const pitches = Array.from({ length: HIGH - LOW + 1 }, (_, i) => i).filter(
        (i) => own.filter(({ unit, peak }) => unit[i] > 0.2 * peak).length * 2 > own.length,
      );
      return {
        ...chord,
        bars: list.length / perBar,
        fit: Number(fits[chosen].toFixed(2)),
        margin: Number((fits[chosen] - next).toFixed(2)),
        ...(basses.length && { bass: noteName(median(basses)) }),
        pitches: pitches.map((i) => LOW + i),
      };
    }),
  };
}

export function chordTable({ chords }: ChordTranscription) {
  const rows = chords.map(
    ({ bar, beat, bars, name, fit, margin, bass, pitches }) =>
      `${`${bar}.${beat}`.padStart(6)}  ${String(bars).padStart(4)}  ${name.padEnd(6)} ` +
      `${fit.toFixed(2)} ${`+${Math.max(0, margin).toFixed(2)}`}  ${(bass ?? '-').padEnd(4)} ${pitches.map(noteName).join(' ')}`,
  );
  return [
    'Bar.beat  bars  chord, fit and lead over the next chord, lowest note, notes that sound',
    ...rows,
    '',
    'For the song kit, without the gaps where nothing sounds:',
    chords.map(({ name, bars }) => `['${name}', ${bars}]`).join(', '),
  ].join('\n');
}
