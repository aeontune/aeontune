/*
 * What a multitrack recording says about its own structure: the beat grid, the bar lines, the key
 * and which stem sounds in which bar. Plain arithmetic on mono samples, without files, so that it
 * can be tested on signals whose answer is known. `analyze-stems.ts` reads the files.
 */

export interface Stem {
  readonly name: string;
  /** Mono samples at the rate that is handed over with them */
  readonly samples: Float32Array;
}

/** Envelope frames per second. A frame is 5 ms. */
export const FPS = 200;

const isVoice = (name: string) => /vocal|vox|voice|choir/i.test(name);
const isDrum = (name: string) => /drum|perc|kick|snare|hat/i.test(name);

export const decibels = (amplitude: number) => 20 * Math.log10(Math.max(amplitude, 1e-9));

/** The root mean square of every 5 ms */
export function envelope(samples: Float32Array, rate: number) {
  const hop = rate / FPS;
  const out = new Float32Array(Math.floor(samples.length / hop));
  for (let frame = 0; frame < out.length; frame += 1) {
    const from = Math.round(frame * hop);
    const to = Math.round((frame + 1) * hop);
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += samples[i] * samples[i];
    out[frame] = Math.sqrt(sum / (to - from));
  }
  return out;
}

/** How much each frame rises above the mean of the 30 ms before it */
export function onsets(amplitude: Float32Array) {
  const out = new Float32Array(amplitude.length);
  for (let frame = 6; frame < amplitude.length; frame += 1) {
    let before = 0;
    for (let k = 1; k <= 6; k += 1) before += amplitude[frame - k];
    out[frame] = Math.max(0, amplitude[frame] - before / 6);
  }
  return out;
}

function at(values: Float32Array, frame: number) {
  const index = Math.floor(frame);
  if (index < 0 || index + 1 >= values.length) return 0;
  const part = frame - index;
  return values[index] * (1 - part) + values[index + 1] * part;
}

/** The place of a beat grid of one tempo that collects the most onsets, in frames */
function bestPhase(rises: Float32Array, bpm: number, from = 0, to = rises.length) {
  const period = (60 / bpm) * FPS;
  let best = { score: -1, phase: 0 };
  for (let phase = 0; phase < period; phase += 0.5) {
    let score = 0;
    for (let n = Math.ceil((from - phase) / period); phase + n * period < to; n += 1)
      score += at(rises, phase + n * period);
    if (score > best.score) best = { score, phase };
  }
  return best;
}

export interface Grid {
  bpm: number;
  /** Seconds to a beat of the grid, from just before 0 to one beat less than that */
  firstBeat: number;
}

/** Look for the tempo within 4 % of the one that the song is said to have. */
export function findGrid(rises: Float32Array, nominal: number): Grid {
  let best = { score: -1, bpm: nominal, phase: 0 };
  const scan = (low: number, high: number, step: number) => {
    const steps = Math.round((high - low) / step);
    for (let i = 0; i <= steps; i += 1) {
      const bpm = low + i * step;
      const { score, phase } = bestPhase(rises, bpm);
      // A faster grid has more beats to collect with, so the mean of a beat is compared.
      const mean = score / bpm;
      if (mean > best.score) best = { score: mean, bpm, phase };
    }
  };
  scan(nominal * 0.96, nominal * 1.04, 0.05);
  scan(best.bpm - 0.06, best.bpm + 0.06, 0.002);
  const period = 60 / best.bpm;
  const seconds = best.phase / FPS;
  // A beat just before the end of the period is the beat at 0 that was found a little early.
  return { bpm: best.bpm, firstBeat: seconds > period - 0.03 ? seconds - period : seconds };
}

export interface Drift {
  /** Seconds where the window starts */
  at: number;
  /** How far the beats of the window are from the grid, or undefined where too little sounds */
  ms: number | undefined;
}

