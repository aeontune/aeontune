import type { Transcription } from './example-song-kit.js';
import { bandBins, eachSpectrum, logEdges, median, percentile } from './spectrum.js';
import { findPatterns, orderText, TICKS_PER_BAR } from './transcription.js';
import type { Grid, HeardNote, Unit } from './transcription.js';

/*
 * Drums to notes. The attack on every sixteenth is a spectrum: what gets louder there in 40 bands.
 * A few drums explain all of these spectra together, so hits that sound at the same time come
 * apart. The drums start from a rough idea of a kick, a snare, a hat and a tom and learn how they
 * sound in this recording. It is a non-negative matrix factorization with templates.
 */

export const DRUM_PITCHES = {
  kick: 36,
  snare: 38,
  clap: 39,
  closed: 42,
  open: 46,
  crash: 49,
  tomLow: 41,
  tomMid: 45,
  tomHigh: 48,
  perc: 63,
} as const;
export type Drum = keyof typeof DRUM_PITCHES;

export interface DrumOptions {
  /** Attacks below this share of the typical one of a drum are left out */
  threshold?: number;
  /** How much two bars may differ and still be one pattern */
  merge?: number;
  /** Drums to look for. All of them without it. */
  only?: readonly ('kick' | 'snare' | 'hat' | 'tom')[];
}

export interface DrumTranscription extends Transcription {
  kind: 'drums';
  bpm: number;
  /** Milliseconds that the hits on the beat are behind the grid */
  offsetMs: number;
  /** Ticks that every second sixteenth is late, which the notes have already */
  swingTicks: number;
  /** For each drum: its hits, and its typical level against the loudest drum in dB */
  drums: Partial<Record<Drum, { pitch: number; hits: number; levelDb: number }>>;
  /** Body of the snare against its noise in dB. A clap has little body. */
  bodyDb?: number;
}

const SIZE = 1024;
const HOP_SECONDS = 0.005;
const BANDS = 40;
const EDGES = logEdges(30, 16_000, BANDS);
const CENTERS = Array.from({ length: BANDS }, (_, i) => Math.sqrt(EDGES[i] * EDGES[i + 1]));

const PARTS = ['kick', 'snare', 'hat', 'tom'] as const;
type Part = (typeof PARTS)[number];

/** Rough spectra by frequency, as amplitudes */
const ROUGH: Record<Part, (hz: number) => number> = {
  kick: (hz) => (hz < 130 ? 1 : hz < 260 ? 0.25 : hz < 6000 ? 0.05 : 0.01),
  snare: (hz) => (hz < 130 ? 0.02 : hz < 400 ? 0.7 : hz < 1000 ? 0.45 : hz < 9000 ? 0.7 : 0.35),
  hat: (hz) => (hz < 1500 ? 0.005 : hz < 5000 ? 0.12 : 1),
  tom: (hz) => (hz < 80 ? 0.1 : hz < 700 ? 1 : hz < 1500 ? 0.15 : 0.02),
};
/** How much of its rough spectrum a drum keeps when it has learned */
const KEEP = 0.25;
const ROUNDS = 150;

interface Bands {
  /** Amplitude of each band, frame by frame */
  levels: Float32Array[];
  /** How fast the bands get louder, all together */
  rise: Float32Array;
  hop: number;
}

function bandLevels(samples: Float32Array, rate: number): Bands {
  const hop = Math.round(rate * HOP_SECONDS);
  const bins = bandBins(EDGES, SIZE, rate);
  const levels: Float32Array[] = [];
  eachSpectrum(samples, samples, SIZE, hop, (_, power) => {
    const row = new Float32Array(BANDS);
    for (let band = 0; band < BANDS; band++) {
      let sum = 0;
      for (let k = bins[band]; k < bins[band + 1]; k++) sum += power[k];
      row[band] = Math.sqrt(sum);
    }
    levels.push(row);
  });
  // Every band counts by its own loudness, or the kick would drown the hats.
  const loud = Array.from({ length: BANDS }, (_, band) =>
    Math.max(1e-5, percentile(levels.map((row) => row[band]), 0.98)),
  );
  const rise = new Float32Array(levels.length);
  for (let t = 3; t < levels.length; t++)
    for (let band = 0; band < BANDS; band++)
      rise[t] += Math.max(0, levels[t][band] - levels[t - 3][band]) / loud[band] / BANDS;
  return { levels, rise, hop: hop / rate };
}

