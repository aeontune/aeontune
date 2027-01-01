import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { voices } from '../client/drum-sounds.js';
import { TUONI_VOICES } from '../client/drum-synth/tuoni-model.js';
import { TUONI_VALUES } from '../client/drum-synth/tuoni-model-values.js';
import { decodeWav } from './audio-file.js';
import { apart, loudest, rounded, search, wantedOf } from './drum-fit.js';
import type { Numbers, Range } from './drum-fit.js';
import { fail } from './cli.js';

/*
 * Fits the model of the TR-808 to the recordings of the machine in client/samples/808: for each
 * sound it searches the numbers of the model that bring it closest to the recording, by the
 * measure of `npm run match`, the level over time and the top over time. It starts from the numbers that are in
 * client/drum-synth/tuoni-model-values.ts, so a second run can only come closer.
 *
 *   npm run fit                          how far each sound is from its recording now
 *   npm run fit -- BD SD --tries 4000    search for the kick and the snare, and show the result
 *   npm run fit -- --all --write         search for every sound and write the numbers
 *   npm run fit -- CB --fresh --write    search again from nothing, and keep the result if it is closer
 *   npm run fit -- --levels              the levels for the table of sounds in drum-sounds.ts
 *
 * Nobody listens here. A smaller number is a closer spectrum and level, not a better drum.
 */

const VALUES_FILE = resolve(import.meta.dirname, '../client/drum-synth/tuoni-model-values.ts');
const SAMPLES = resolve(import.meta.dirname, '../client/samples/808');

type Ranges = Readonly<Record<string, Range>>;

/**
 * One ringing circuit with a click. The search hears no pitch, so the pitch that the tone ends at
 * is read from the recording, between 0.15 and 0.3 s, and stays within a third of a percent.
 */
const drum = (pitch: number): Ranges => ({
  to: [pitch * 0.997, pitch * 1.003],
  rise: [0.01, 4],
  bend: [0.001, 0.05],
  drift: [0.001, 0.6],
  slow: [0.02, 0.4],
  t60: [0.05, 3],
  drive: [0.01, 4],
  lean: [0.001, 1.5],
  start: [0.01, 0.5],
  click: [0.0005, 1],
  width: [0.0002, 0.003],
  cut: [300, 16_000],
});
/** A tom has low noise beside its ringing circuit. The kick and the congas have none. */
const tom = (pitch: number): Ranges => ({
  ...drum(pitch),
  noise: [0.001, 8],
  dark: [120, 3000],
  air: [0.01, 0.8],
});

const metal: Ranges = {
  duty: [0.3, 0.5],
  band: [5000, 11_000],
  q: [0.5, 6],
  thin: [1000, 10_000],
  t60: [0.03, 4],
  hold: [0.01, 3],
  shut: [0.005, 1],
  attack: [0.0002, 0.01],
};

