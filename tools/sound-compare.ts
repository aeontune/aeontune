import { bandBins, correlation, eachSpectrum, percentile, powerDb } from './spectrum.js';

/*
 * How far a render is from the recording that it copies, section by section on the bars of the
 * song. Levels and magnitudes are compared and never waveforms, because a copy that sounds the
 * same has other phases. `compare-sounds.ts` reads the files.
 */

export const BAND_EDGES = [30, 80, 150, 300, 600, 1200, 2400, 4800, 9600, 16000];
export const BANDS = ['30', '80', '150', '300', '600', '1k2', '2k4', '4k8', '9k6'];
export const ONSET_BANDS = ['low', 'mid', 'high'] as const;
const ONSET_EDGES = [
  [30, 150],
  [150, 2400],
  [5000, 16000],
] as const;

export interface PlacedSound {
  rate: number;
  /** Left and right */
  channels: readonly Float32Array[];
  /** Seconds to the start of bar 1 in the sound. Negative where the sound starts later. */
  bar1: number;
}

export interface Part {
  name: string;
  /** Counted from 1, both included */
  from: number;
  to: number;
}

interface Measured {
  /** Power in each bar and band, middle and side */
  mid: Float64Array[];
  side: Float64Array[];
  /** Pitch classes of each beat */
  chroma: Float64Array[];
  /** How strong an attack is on each sixteenth, for each onset band */
  onsets: Float64Array[];
  /** The rise of the whole sound every 5 ms from bar 1 on */
  rise: Float64Array;
}

const SIZE = 8192;
const HOP = 2048;
const FINE_SIZE = 1024;
const FINE_SECONDS = 0.005;

export function measure(sound: PlacedSound, bpm: number, bars: number): Measured {
  const { rate, channels, bar1 } = sound;
  const [left, right = left] = channels;
  const mid = left.map((value, i) => (value + right[i]) / 2);
  const side = left.map((value, i) => (value - right[i]) / 2);
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const bands = BANDS.length;
  const table = () => Array.from({ length: bars }, () => new Float64Array(bands));
  const out: Measured = {
    mid: table(),
    side: table(),
    chroma: Array.from({ length: bars * 4 }, () => new Float64Array(12)),
    onsets: ONSET_BANDS.map(() => new Float64Array(bars * 16)),
    rise: new Float64Array(Math.ceil((bars * bar) / FINE_SECONDS)),
  };
  const counts = new Float64Array(bars);
  const bins = bandBins(BAND_EDGES, SIZE, rate);
  const classes = Array.from({ length: SIZE / 2 + 1 }, (_, k) => {
    const hz = (k * rate) / SIZE;
    if (hz < 110 || hz > 2200) return -1;
    const pitch = 69 + 12 * Math.log2(hz / 440);
    // A bin between two notes says little about either.
    return Math.abs(pitch - Math.round(pitch)) < 0.4 ? ((Math.round(pitch) % 12) + 12) % 12 : -1;
  });
  eachSpectrum(mid, side, SIZE, HOP, (frame, m, s) => {
    const time = (frame * HOP) / rate - bar1;
    const at = Math.floor(time / bar);
    if (at < 0 || at >= bars) return;
    counts[at]++;
    for (let band = 0; band < bands; band++)
      for (let k = bins[band]; k < bins[band + 1]; k++) {
        out.mid[at][band] += m[k];
        out.side[at][band] += s[k];
      }
    const chroma = out.chroma[Math.min(bars * 4 - 1, Math.floor(time / beat))];
    for (let k = 1; k < classes.length - 1; k++)
      if (classes[k] >= 0 && m[k] > m[k - 1] && m[k] >= m[k + 1]) chroma[classes[k]] += m[k];
  });
  for (let at = 0; at < bars; at++)
    for (let band = 0; band < bands; band++) {
      out.mid[at][band] /= Math.max(1, counts[at]);
      out.side[at][band] /= Math.max(1, counts[at]);
    }

  const hop = Math.round(FINE_SECONDS * rate);
  const frames = Math.ceil(mid.length / hop);
  const levels = ONSET_EDGES.map(() => new Float64Array(frames));
  const ranges = ONSET_EDGES.map((edges) => bandBins(edges, FINE_SIZE, rate));
  eachSpectrum(mid, side, FINE_SIZE, hop, (frame, m, s) => {
    ranges.forEach(([from, to], band) => {
      let sum = 0;
      for (let k = from; k < to; k++) sum += m[k] + s[k];
      levels[band][frame] = Math.sqrt(sum);
    });
  });
  const step = beat / 4;
  levels.forEach((level, band) => {
    const rises = new Float64Array(frames);
    for (let t = 4; t < frames; t++)
      rises[t] = Math.max(0, level[t] - (level[t - 2] + level[t - 3] + level[t - 4]) / 3);
    for (let slot = 0; slot < bars * 16; slot++) {
      const from = Math.ceil(((slot - 0.4) * step + bar1) * (rate / hop));
      const to = Math.floor(((slot + 0.5) * step + bar1) * (rate / hop));
      for (let t = Math.max(0, from); t <= Math.min(frames - 1, to); t++)
        out.onsets[band][slot] = Math.max(out.onsets[band][slot], rises[t]);
    }
    const loud = percentile(rises, 0.99) || 1;
    for (let i = 0; i < out.rise.length; i++) {
      const t = Math.round((i * FINE_SECONDS + bar1) * (rate / hop));
      out.rise[i] += (rises[t] ?? 0) / loud;
    }
  });
  return out;
}