/** Where the attacks near every even and every odd step are, in steps from the grid */
function timing(bands: Bands, grid: Grid) {
  const step = 240 / grid.bpm / grid.steps;
  const floor = percentile(bands.rise, 0.9);
  const cells = 41;
  return [0, 1].map((side) => {
    const sums = new Float64Array(cells);
    for (let slot = side; slot < grid.bars * grid.steps; slot += 2)
      for (let cell = 0; cell < cells; cell++) {
        // From 0.35 of a step before the grid to 0.45 behind it
        const at = grid.bar1 + (slot - 0.35 + (0.8 * cell) / (cells - 1)) * step;
        const value = bands.rise[Math.round(at / bands.hop)] ?? 0;
        if (value > floor) sums[cell] += value - floor;
      }
    const smooth = sums.map((value, i) => value + 0.6 * ((sums[i - 1] ?? 0) + (sums[i + 1] ?? 0)));
    const best = smooth.indexOf(Math.max(...smooth));
    let weight = 0;
    let sum = 0;
    for (let i = Math.max(0, best - 3); i <= Math.min(cells - 1, best + 3); i++) {
      weight += sums[i];
      sum += sums[i] * i;
    }
    // The spectrum looks 10 ms ahead, and the rise is over 15 ms.
    return weight ? { at: -0.35 + (0.8 * (sum / weight)) / (cells - 1), weight } : undefined;
  });
}

interface Slot {
  /** What gets louder, band by band */
  attack: Float64Array;
  frame: number;
}

function attacks(bands: Bands, grid: Grid, late: readonly number[]): Slot[] {
  const step = 240 / grid.bpm / grid.steps;
  const { levels, rise, hop } = bands;
  const reach = Math.min(0.03, step * 0.3);
  return Array.from({ length: grid.bars * grid.steps }, (_, slot) => {
    const center = grid.bar1 + (slot + late[slot % 2]) * step;
    let frame = Math.max(0, Math.round(center / hop));
    for (let t = Math.ceil((center - reach) / hop); t <= (center + reach) / hop; t++)
      if ((rise[t] ?? 0) > (rise[frame] ?? 0)) frame = t;
    const attack = new Float64Array(BANDS);
    for (let band = 0; band < BANDS; band++) {
      let after = 0;
      for (let t = frame - 1; t <= frame + 3; t++) after = Math.max(after, levels[t]?.[band] ?? 0);
      let before = 0;
      for (let t = frame - 7; t < frame - 4; t++) before += (levels[t]?.[band] ?? 0) / 3;
      attack[band] = Math.max(0, after - before);
    }
    return { attack, frame };
  });
}

/** How much of each drum is in each attack, with spectra that adapt to the recording */
function explain(slots: readonly Slot[], parts: readonly Part[]) {
  const loud = Array.from({ length: BANDS }, (_, band) =>
    percentile(slots.map(({ attack }) => attack[band]), 0.97),
  );
  const top = Math.max(...loud, 1e-9);
  // Weak bands are raised by half of what they lack, so that hats count beside kicks.
  const weight = loud.map((value) => 1 / Math.sqrt(Math.max(value, top * 1e-3) * top));
  const data = slots.map(({ attack }) => attack.map((value, band) => value * weight[band]));
  const unit = (values: Float64Array) => {
    const size = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) || 1;
    return values.map((value) => value / size);
  };
  const rough = parts.map((part) =>
    unit(
      Float64Array.from(CENTERS, (hz, band) => ROUGH[part](hz) * Math.max(loud[band], top * 1e-3) * weight[band]),
    ),
  );
  let spectra = rough.map((values) => values.slice());
  const amounts = slots.map(() => new Float64Array(parts.length).fill(1));
  const solve = (rounds: number) => {
    const inner = spectra.map((a) => spectra.map((b) => a.reduce((sum, value, i) => sum + value * b[i], 0)));
    data.forEach((row, slot) => {
      const amount = amounts[slot];
      const wanted = spectra.map((values) => values.reduce((sum, value, i) => sum + value * row[i], 0));
      for (let round = 0; round < rounds; round++)
        for (let part = 0; part < parts.length; part++) {
          // Coordinate descent, which ends at exact zeros
          let rest = wanted[part];
          for (let other = 0; other < parts.length; other++)
            if (other !== part) rest -= inner[part][other] * amount[other];
          amount[part] = Math.max(0, rest);
        }
    });
  };
  solve(20);
  for (let round = 0; round < ROUNDS; round++) {
    const top_ = parts.map(() => new Float64Array(BANDS));
    const bottom = parts.map(() => new Float64Array(BANDS));
    data.forEach((row, slot) => {
      const amount = amounts[slot];
      for (let band = 0; band < BANDS; band++) {
        let model = 1e-9;
        for (let part = 0; part < parts.length; part++) model += amount[part] * spectra[part][band];
        for (let part = 0; part < parts.length; part++) {
          top_[part][band] += amount[part] * row[band];
          bottom[part][band] += amount[part] * model;
        }
      }
    });
    const keep = Math.max(KEEP, 1 - (2 * round) / ROUNDS);
    spectra = spectra.map((values, part) => {
      const learned = unit(
        values.map((value, band) => (value * top_[part][band]) / (bottom[part][band] + 1e-12)),
      );
      return unit(learned.map((value, band) => keep * rough[part][band] + (1 - keep) * value));
    });
    solve(4);
  }
  solve(30);
  /** Amplitude of a drum in an attack without the weights */
  const strength = spectra.map((values) =>
    Math.sqrt(values.reduce((sum, value, band) => sum + (value / weight[band]) ** 2, 0)),
  );
  return amounts.map((amount) => amount.map((value, part) => value * strength[part]));
}