/** What the search may turn, for each sound */
const RANGES: Readonly<Record<string, Ranges>> = {
  BD: drum(49.6),
  SD: {
    // The two tones of the snare, read from the recording: the lower from 30 ms on, and the
    // upper in its first 60 ms, after which it is gone
    low: [172.1 * 0.997, 172.1 * 1.003],
    high: [339 * 0.995, 339 * 1.005],
    start: [0.01, 0.5],
    rise: [0.005, 1.5],
    lift: [0.005, 1.5],
    bend: [0.001, 0.03],
    t1: [0.03, 0.6],
    t2: [0.02, 0.4],
    upper: [0.01, 4],
    noise: [0.02, 30],
    snappy: [500, 4000],
    top: [2000, 20_000],
    air: [0.03, 1.5],
    click: [0.0005, 1],
  },
  CP: {
    band: [700, 2000],
    q: [0.5, 6],
    thin: [200, 1500],
    gap: [0.006, 0.016],
    sharp: [0.004, 0.05],
    last: [0.02, 0.4],
    tail: [0.003, 1],
    room: [0.1, 2],
    dim: [500, 16_000],
  },
  CH: metal,
  OH: metal,
  CY: {
    ...metal,
    q: [0.3, 6],
    t60: [0.03, 6],
    quick: [0.02, 2],
    ring: [0.02, 0.98],
    edge: [3000, 16_000],
    roof: [8000, 40_000],
    under: [2000, 5000],
    wide: [0.3, 12],
    brief: [0.02, 6],
    below: [0.003, 10],
  },
  RS: {
    high: [1660, 1760],
    low: [440, 475],
    start: [0.01, 0.5],
    t1: [0.004, 0.2],
    t2: [0.004, 0.2],
    lower: [0.01, 3],
    click: [0.0005, 1],
    thin: [100, 3000],
    gate: [0.005, 0.1],
    attack: [0.0001, 0.004],
    drive: [0.05, 8],
    lean: [0.001, 2],
  },
  LT: tom(88.3),
  MT: tom(134.9),
  HT: tom(186.7),
  CB: {
    duty: [0.3, 0.5],
    band: [650, 1200],
    q: [1, 14],
    thin: [100, 800],
    past: [0.002, 1],
    dull: [1000, 18_000],
    brief: [0.005, 0.15],
    t60: [0.1, 1.5],
    long: [0.02, 2],
  },
  HC: drum(412.3),
  MC: drum(280.9),
  LC: drum(200.4),
  MA: { thin: [2000, 12_000], top: [8000, 20_000], t60: [0.005, 0.2], attack: [0.001, 0.03] },
  CL: {
    // The tone of the claves, read from the recording
    high: [2415, 2429],
    low: [400, 2400],
    start: [0.01, 0.5],
    t1: [0.01, 0.3],
    t2: [0.004, 0.2],
    lower: [0.0005, 0.5],
    click: [0.0005, 1],
    thin: [100, 2000],
    gate: [0.02, 0.4],
    attack: [0.0001, 0.004],
    drive: [0.05, 8],
    lean: [0.001, 2],
  },
};

/**
 * The tones in Hz of a sound with more than one ringing circuit, read from its recording. The
 * search then hears how long each of them rings.
 */
const TONES: Readonly<Record<string, readonly number[]>> = { SD: [172.1, 339] };

/** Numbers that are not searched for */
const FIXED: Readonly<Record<string, Numbers>> = { CP: { bursts: 3 } };

const recording = (id: string) => {
  const { rate, channels } = decodeWav(readFileSync(resolve(SAMPLES, `${id}.wav`)));
  return { rate, samples: channels[0] };
};

/** The shortest sound that is rendered, in seconds: a rim is over sooner, and silence follows it */
const SHORTEST = 0.06;

/** Seconds until a recording has fallen for good by 60 dB, with a little room behind it */
function lengthOf(samples: Float32Array, rate: number) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  let last = samples.length - 1;
  while (last > 0 && Math.abs(samples[last]) < peak / 1000) last--;
  return rounded(Math.max(SHORTEST, Math.min(samples.length, last + 0.03 * rate) / rate));
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => (flag(name) ? args[args.indexOf(name) + 1] : undefined);
const tries = Number(option('--tries') ?? 3000);
const named = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--tries');
const unknown = named.filter((id) => !RANGES[id]);
if (unknown.length || !Number.isInteger(tries) || tries < 1)
  fail(
    `Usage: npm run fit -- [${Object.keys(RANGES).join(' ')}] [--all] [--fresh] [--tries 3000] [--write]`,
  );
const searched = new Set(flag('--all') ? Object.keys(RANGES) : named);