export interface OnsetMatch {
  /** Sixteenths with an attack in both, only in the reference, and only in the render */
  both: number;
  missing: number;
  extra: number;
  /** 1 where all of them are the same, and undefined where neither sound has any */
  score?: number;
}

export interface PartComparison extends Part {
  /** Render minus reference in decibels, after the gain that is common to the whole song */
  total: number;
  bands: number[];
  /** Level of each band of the reference below the loudest band of the part, 0 or less */
  weight: number[];
  /** Side against middle above 150 Hz in decibels */
  width: { render: number; reference: number };
  onsets: Record<(typeof ONSET_BANDS)[number], OnsetMatch>;
  /** Correlation of the pitch classes, beat by beat */
  chroma?: number;
  /** Milliseconds that the render is behind the reference */
  lag?: number;
}

export interface Difference {
  size: number;
  from: number;
  to: number;
  text: string;
}

export interface Comparison {
  bpm: number;
  /** Decibels that the render is louder than the reference */
  gain: number;
  whole: PartComparison;
  parts: PartComparison[];
  differences: Difference[];
}

/** An attack below this share of the strong attacks of its band does not count */
const ONSET_FLOOR = 0.25;
/** A part with less than this is silent */
const SILENT = 1e-7;
const LAG_FRAMES = 16;

const sum = (values: ArrayLike<number>) => {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i];
  return total;
};

function mean(rows: readonly Float64Array[], from: number, to: number) {
  const out = new Float64Array(rows[0]?.length ?? 0);
  for (let row = from; row < to; row++)
    for (let i = 0; i < out.length; i++) out[i] += rows[row][i] / (to - from);
  return out;
}

function lagOf(render: Float64Array, reference: Float64Array, from: number, to: number) {
  const a = reference.subarray(from + LAG_FRAMES, to - LAG_FRAMES);
  if (a.length < 100) return undefined;
  const scores = Array.from({ length: 2 * LAG_FRAMES + 1 }, (_, i) =>
    correlation(a, render.subarray(from + i, from + i + a.length)),
  );
  const best = scores.indexOf(Math.max(...scores));
  if (scores[best] < 0.2) return undefined;
  const [before, top, after] = [scores[best - 1] ?? 0, scores[best], scores[best + 1] ?? 0];
  const bend = before - 2 * top + after;
  const part = bend < 0 && best > 0 && best < 2 * LAG_FRAMES ? (0.5 * (before - after)) / bend : 0;
  return (best + part - LAG_FRAMES) * FINE_SECONDS * 1000;
}