/** The strongest frequency of an attack between 70 and 1500 Hz */
function pitchOf(samples: Float32Array, rate: number, seconds: number) {
  const size = 4096;
  const from = Math.max(0, Math.round((seconds + 0.01) * rate));
  const part = samples.slice(from, from + size);
  let best = 0;
  let found = 0;
  eachSpectrum(part, part, size, size / 2, (frame, power) => {
    if (frame !== 1) return;
    for (let k = Math.ceil((70 * size) / rate); k < (1500 * size) / rate; k++)
      if (power[k] > best) {
        best = power[k];
        found = (k * rate) / size;
      }
  });
  return found;
}

export function transcribeDrums(
  samples: Float32Array,
  rate: number,
  grid: Grid,
  { threshold = 0.22, merge = 0.12, only }: DrumOptions = {},
): DrumTranscription {
  const bands = bandLevels(samples, rate);
  const [even, odd] = timing(bands, grid);
  // Too few hits between the eighths tell nothing about a swing.
  const swings = grid.steps === 16 && odd && even && odd.weight > 0.04 * even.weight;
  const late = [even?.at ?? 0, swings ? odd.at : (even?.at ?? 0)];
  const slots = attacks(bands, grid, late);
  const parts = PARTS.filter((part) => !only || only.includes(part));
  const amounts = explain(slots, parts);
  const step = 240 / grid.bpm / grid.steps;
  const stepTicks = TICKS_PER_BAR / grid.steps;
  const swing = swings ? Math.round((odd.at - even.at) * stepTicks) : 0;
  // Less than 8 ms is the inaccuracy of the measurement.
  const swingTicks = Math.abs((swing / stepTicks) * step) < 0.008 ? 0 : swing;

  const reference = parts.map((_, part) => {
    const values = amounts.map((amount) => amount[part]).filter((value) => value > 0);
    const loud = percentile(values, 0.97);
    // The typical hit: the middle of those that are not far below the loud ones.
    return median(values.filter((value) => value > 0.4 * loud));
  });
  const loudest = Math.max(...reference, 1e-9);
  const hits: { slot: number; drum: Drum; amount: number; part: number }[] = [];
  const high = CENTERS.findIndex((hz) => hz > 6500);
  const highLevel = (frame: number) => {
    let sum = 0;
    for (let band = high; band < BANDS; band++) sum += (bands.levels[frame]?.[band] ?? 0) ** 2;
    return Math.sqrt(sum);
  };
  const body: number[] = [];
  slots.forEach(({ attack, frame }, slot) => {
    parts.forEach((part, index) => {
      const amount = amounts[slot][index];
      if (reference[index] < loudest * 0.012 || amount < threshold * reference[index]) return;
      let drum: Drum = part === 'kick' ? 'kick' : 'snare';
      if (part === 'snare') {
        const range = (from: number, to: number) =>
          attack.reduce((sum, value, i) => sum + (CENTERS[i] > from && CENTERS[i] < to ? value ** 2 : 0), 0);
        if (amount > 0.5 * reference[index])
          body.push(10 * Math.log10((range(140, 420) + 1e-12) / (range(900, 7000) + 1e-12)));
      }
      if (part === 'hat') {
        const peak = Math.max(...[0, 1, 2, 3].map((t) => highLevel(frame + t)));
        const before = highLevel(frame - 5);
        const left = (seconds: number) =>
          Math.max(0, highLevel(frame + Math.round(seconds / bands.hop)) - before * 0.5) / peak;
        const long = [0.25, 0.3, 0.35].map(left);
        drum = Math.min(...long) > 0.3 && amount > reference[index]
          ? 'crash'
          : (left(0.07) + left(0.085)) / 2 > 0.36
            ? 'open'
            : 'closed';
      }
      if (part === 'tom') {
        const hz = pitchOf(samples, rate, frame * bands.hop);
        drum = hz < 115 ? 'tomLow' : hz < 180 ? 'tomMid' : hz < 330 ? 'tomHigh' : 'perc';
      }
      hits.push({ slot, drum, amount, part: index });
    });
  });
  const bodyDb = body.length ? median(body) : undefined;
  const clap = bodyDb !== undefined && bodyDb < -9;
  const units: Unit[] = Array.from({ length: grid.bars }, (_, bar) => ({ bar: bar + 1, bars: 1, notes: [] }));
  const drums: DrumTranscription['drums'] = {};
  for (const { slot, drum: heard, amount, part } of hits) {
    const drum = heard === 'snare' && clap ? 'clap' : heard;
    const place = slot % grid.steps;
    const note: HeardNote = {
      tick: Math.round(place * stepTicks) + (place % 2 ? swingTicks : 0),
      ticks: 60,
      pitch: DRUM_PITCHES[drum],
      velocity: Math.max(15, Math.min(127, Math.round((100 * amount) / reference[part]))),
      drum,
    };
    units[Math.floor(slot / grid.steps)].notes.push(note);
    const known = (drums[drum] ??= {
      pitch: DRUM_PITCHES[drum],
      hits: 0,
      levelDb: Number((20 * Math.log10(reference[part] / loudest)).toFixed(1)),
    });
    known.hits++;
  }
  return {
    kind: 'drums',
    bpm: grid.bpm,
    // The rise is measured between frames 15 ms apart.
    offsetMs: Number((late[0] * step * 1000).toFixed(1)),
    swingTicks,
    drums,
    ...(bodyDb !== undefined && { bodyDb: Number(bodyDb.toFixed(1)) }),
    ...findPatterns(units, merge),
  };
}

