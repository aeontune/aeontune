import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { Biquad } from '../client/drum-synth/dsp.js';
import type { Render } from '../client/drum-synth/dsp.js';
import { KALEVA_VOICES } from '../client/drum-synth/kaleva.js';
import { KALEVA_VALUES } from '../client/drum-synth/kaleva-values.js';
import { TUONI_VOICES } from '../client/drum-synth/tuoni.js';
import { TUONI_VALUES } from '../client/drum-synth/tuoni-values.js';
import { RECORDED_LEVELS } from '../client/spike/kaleva-levels.js';
import { decodeWav } from './audio-file.js';
import { fail } from './cli.js';
import { apart, loudest, measure, measurements, search } from './drum-fit.js';
import type { Measured, Numbers } from './drum-fit.js';
import {
  KALEVA_BOTTOM,
  KALEVA_FIXED,
  KALEVA_RANGES,
  KALEVA_TONES,
  TUONI_FIXED,
  TUONI_RANGES,
} from './fit-ranges.js';
import type { Ranges } from './fit-ranges.js';

/*
 * Fits the models of the two big drum machines to recordings of them: for each sound it searches
 * the numbers of the model that bring it closest, by the measures of drum-fit.ts, inside the
 * ranges of fit-ranges.ts. It starts from the numbers that are there, so a second run can only
 * come closer.
 *
 * Tuoni is fitted to tuoni-measurements.json: levels in decibels, pitches and lengths, and no
 * sound. The recordings that they were read from are in the repository up to version 0.1.116. Kaleva
 * is fitted to the recordings that it played up to version 0.1.117, for as long as they are here.
 *
 *   npm run fit -- tuoni                          how far each sound is from its recording now
 *   npm run fit -- kaleva BD SD --tries 4000      search for the kick and the snare, and show the result
 *   npm run fit -- kaleva --all --write           search for every sound and write the numbers
 *   npm run fit -- kaleva CP --fresh --write      search again from nothing, and keep the result if it is closer
 *   npm run fit -- kaleva --levels                the levels for the table of sounds in drum-sounds.ts
 *
 * Nobody listens here. A smaller number is a closer spectrum and level, not a better drum.
 */

interface Machine {
  voices: Readonly<Record<string, (numbers: Numbers) => Render>>;
  values: Readonly<Record<string, Readonly<Numbers>>>;
  ranges: Readonly<Record<string, Ranges>>;
  fixed: Readonly<Record<string, Numbers>>;
  measured: () => Readonly<Record<string, Measured>>;
  /** The file of the model, without `.ts` */
  model: string;
  source: string;
}

/** The recordings of Kaleva are still there, and what is wanted is measured from them */
function recordings() {
  const folder = resolve(import.meta.dirname, '../client/samples/909');
  return Object.fromEntries(
    Object.keys(KALEVA_RANGES).map((id) => {
      const { rate, channels } = decodeWav(readFileSync(resolve(folder, `${id}.wav`)));
      const bottom = KALEVA_BOTTOM[id] && Biquad.highpass(rate, KALEVA_BOTTOM[id]);
      const samples = bottom ? channels[0].map((value) => bottom.process(value)) : channels[0];
      return [id, measure(samples, rate, RECORDED_LEVELS[id], KALEVA_TONES[id])];
    }),
  );
}

const MACHINES: Readonly<Record<string, Machine>> = {
  tuoni: {
    voices: TUONI_VOICES,
    values: TUONI_VALUES,
    ranges: TUONI_RANGES,
    fixed: TUONI_FIXED,
    measured: () => measurements('tuoni'),
    model: 'tuoni',
    source: 'tools/tuoni-measurements.json',
  },
  kaleva: {
    voices: KALEVA_VOICES,
    values: KALEVA_VALUES,
    ranges: KALEVA_RANGES,
    fixed: KALEVA_FIXED,
    measured: recordings,
    model: 'kaleva',
    source: 'client/samples/909',
  },
};