export function compareSounds(
  render: PlacedSound,
  reference: PlacedSound,
  bpm: number,
  parts: readonly Part[],
): Comparison {
  const bars = Math.max(...parts.map(({ to }) => to));
  const first = Math.min(...parts.map(({ from }) => from));
  const a = measure(render, bpm, bars);
  const b = measure(reference, bpm, bars);
  const powerOf = (sound: Measured, from: number, to: number) =>
    sum(mean(sound.mid, from, to)) + sum(mean(sound.side, from, to));
  const gain = powerDb(powerOf(a, first - 1, bars)) - powerDb(powerOf(b, first - 1, bars));
  const strong = (band: Float64Array) => ONSET_FLOOR * percentile(band.filter(Boolean), 0.9);
  const wholeFloors = [a, b].map((sound) => sound.onsets.map(strong));
  const barFrames = 240 / bpm / FINE_SECONDS;

  const compare = (part: Part): PartComparison => {
    const from = part.from - 1;
    const { to } = part;
    const [am, as, bm, bs] = [a.mid, a.side, b.mid, b.side].map((rows) => mean(rows, from, to));
    const bandA = am.map((value, i) => value + as[i]);
    const bandB = bm.map((value, i) => value + bs[i]);
    // Both sounds count as this loud at least, so that silence is not an endless difference.
    const floor = Math.max(1e-10, 1e-5 * Math.max(...bandB, ...bandA));
    const level = (value: number) => powerDb(Math.max(value, floor));
    const loudest = Math.max(...bandB.map(level), ...[...bandA].map((v) => level(v) - gain));
    const width = (m: Float64Array, s: Float64Array) =>
      powerDb((sum(s.subarray(2)) + 1e-12) / (sum(m.subarray(2)) + 1e-12));
    // Quiet parts have attacks too, but not the noise of a part without any.
    const floors = [a, b].map((sound, i) =>
      sound.onsets.map((band, j) =>
        Math.max(0.25 * wholeFloors[i][j], strong(band.subarray(from * 16, to * 16))),
      ),
    );
    const onsets = Object.fromEntries(
      ONSET_BANDS.map((name, band) => {
        const match: OnsetMatch = { both: 0, missing: 0, extra: 0 };
        for (let slot = from * 16; slot < to * 16; slot++) {
          const played = a.onsets[band][slot] > floors[0][band] && floors[0][band] > 1e-5;
          const wanted = b.onsets[band][slot] > floors[1][band] && floors[1][band] > 1e-5;
          if (played && wanted) match.both++;
          else if (wanted) match.missing++;
          else if (played) match.extra++;
        }
        const all = 2 * match.both + match.missing + match.extra;
        if (all) match.score = (2 * match.both) / all;
        return [name, match];
      }),
    ) as PartComparison['onsets'];
    const chroma: number[] = [];
    for (let beat = from * 4; beat < to * 4; beat++) {
      const [x, y] = [a.chroma[beat], b.chroma[beat]];
      if (sum(x) > SILENT && sum(y) > SILENT)
        chroma.push(correlation(x.map(Math.sqrt), y.map(Math.sqrt)));
    }
    return {
      ...part,
      total: level(sum(bandA)) - level(sum(bandB)) - gain,
      bands: Array.from(bandA, (value, i) => level(value) - level(bandB[i]) - gain),
      weight: Array.from(
        bandB,
        (value, i) => Math.max(level(value), level(bandA[i]) - gain) - loudest,
      ),
      width: { render: width(am, as), reference: width(bm, bs) },
      onsets,
      ...(chroma.length && { chroma: sum(chroma) / chroma.length }),
      lag: lagOf(a.rise, b.rise, Math.round(from * barFrames), Math.round(to * barFrames)),
    };
  };
  const compared = parts.map(compare);
  return {
    bpm,
    gain,
    whole: compare({ name: 'Whole', from: first, to: bars }),
    parts: compared,
    differences: rank(compared),
  };
}

const signed = (value: number, digits = 1) => (value > 0 ? '+' : '') + value.toFixed(digits);