const MARKS: readonly (readonly [number, string])[] = [
  [112, 'X'],
  [82, 'x'],
  [58, 'o'],
  [0, 'g'],
];

/** The hits of a pattern as the rows that `hits` of the song kit reads */
export function drumRow(notes: readonly HeardNote[], drum: string, steps = 16) {
  const row = new Array<string>(steps).fill('.');
  for (const note of notes)
    if (note.drum === drum)
      row[Math.min(steps - 1, Math.floor((note.tick + 0.35 * (TICKS_PER_BAR / steps)) / (TICKS_PER_BAR / steps)))] =
        MARKS.find(([velocity]) => note.velocity >= velocity)![1];
  return row.join('').replace(/(.{4})(?=.)/g, '$1 ');
}

export function drumTable(result: DrumTranscription, steps = 16) {
  const { drums, patterns, order, swingTicks, offsetMs, bodyDb } = result;
  const percent = 50 + (50 * swingTicks) / (TICKS_PER_BAR / 8);
  return [
    `Hits on the beat are ${offsetMs.toFixed(0)} ms behind the grid. Swing ${swingTicks} ticks (${percent.toFixed(0)} %).`,
    ...Object.entries(drums).map(
      ([drum, { pitch, hits, levelDb }]) =>
        `${drum.padEnd(8)} pitch ${pitch}  ${String(hits).padStart(5)} hits  ${levelDb.toFixed(0).padStart(4)} dB`,
    ),
    ...(bodyDb === undefined
      ? []
      : [`Snare or clap: body ${bodyDb.toFixed(0)} dB against noise, below -9 dB is taken as a clap`]),
    '',
    `${patterns.length} patterns in ${order.length} bars that play (X accent, x hit, o soft, g ghost)`,
    ...patterns.flatMap(({ name, notes }) => {
      const count = order.filter(({ pattern }) => pattern === name).length;
      const kinds = Object.keys(DRUM_PITCHES).filter((drum) =>
        notes.some((note) => note.drum === drum),
      );
      return [
        `${name} (${count} bars)`,
        ...kinds.map((drum) => `  ${drum.padEnd(8)} ${drumRow(notes, drum, steps)}`),
      ];
    }),
    '',
    `Order: ${orderText(result)}`,
  ].join('\n');
}