const [machine = '', ...args] = process.argv.slice(2);
if (!MACHINES[machine]) fail('Usage: npm run fit -- tuoni|kaleva [sounds] [options]');
const {
  model,
  source,
  ranges: RANGES,
  fixed: FIXED,
  voices: VOICES,
  values: VALUES,
} = MACHINES[machine];
const MEASURED = MACHINES[machine].measured();
const VALUES_FILE = resolve(import.meta.dirname, `../client/drum-synth/${model}-values.ts`);
const NAME = machine.toUpperCase();
const flag = (name: string) => args.includes(name);
const option = (name: string) => (flag(name) ? args[args.indexOf(name) + 1] : undefined);
const tries = Number(option('--tries') ?? 3000);
const named = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--tries');
const unknown = named.filter((id) => !RANGES[id]);
if (unknown.length || !Number.isInteger(tries) || tries < 1)
  fail(
    `Usage: npm run fit -- ${machine} [${Object.keys(RANGES).join(' ')}] [--all] [--fresh] [--tries 3000] [--write]`,
  );
const searched = new Set(flag('--all') ? Object.keys(RANGES) : named);

const values: Record<string, Numbers> = {};
const distances: Record<string, number> = {};
const tops: Record<string, number> = {};
console.log(
  'sound   apart  spectrum  time  level    top   body   tone   peak   (decibels, less is closer)',
);
for (const id of Object.keys(RANGES)) {
  const { wanted, seconds } = MEASURED[id];
  const { rate } = wanted;
  const fixed = { ...FIXED[id], time: seconds };
  const render = (numbers: Numbers) => VOICES[id]({ ...numbers, ...fixed })(rate);
  const known = VALUES[id] as Numbers | undefined;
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
      seed: (machine === 'tuoni' ? 808 : 909) + id.charCodeAt(0) * 31 + id.charCodeAt(1),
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
      (wanted.tones.length ? result.tone.toFixed(1) : '').padStart(6),
      result.peak.toFixed(1).padStart(6),
      edge.length ? `  at the end of its range: ${edge.join(', ')}` : '',
    ].join(' '),
  );
}

if (flag('--levels')) {
  // The loudest 50 ms of the model at its level are as loud as the recording was in the kit.
  console.log('\nLevels for the table of sounds:');
  for (const id of Object.keys(RANGES)) {
    const { wanted, loudness } = MEASURED[id];
    const sound = VOICES[id](values[id])(wanted.rate);
    console.log(`  ${id}: ${(loudness / loudest(sound, wanted.rate)).toFixed(2)}`);
  }
}

if (flag('--write')) {
  const text = [
    `// The numbers of the model in ${model}.ts, fitted to what was measured from a machine`,
    `// (${source}). Written by \`npm run fit -- ${machine} --all --write\`: change the model`,
    '// or the ranges of the search and run it again, and do not edit the numbers by hand.',
    `export const ${NAME}_VALUES: Readonly<Record<string, Readonly<Record<string, number>>>> = `,
    JSON.stringify(values),
    ';',
    '',
    '/** Decibels that each sound is from its recording by the measure of `npm run match`: less is closer */',
    `export const ${NAME}_APART: Readonly<Record<string, number>> = `,
    JSON.stringify(distances),
    ';',
    '',
    '/**',
    ' * Decibels between each sound and its recording in what they have above 1 to 14 kHz over time,',
    ' * which is where an ear finds a hiss that the measure above is deaf to: less is closer',
    ' */',
    `export const ${NAME}_TOP: Readonly<Record<string, number>> = `,
    JSON.stringify(tops),
    ';',
  ].join('\n');
  const config = await resolveConfig(VALUES_FILE);
  writeFileSync(VALUES_FILE, await format(text, { ...config, filepath: VALUES_FILE }));
  console.log(`\nWrote ${VALUES_FILE}`);
}
