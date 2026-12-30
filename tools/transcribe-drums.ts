import type { Transcription } from './example-song-kit.js';
import { bandBins, eachSpectrum, logEdges, median, percentile } from './spectrum.js';
import { findPatterns, orderText, TICKS_PER_BAR } from './transcription.js';
import type { Grid, HeardNote, Unit } from './transcription.js';

/*
 * Drums to notes. For every sixteenth, the attack is what gets louder there in 40 bands. Drums
 * have their place in the spectrum: a kick below 110 Hz, the body of a snare around 250 Hz, a clap
 * around 1 kHz and hats above 6.5 kHz. What one drum leaks into the place of another is learned
 * from the hits where it is alone, and taken away.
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
  only?: readonly Part[];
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
}

const SIZE = 1024;
const HOP_SECONDS = 0.005;
const BANDS = 40;
const EDGES = logEdges(30, 16_000, BANDS);

export const PARTS = ['kick', 'snare', 'clap', 'hat', 'tom'] as const;
export type Part = (typeof PARTS)[number];

/** The widest gap between small and large values, as the place to tell two kinds apart */
function split(values: readonly number[], low: number, high: number): number | undefined {
  const sorted = [low, ...values.filter((value) => value > low && value < high), high].sort(
    (a, b) => a - b,
  );
  let best = 0;
  let place: number | undefined;
  for (let i = 1; i < sorted.length; i++) {
    const gap = Math.log(sorted[i] / sorted[i - 1]);
    if (gap > best) {
      best = gap;
      place = Math.sqrt(sorted[i] * sorted[i - 1]);
    }
  }
  return best > Math.log(1.25) ? place : undefined;
}

interface Bands {
  /** Amplitude of each band, frame by frame */
  levels: Float32Array[];
  /** The middle of each band in Hz. Low bands are single bins, wider than the edges say. */
  centers: number[];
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
    Math.max(
      1e-5,
      percentile(
        levels.map((row) => row[band]),
        0.98,
      ),
    ),
  );
  const rise = new Float32Array(levels.length);
  for (let t = 3; t < levels.length; t++)
    for (let band = 0; band < BANDS; band++)
      rise[t] += Math.max(0, levels[t][band] - levels[t - 3][band]) / loud[band] / BANDS;
  const centers = Array.from(
    { length: BANDS },
    (_, band) => (((bins[band] + bins[band + 1] - 1) / 2) * rate) / SIZE,
  );
  return { levels, centers, rise, hop: hop / rate };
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
      // A kick can start high and reach its low tone 40 ms later.
      const last = frame + (bands.centers[band] < 200 ? 8 : 3);
      for (let t = frame - 1; t <= last; t++) after = Math.max(after, levels[t]?.[band] ?? 0);
      let before = 0;
      for (let t = frame - 7; t < frame - 4; t++) before += (levels[t]?.[band] ?? 0) / 3;
      attack[band] = Math.max(0, after - before);
    }
    return { attack, frame };
  });
}

/** The places of the drums in the spectrum, in Hz */
const RANGES = {
  low: [30, 110],
  body: [150, 380],
  middle: [600, 1700],
  noise: [2400, 6000],
  high: [6500, 16_000],
} as const;

/** The share of `other` that a drum brings with it, by the hits where it brings the least */
function leak(other: Float64Array, own: Float64Array) {
  const loud = percentile(own.filter(Boolean), 0.9);
  const shares = Array.from(own, (value, i) => (value > 0.4 * loud ? other[i] / value : NaN));
  return percentile(shares.filter(Number.isFinite), 0.2);
}

/** What is left of an attack without the leaks of other drums. Sounds add up as powers. */
const without = (value: number, ...leaks: number[]) =>
  Math.sqrt(Math.max(0, value ** 2 - leaks.reduce((sum, item) => sum + (1.2 * item) ** 2, 0)));