/**
 * Where the beat is in windows of 20 seconds, against the one grid. A constant tempo stays near
 * 0, a wrong tempo makes a ramp and a played one wanders. Half a beat is an off-beat part that
 * sounds alone, and not drift.
 */
export function drift(rises: Float32Array, grid: Grid, window = 20): Drift[] {
  const period = (60 / grid.bpm) * FPS;
  const found: { at: number; ms: number; score: number }[] = [];
  for (let from = 0; from + (window * FPS) / 2 < rises.length; from += window * FPS) {
    const to = Math.min(rises.length, from + window * FPS);
    const { phase, score } = bestPhase(rises, grid.bpm, from, to);
    let off = phase - grid.firstBeat * FPS;
    off -= Math.round(off / period) * period;
    found.push({ at: from / FPS, ms: (off / FPS) * 1000, score });
  }
  const floor = 0.15 * Math.max(...found.map(({ score }) => score));
  return found.map(({ at: start, ms, score }) => ({
    at: start,
    ms: score < floor ? undefined : ms,
  }));
}

const LOWEST = 36;
const HIGHEST = 83;

/** How strong each of the 12 pitch classes is on every beat, C first, each beat of length 1 */
export function chroma(samples: Float32Array, rate: number, grid: Grid) {
  const period = 60 / grid.bpm;
  const beats = Math.floor((samples.length / rate - grid.firstBeat) / period);
  const size = Math.floor(period * rate * 0.9);
  const window = Float32Array.from(
    { length: size },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  return Array.from({ length: Math.max(0, beats) }, (_, beat) => {
    const from = Math.round((grid.firstBeat + beat * period) * rate);
    const classes = new Float64Array(12);
    if (from < 0 || from + size > samples.length) return classes;
    for (let pitch = LOWEST; pitch <= HIGHEST; pitch += 1) {
      // Goertzel: the strength of one frequency
      const turn = 2 * Math.cos((2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12)) / rate);
      let a = 0;
      let b = 0;
      for (let i = 0; i < size; i += 1) {
        const next = samples[from + i] * window[i] + turn * a - b;
        b = a;
        a = next;
      }
      classes[pitch % 12] += Math.sqrt(Math.max(0, a * a + b * b - turn * a * b)) / size;
    }
    return classes;
  });
}

const length = (values: ArrayLike<number>) =>
  Math.sqrt(Array.from(values).reduce((sum, value) => sum + value * value, 0));

/** How much the harmony turns at each beat: 0 for the same chord, 1 for nothing in common */
function turns(classes: readonly Float64Array[]) {
  return classes.map((now, beat) => {
    const before = classes[beat - 1];
    if (!before) return 0;
    const size = length(now) * length(before);
    if (length(now) < 1e-4 || length(before) < 1e-4) return 0;
    return 1 - now.reduce((sum, value, i) => sum + value * before[i], 0) / size;
  });
}

export interface Downbeat {
  /** The beat of the grid, 0 to 3, that starts a bar */
  beat: number;
  /** The share of the harmony changes on each beat of four */
  shares: number[];
  /** Whether it stands out from the next best */
  clear: boolean;
}