const values: Record<string, Numbers> = {};
const distances: Record<string, number> = {};
const tops: Record<string, number> = {};
console.log(
  'sound   apart  spectrum  time  level    top   body   tone   peak   (decibels, less is closer)',
);
for (const id of Object.keys(RANGES)) {
  const { rate, samples } = recording(id);
  const wanted = wantedOf(samples, rate, TONES[id]);
  const fixed = { ...FIXED[id], time: lengthOf(samples, rate) };
  const render = (numbers: Numbers) => TUONI_VOICES[id]({ ...numbers, ...fixed })(rate);
  const known = TUONI_VALUES[id] as Numbers | undefined;
  // Numbers from before a range was changed are a place to start from and nothing to keep
  const complete =
    known &&
    Object.entries(RANGES[id]).every(
      ([name, [min, max]]) => known[name] >= min * 0.999 && known[name] <= max * 1.001,
    );
  const kept = complete
    ? Object.fromEntries(Object.keys(RANGES[id]).map((name) => [name, known[name]]))
    : undefined;
  let numbers = kept;
  if (searched.has(id) || !kept) {
    const found = search(RANGES[id], render, wanted, {
      tries,
      seed: 808 + id.charCodeAt(0) * 31 + id.charCodeAt(1),
      // A fresh search leaves the numbers that are there, which may sit in a hollow of their own
      start: flag('--fresh') ? undefined : known,
    });
    // It is kept only when it is closer than what was there
    if (!kept || found.apart.total < apart(render(kept), wanted).total) numbers = found.numbers;
  }
  if (!numbers) throw new Error(`No numbers for ${id}`);
  values[id] = { ...numbers, ...fixed };
  const result = apart(render(numbers), wanted);
  distances[id] = Number(result.distance.toFixed(1));
  tops[id] = Number(result.top.toFixed(1));
  const edge = Object.entries(numbers)
    .filter(([name, value]) => RANGES[id][name].some((end) => Math.abs(value / end - 1) < 0.005))
    .map(([name]) => name);
  console.log(
    [
      id.padEnd(5),
      result.distance.toFixed(1).padStart(7),
      result.spectrum.toFixed(1).padStart(9),
      result.time.toFixed(1).padStart(5),
      result.level.toFixed(1).padStart(6),
      result.top.toFixed(1).padStart(6),
      result.body.toFixed(1).padStart(6),
      (TONES[id] ? result.tone.toFixed(1) : '').padStart(6),
      result.peak.toFixed(1).padStart(6),
      edge.length ? `  at the end of its range: ${edge.join(', ')}` : '',
    ].join(' '),
  );
}

if (flag('--levels')) {
  // The loudest 50 ms of the model at its level are as loud as those of the recording at its own.
  console.log('\nLevels for the table of sounds:');
  for (const id of Object.keys(RANGES)) {
    const { rate, samples } = recording(id);
    const level = voices.find((voice) => voice.id === id)!.levels['tr-808']!;
    const model = TUONI_VOICES[id](values[id])(rate);
    console.log(`  ${id}: ${((level * loudest(samples, rate)) / loudest(model, rate)).toFixed(2)}`);
  }
}

if (flag('--write')) {
  const text = [
    '// The numbers of the model of the TR-808 in tuoni-model.ts, fitted to the recordings of the machine',
    '// in client/samples/808. Written by `npm run fit -- --all --write`: change the model or the',
    '// ranges of the search there and run it again, and do not edit the numbers by hand.',
    'export const TUONI_VALUES: Readonly<Record<string, Readonly<Record<string, number>>>> = ',
    JSON.stringify(values),
    ';',
    '',
    '/** Decibels that each sound is from its recording by the measure of `npm run match`: less is closer */',
    'export const TUONI_APART: Readonly<Record<string, number>> = ',
    JSON.stringify(distances),
    ';',
    '',
    '/**',
    ' * Decibels between each sound and its recording in what they have above 1 to 14 kHz over time,',
    ' * which is where an ear finds a hiss that the measure above is deaf to: less is closer',
    ' */',
    'export const TUONI_TOP: Readonly<Record<string, number>> = ',
    JSON.stringify(tops),
    ';',
  ].join('\n');
  const config = await resolveConfig(VALUES_FILE);
  writeFileSync(VALUES_FILE, await format(text, { ...config, filepath: VALUES_FILE }));
  console.log(`\nWrote ${VALUES_FILE}`);
}
