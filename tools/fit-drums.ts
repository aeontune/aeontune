import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { voices } from '../client/drum-sounds.js';
import { rms } from '../client/drum-synth/spectrum.js';
import { TUONI_VOICES } from '../client/drum-synth/tuoni-model.js';
import { TUONI_VALUES } from '../client/drum-synth/tuoni-model-values.js';
import { decodeWav } from './audio-file.js';
import { apart, rounded, search, wantedOf } from './drum-fit.js';
import type { Numbers, Range } from './drum-fit.js';
import { fail } from './cli.js';

/*
 * Fits the model of the TR-808 to the recordings of the machine in client/samples/808: for each
 * sound it searches the numbers of the model that bring it closest to the recording, by the
 * measure of `npm run match` and the level over time. It starts from the numbers that are in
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

/** One ringing circuit with a click. The pitch is what the recording ends at, give or take a little. */
const drum = (to: Range, noise: Range = [0.0005, 0.5]): Ranges => ({
  to,
  rise: [0.01, 4],
  bend: [0.001, 0.05],
  drift: [0.001, 0.6],
  slow: [0.02, 0.4],
  t60: [0.05, 3],
  drive: [0.01, 3],
  start: [0.01, 0.5],
  click: [0.0005, 1],
  width: [0.0002, 0.003],
  cut: [300, 12_000],
  noise,
  dark: [200, 6000],
  air: [0.01, 0.6],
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
  BD: drum([47, 53]),
  SD: {
    low: [165, 180],
    high: [320, 360],
    start: [0.01, 0.5],
    rise: [0.005, 1.5],
    bend: [0.001, 0.03],
    t1: [0.03, 0.6],
    t2: [0.02, 0.4],
    upper: [0.01, 2],
    noise: [0.02, 4],
    snappy: [500, 6000],
    top: [4000, 16_000],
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
  },
  CH: metal,
  OH: metal,
  CY: {
    ...metal,
    quick: [0.02, 0.6],
    ring: [0.02, 0.9],
    under: [2500, 5000],
    wide: [0.5, 8],
    brief: [0.02, 3],
    below: [0.003, 3],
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
    drive: [0.05, 8],
    lean: [0.001, 2],
  },
  LT: drum([85, 92]),
  MT: drum([131, 139]),
  HT: drum([165, 192]),
  CB: {
    duty: [0.3, 0.5],
    band: [650, 1200],
    q: [1, 14],
    thin: [100, 800],
    past: [0.002, 1],
    brief: [0.005, 0.15],
    t60: [0.1, 1.5],
    long: [0.02, 2],
  },
  // A conga has no noise in its circuit, so its noise stays as good as off.
  HC: drum([405, 420], [0.0005, 0.02]),
  MC: drum([276, 287], [0.0005, 0.02]),
  LC: drum([196, 204], [0.0005, 0.02]),
  MA: { thin: [2000, 12_000], top: [8000, 20_000], t60: [0.005, 0.2], attack: [0.001, 0.03] },
  CL: {
    high: [2390, 2450],
    low: [400, 2400],
    start: [0.01, 0.5],
    t1: [0.01, 0.3],
    t2: [0.004, 0.2],
    lower: [0.0005, 0.5],
    click: [0.0005, 1],
    thin: [100, 2000],
    gate: [0.02, 0.4],
    drive: [0.05, 8],
    lean: [0.001, 2],
  },
};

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
console.log('sound   apart  spectrum  time  level   (decibels, less is closer)');
for (const id of Object.keys(RANGES)) {
  const { rate, samples } = recording(id);
  const wanted = wantedOf(samples, rate);
  const fixed = { ...FIXED[id], time: lengthOf(samples, rate) };
  const render = (numbers: Numbers) => TUONI_VOICES[id]({ ...numbers, ...fixed })(rate);
  const known = TUONI_VALUES[id] as Numbers | undefined;
  const complete = known && Object.keys(RANGES[id]).every((name) => known[name] !== undefined);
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
      edge.length ? `  at the end of its range: ${edge.join(', ')}` : '',
    ].join(' '),
  );
}

if (flag('--levels')) {
  // The loudest 50 ms of the model at its level are as loud as those of the recording at its own.
  const loudest = (samples: Float32Array, rate: number) => {
    const size = Math.round(0.05 * rate);
    let top = 0;
    for (let from = 0; from + size <= samples.length; from += Math.round(size / 10))
      top = Math.max(top, rms(samples, from, from + size));
    return top || rms(samples);
  };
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
  ].join('\n');
  const config = await resolveConfig(VALUES_FILE);
  writeFileSync(VALUES_FILE, await format(text, { ...config, filepath: VALUES_FILE }));
  console.log(`\nWrote ${VALUES_FILE}`);
}