/**
 * All differences on one scale, about the decibels that they are worth: a band counts less the
 * further it is below the loudest band of its part.
 */
function rank(parts: readonly PartComparison[]): Difference[] {
  return parts
    .flatMap((part) => {
      const { from, to } = part;
      const found: Difference[] = [];
      const add = (size: number, text: string) => found.push({ size, from, to, text });
      add(1.5 * Math.abs(part.total), `level ${signed(part.total)} dB`);
      part.bands.forEach((value, band) => {
        const share = Math.max(0, 1 + part.weight[band] / 36);
        const hz = `${BAND_EDGES[band]}-${BAND_EDGES[band + 1]} Hz`;
        // The level of the whole part has a line of its own.
        add(Math.abs(value - part.total / 2) * share, `${hz} ${signed(value)} dB`);
      });
      const width = Math.max(-30, part.width.render) - Math.max(-30, part.width.reference);
      add(
        Math.abs(width) * 0.6,
        `width ${part.width.render.toFixed(0)} dB, reference ${part.width.reference.toFixed(0)} dB (side against middle)`,
      );
      for (const name of ONSET_BANDS) {
        const { both, missing, extra } = part.onsets[name];
        const all = both + missing + extra;
        if (all)
          add(
            ((missing + extra) / all) * 9 * Math.min(1, all / (4 * (to - from + 1))),
            `attacks ${name}: ${missing} missing, ${extra} extra, ${both} right`,
          );
      }
      if (part.chroma !== undefined)
        add((1 - part.chroma) * 9, `notes agree ${part.chroma.toFixed(2)} of 1`);
      if (part.lag !== undefined && Math.abs(part.lag) > 3)
        add(Math.abs(part.lag) / 3, `render is ${signed(part.lag, 0)} ms behind`);
      return found.map((item) => ({ ...item, text: `${part.name}: ${item.text}` }));
    })
    .sort((x, y) => y.size - x.size);
}

const rightwards = (value: string, width: number) => value.padStart(width);

export function comparisonTable(result: Comparison, count = 20) {
  const names = Math.max(7, ...result.parts.map(({ name }) => name.length));
  const score = ({ score }: OnsetMatch) =>
    rightwards(score === undefined ? '-' : score.toFixed(2), 5);
  const row = (part: PartComparison) =>
    [
      part.name.padEnd(names),
      `${part.from}-${part.to}`.padStart(7),
      rightwards(signed(part.total), 6),
      '|' +
        part.bands
          .map((value, band) => rightwards(part.weight[band] < -40 ? '.' : signed(value), 6))
          .join(''),
      '|' +
        rightwards(part.width.render.toFixed(0), 4) +
        '/' +
        part.width.reference.toFixed(0).padEnd(4),
      '|' + ONSET_BANDS.map((name) => score(part.onsets[name])).join(''),
      '|' + rightwards(part.chroma?.toFixed(2) ?? '-', 5),
      '|' + rightwards(part.lag?.toFixed(0) ?? '-', 4),
    ].join(' ');
  return [
    `The render is ${signed(result.gain)} dB against the reference. The table is without that gain.`,
    'Render minus reference in dB by band from the Hz, side against middle in dB (render/reference),',
    'attacks on the same sixteenths (1 = all), notes (1 = same), ms that the render is behind',
    '',
    [
      'part'.padEnd(names),
      '   bars',
      ' total',
      '|' + BANDS.map((name) => rightwards(name, 6)).join(''),
      '|  width  ',
      '|' + ONSET_BANDS.map((name) => rightwards(name, 5)).join(''),
      '|notes',
      '| lag',
    ].join(' '),
    row(result.whole),
    ...result.parts.map(row),
    '',
    'Largest differences first',
    ...result.differences
      .slice(0, count)
      .filter(({ size }) => size >= 1)
      .map(
        ({ size, from, to, text }) =>
          `${size.toFixed(1).padStart(5)}  bars ${`${from}-${to}`.padEnd(8)} ${text}`,
      ),
  ].join('\n');
}