/** How much of each drum is in each attack */
function explain(
  slots: readonly Slot[],
  centers: readonly number[],
  steps: number,
): Record<Part, Float64Array> {
  const [low, body, middle, noise, high] = Object.values(RANGES).map(([from, to]) =>
    Float64Array.from(slots, ({ attack }) =>
      Math.sqrt(
        attack.reduce(
          (sum, value, i) => sum + (centers[i] >= from && centers[i] < to ? value ** 2 : 0),
          0,
        ),
      ),
    ),
  );
  const [hatBody, hatMiddle, hatNoise] = [leak(body, high), leak(middle, high), leak(noise, high)];
  // A kick often plays with a hat, whose sound is not a leak of the kick.
  const hatless = (range: Float64Array, share: number) =>
    range.map((value, i) => without(value, share * high[i]));
  const [kickBody, kickMiddle, kickNoise] = [
    leak(hatless(body, hatBody), low),
    leak(hatless(middle, hatMiddle), low),
    leak(hatless(noise, hatNoise), low),
  ];
  // A snare and a clap both have more noise than the hats and the kick bring.
  const backbeat = noise.map((value, i) => {
    const rest = without(value, hatNoise * high[i], kickNoise * low[i]);
    const lower = without(middle[i], hatMiddle * high[i], kickMiddle * low[i]);
    const deep = without(body[i], hatBody * high[i], kickBody * low[i]);
    // The body helps where the noise is hard to tell from a hat. Without any noise it is a tom.
    return Math.hypot(rest, lower, rest > 0.12 * deep ? 0.5 * deep : 0);
  });
  const isBack = hit(backbeat);
  const out = Object.fromEntries(
    PARTS.map((part) => [part, new Float64Array(slots.length)]),
  ) as Record<Part, Float64Array>;
  // A snare reaches below 110 Hz too, but it is louder above.
  low.forEach((value, i) => (out.kick[i] = value > 0.47 * body[i] ? value : 0));
  backbeat.forEach((value, i) => {
    const deep = without(body[i], hatBody * high[i], kickBody * low[i]);
    if (!isBack(i)) {
      out.tom[i] = deep;
      return;
    }
    // The middle against the noise is about 3 dB in a clap and -6 dB or less in a snare. Without
    // any noise it is a drum that rings, such as a conga.
    if (noise[i] < 0.25 * middle[i]) out.tom[i] = Math.hypot(deep, middle[i]);
    else if (middle[i] > 0.8 * noise[i] && deep < 1.5 * middle[i]) out.clap[i] = value;
    else out.snare[i] = value;
  });
  // The hats of the steps where no snare or clap has noise of its own
  const alone = high.filter((_, i) => !isBack(i));
  const typical = hit(alone, 0.18);
  const plays = high.map((_, i) => Number(!isBack(i) && typical.of(high[i])));
  const own = leak(high, backbeat);
  high.forEach((value, i) => {
    if (!isBack(i)) {
      out.hat[i] = value;
      return;
    }
    // Under a snare a hat is hard to hear. It is there where the same beat has one elsewhere.
    let same = 0;
    let all = 0;
    for (let other = i % 4; other < high.length; other += 4)
      if (Math.abs(other - i) <= 2 * steps && !isBack(other)) {
        all++;
        same += plays[other];
      }
    const rest = without(value, own * backbeat[i]);
    if (rest > 0.5 * typical.middle || (all && same * 2 > all && value > 0.5 * typical.middle))
      out.hat[i] = Math.min(value, typical.middle);
  });
  return out;
}