/** Bars of 4/4 start where the harmony changes most. */
export function findDownbeat(classes: readonly Float64Array[]): Downbeat {
  const sums = [0, 0, 0, 0];
  turns(classes).forEach((turn, beat) => (sums[beat % 4] += turn));
  const total = sums.reduce((a, b) => a + b, 0) || 1;
  const shares = sums.map((sum) => sum / total);
  const ranked = [...shares].sort((a, b) => b - a);
  return {
    beat: shares.indexOf(ranked[0]),
    shares,
    clear: ranked[0] > 1.25 * ranked[1],
  };
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// Krumhansl and Kessler: how well each degree fits a major and a minor key
const PROFILES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

function correlation(a: ArrayLike<number>, b: ArrayLike<number>) {
  const mean = (values: ArrayLike<number>) =>
    Array.from(values).reduce((sum, value) => sum + value, 0) / values.length;
  const meanA = mean(a);
  const meanB = mean(b);
  const x = Array.from(a, (value) => value - meanA);
  const y = Array.from(b, (value) => value - meanB);
  return x.reduce((sum, value, i) => sum + value * y[i], 0) / (length(x) * length(y) || 1);
}

/** The keys that fit the pitch classes of the song, best first */
export function findKeys(classes: readonly Float64Array[]) {
  const sum = new Array<number>(12).fill(0);
  for (const beat of classes) beat.forEach((value, i) => (sum[i] += value));
  return NAMES.flatMap((name, tonic) =>
    (['major', 'minor'] as const).map((mode) => ({
      key: `${name} ${mode}`,
      fit: correlation(
        sum.map((_, degree) => sum[(tonic + degree) % 12]),
        PROFILES[mode],
      ),
    })),
  ).sort((a, b) => b.fit - a.fit);
}

export interface BarLines {
  /** Seconds to the start of bar 1 in the recording */
  start: number;
  /** Seconds of a bar */
  length: number;
  count: number;
}

/** Bar 1 is the first whole bar of the recording. What sounds before it is a pickup. */
export function barLines(grid: Grid, downbeat: number, seconds: number): BarLines {
  const beat = 60 / grid.bpm;
  const start = grid.firstBeat + downbeat * beat;
  return { start, length: beat * 4, count: Math.floor((seconds - start) / (beat * 4) + 0.01) };
}

/** The level of a stem in every bar, in decibels of full scale */
export function barLevels(amplitude: Float32Array, bars: BarLines) {
  return Array.from({ length: bars.count }, (_, bar) => {
    const from = Math.max(0, Math.round((bars.start + bar * bars.length) * FPS));
    const to = Math.min(amplitude.length, Math.round((bars.start + (bar + 1) * bars.length) * FPS));
    let sum = 0;
    for (let frame = from; frame < to; frame += 1) sum += amplitude[frame] ** 2;
    return decibels(Math.sqrt(sum / Math.max(1, to - from)));
  });
}

/** A stem that is quieter than this in a bar does not play there. Separated stems leak. */
export const SOUNDING = -45;

export interface Change {
  /** Counted from 1 */
  bar: number;
  starts: string[];
  stops: string[];
}

/** The bars where stems come in or drop out for at least two bars: where sections may start */
export function changes(levels: readonly { name: string; levels: readonly number[] }[]): Change[] {
  const found = new Map<number, Change>();
  for (const { name, levels: list } of levels) {
    const on = list.map((level) => level > SOUNDING);
    on.forEach((sounds, bar) => {
      if (bar === 0 || sounds === on[bar - 1]) return;
      if (bar > 1 && on[bar - 2] !== on[bar - 1]) return;
      if (bar + 1 < on.length && on[bar + 1] !== sounds) return;
      const change = found.get(bar) ?? { bar: bar + 1, starts: [], stops: [] };
      (sounds ? change.starts : change.stops).push(name);
      found.set(bar, change);
    });
  }
  return [...found.values()].sort((a, b) => a.bar - b.bar);
}

export interface Analysis {
  seconds: number;
  grid: Grid;
  drift: Drift[];
  downbeat: Downbeat;
  bars: BarLines;
  keys: { key: string; fit: number }[];
  stems: { name: string; levels: number[] }[];
  changes: Change[];
}

/** Everything above for the stems of one song, which share their start and their rate */
export function analyzeStems(
  stems: readonly Stem[],
  rate: number,
  nominal: number,
  givenDownbeat?: number,
): Analysis {
  if (!stems.length) throw new Error('There are no stems to analyze.');
  const samples = Math.min(...stems.map((stem) => stem.samples.length));
  const seconds = samples / rate;
  const envelopes = stems.map((stem) => envelope(stem.samples.subarray(0, samples), rate));

  // Voices start early and hold long, so the beat comes from the rest.
  const played = stems.some(({ name }) => !isVoice(name));
  const rises = new Float32Array(envelopes[0].length);
  const harmony = new Float32Array(samples);
  stems.forEach((stem, index) => {
    if (played && isVoice(stem.name)) return;
    onsets(envelopes[index]).forEach((rise, frame) => (rises[frame] += rise));
    if (isDrum(stem.name)) return;
    for (let i = 0; i < samples; i += 1) harmony[i] += stem.samples[i];
  });

  const grid = findGrid(rises, nominal);
  const classes = chroma(harmony, rate, grid);
  const heard = findDownbeat(classes);
  const downbeat =
    givenDownbeat === undefined ? heard : { ...heard, beat: givenDownbeat, clear: true };
  const bars = barLines(grid, downbeat.beat, seconds);
  const levels = stems.map(({ name }, index) => ({
    name,
    levels: barLevels(envelopes[index], bars),
  }));
  return {
    seconds,
    grid,
    drift: drift(rises, grid),
    downbeat,
    bars,
    keys: findKeys(classes),
    stems: levels,
    changes: changes(levels),
  };
}

const LEVELS: readonly (readonly [number, string])[] = [
  [-22, '#'],
  [-30, '='],
  [-38, '-'],
  [SOUNDING, ':'],
];
const mark = (level: number) => LEVELS.find(([floor]) => level > floor)?.[1] ?? ' ';

export function clock(seconds: number) {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

/** The analysis as text for people */
export function report(title: string, nominal: number, analysis: Analysis) {
  const { grid, bars, downbeat, keys, stems } = analysis;
  const width = Math.max(...stems.map(({ name }) => name.length));
  const pad = ' '.repeat(width + 2);
  const ruler = Array.from({ length: Math.ceil(bars.count / 8) }, (_, i) =>
    String(i * 8 + 1).padEnd(8),
  ).join('');
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  return [
    `# ${title}`,
    '',
    `Length    ${analysis.seconds.toFixed(2)} s, ${stems.length} stems`,
    `Tempo     ${grid.bpm.toFixed(3)} BPM (said to be ${nominal})`,
    `Drift     ${analysis.drift.map(({ ms }) => ms?.toFixed(0) ?? '-').join(' ')} (ms in each 20 s)`,
    `Bar line  beat ${downbeat.beat} of the grid, harmony changes ${downbeat.shares.map(percent).join(', ')}` +
      (downbeat.clear ? '' : '  UNCLEAR: check by ear'),
    `Bar 1     at ${bars.start.toFixed(3)} s, ${bars.length.toFixed(4)} s a bar, ${bars.count} bars`,
    `Key       ${keys
      .slice(0, 3)
      .map(({ key, fit }) => `${key} (${fit.toFixed(2)})`)
      .join(', ')}`,
    '',
    `Level in each bar: # over -22 dBFS, = over -30, - over -38, : over ${SOUNDING}`,
    pad + ruler.trimEnd(),
    ...stems.map(({ name, levels }) =>
      `${name.padEnd(width)}  ${levels.map(mark).join('')}`.trimEnd(),
    ),
    '',
    'Stems that start (+) or stop (-) for two bars or more',
    ...analysis.changes.map(
      ({ bar, starts, stops }) =>
        `  bar ${String(bar).padStart(3)}  ${clock(bars.start + (bar - 1) * bars.length)}  ` +
        [...starts.map((name) => `+${name}`), ...stops.map((name) => `-${name}`)].join('  '),
    ),
    '',
    'Loudest bar and share of bars that sound',
    ...stems.map(({ name, levels }) => {
      const share = levels.filter((level) => level > SOUNDING).length / Math.max(1, levels.length);
      const loudest = levels.length ? Math.max(...levels).toFixed(0) : '-';
      return `  ${name.padEnd(width)}  ${loudest.padStart(4)} dB  ${percent(share).padStart(5)}`;
    }),
    '',
  ].join('\n');
}