/** Tells the hits of a drum from what is left of others, by a gap between the two if there is one */
function hit(values: Float64Array, threshold = 0.22) {
  const some = values.filter((value) => value > 0);
  const loud = percentile(some, 0.97);
  const middle = median(some.filter((value) => value > 0.4 * loud));
  const lowest = threshold * middle;
  const limit = split(Array.from(some), lowest, 0.45 * middle) ?? lowest;
  const of = (value: number) => value >= limit && value > 1e-5;
  return Object.assign((i: number) => of(values[i]), { of, middle, limit });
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
  { threshold = 0.22, merge = 0.2, only }: DrumOptions = {},
): DrumTranscription {
  const bands = bandLevels(samples, rate);
  const [even, odd] = timing(bands, grid);
  // Too few hits between the eighths tell nothing about a swing.
  const swings = grid.steps === 16 && odd && even && odd.weight > 0.04 * even.weight;
  const late = [even?.at ?? 0, swings ? odd.at : (even?.at ?? 0)];
  const slots = attacks(bands, grid, late);
  const parts = PARTS.filter((part) => !only || only.includes(part));
  const explained = explain(slots, bands.centers, grid.steps);
  const step = 240 / grid.bpm / grid.steps;
  const stepTicks = TICKS_PER_BAR / grid.steps;
  const swing = swings ? Math.round((odd.at - even.at) * stepTicks) : 0;
  // Less than 8 ms is the inaccuracy of the measurement.
  const swingTicks = Math.abs((swing / stepTicks) * step) < 0.008 ? 0 : swing;

  const tests = parts.map((part) => hit(explained[part], threshold));
  const reference = tests.map(({ middle }) => middle);
  const loudest = Math.max(...reference, 1e-9);
  const hits: { slot: number; drum: Drum; amount: number; part: number }[] = [];
  const high = bands.centers.findIndex((hz) => hz > 6500);
  const highLevel = (frame: number) => {
    let sum = 0;
    for (let band = high; band < BANDS; band++) sum += (bands.levels[frame]?.[band] ?? 0) ** 2;
    return Math.sqrt(sum);
  };
  const quiet = percentile(
    bands.levels.map((_, frame) => highLevel(frame)),
    0.05,
  );
  const has = (part: Part, slot: number) => {
    const index = parts.indexOf(part);
    return (
      index >= 0 &&
      reference[index] >= loudest * (part === 'tom' ? 0.08 : 0.012) &&
      tests[index](slot)
    );
  };
  const tone = slots.map(({ frame }, slot) =>
    has('kick', slot) || has('tom', slot) ? pitchOf(samples, rate, frame * bands.hop) : 0,
  );
  /** Where kicks have their tone */
  const thump = median(tone.filter((_, slot) => has('kick', slot) && !has('tom', slot)));
  // The fall of the hats just before the earliest next hit, in dB for 100 ms
  const wait = Math.min(0.07, (step - Math.abs(swingTicks / stepTicks) * step) * 0.6);
  const fall = (frame: number) => {
    const peak = Math.max(...[0, 1, 2].map((t) => highLevel(frame + t))) - quiet;
    const left = highLevel(frame + Math.round(wait / bands.hop)) - quiet;
    return (-20 * Math.log10(Math.max(left / peak, 0.01)) * 0.1) / wait;
  };
  const falls = slots.map(({ frame }, slot) =>
    // Under a snare or a clap the fall is theirs.
    has('hat', slot) && !has('snare', slot) && !has('clap', slot) ? fall(frame) : NaN,
  );
  const known = falls.filter((value) => value > 0);
  const openBelow = split(known, 11, 28) ?? 18;
  // The click of a kick can look like a clap. Claps that nearly always come with a kick, beside a
  // snare that is louder, are that click.
  const claps = slots.flatMap((_, slot) => (has('clap', slot) ? [slot] : []));
  const clicks =
    claps.filter((slot) => has('kick', slot)).length > 0.7 * claps.length &&
    reference[parts.indexOf('clap')] < reference[parts.indexOf('snare')];
  /** The body of a kick or a snare looks like a tom, so a tom has to be on its own. */
  const tomAlone = (slot: number) =>
    !has('snare', slot) &&
    !has('clap', slot) &&
    (!has('kick', slot) || (thump > 0 && tone[slot] > 1.6 * thump));
  slots.forEach(({ frame }, slot) => {
    parts.forEach((part, index) => {
      if (part === 'clap' && clicks && has('kick', slot)) return;
      if (
        !has(part, slot) ||
        (part === 'tom' && !tomAlone(slot)) ||
        (part === 'kick' && has('tom', slot) && tomAlone(slot))
      )
        return;
      const amount = explained[part][slot];
      let drum: Drum = part === 'hat' ? 'closed' : part === 'tom' ? 'perc' : part;
      if (part === 'hat') {
        const peak = highLevel(frame + 1) - quiet;
        const long = [0.25, 0.3, 0.35].map(
          (seconds) => (highLevel(frame + Math.round(seconds / bands.hop)) - quiet) / peak,
        );
        drum =
          Math.min(...long) > 0.3 &&
          amount > 1.3 * reference[index] &&
          // Hats that follow keep the level up too.
          !has('hat', Math.min(slots.length - 1, slot + 1)) &&
          !has('hat', Math.min(slots.length - 1, slot + 2))
            ? 'crash'
            : falls[slot] < openBelow
              ? 'open'
              : 'closed';
      }
      if (part === 'tom') {
        const hz = tone[slot];
        drum = hz < 115 ? 'tomLow' : hz < 180 ? 'tomMid' : hz < 330 ? 'tomHigh' : 'perc';
      }
      hits.push({ slot, drum, amount, part: index });
    });
  });
  const units: Unit[] = Array.from({ length: grid.bars }, (_, bar) => ({
    bar: bar + 1,
    bars: 1,
    notes: [],
  }));
  const drums: DrumTranscription['drums'] = {};
  for (const { slot, drum, amount, part } of hits) {
    const place = slot % grid.steps;
    const note: HeardNote = {
      tick: Math.round(place * stepTicks) + (place % 2 ? swingTicks : 0),
      ticks: 60,
      pitch: DRUM_PITCHES[drum],
      velocity: Math.max(15, Math.min(127, Math.round((100 * amount) / reference[part]))),
      drum,
    };
    units[Math.floor(slot / grid.steps)].notes.push(note);
    const count = (drums[drum] ??= {
      pitch: DRUM_PITCHES[drum],
      hits: 0,
      levelDb: Number((20 * Math.log10(reference[part] / loudest)).toFixed(1)),
    });
    count.hits++;
  }
  return {
    kind: 'drums',
    bpm: grid.bpm,
    // The rise is measured between frames 15 ms apart.
    offsetMs: Number((late[0] * step * 1000).toFixed(1)),
    swingTicks,
    drums,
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
      row[
        Math.min(
          steps - 1,
          Math.floor((note.tick + 0.35 * (TICKS_PER_BAR / steps)) / (TICKS_PER_BAR / steps)),
        )
      ] = MARKS.find(([velocity]) => note.velocity >= velocity)![1];
  return row.join('').replace(/(.{4})(?=.)/g, '$1 ');
}

export function drumTable(result: DrumTranscription, steps = 16) {
  const { drums, patterns, order, swingTicks, offsetMs } = result;
  const percent = 50 + (50 * swingTicks) / (TICKS_PER_BAR / 8);
  return [
    `Hits on the beat are ${offsetMs.toFixed(0)} ms behind the grid. Swing ${swingTicks} ticks (${percent.toFixed(0)} %).`,
    ...Object.entries(drums).map(
      ([drum, { pitch, hits, levelDb }]) =>
        `${drum.padEnd(8)} pitch ${pitch}  ${String(hits).padStart(5)} hits  ${levelDb.toFixed(0).padStart(4)} dB`,
    ),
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
