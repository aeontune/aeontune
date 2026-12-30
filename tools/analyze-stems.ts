import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { analyzeStems, report } from './stem-analysis.js';

/*
 * Read the structure of a multitrack folder with one audio file for each stem:
 *
 *   npm run analyze:stems -- "<folder>" [--bpm 120] [--downbeat 0-3] [--out <folder>]
 *
 * The tempo comes from the name of the folder, as in "Song (120BPM)", unless it is given. With
 * `--out` it also writes structure.txt and structure.json there. It needs ffmpeg on the path.
 */

const RATE = 8000;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const options = new Map<string, string>();
const paths: string[] = [];
const given = process.argv.slice(2);
while (given.length) {
  const argument = given.shift()!;
  if (!argument.startsWith('--')) {
    paths.push(argument);
    continue;
  }
  const value = given.shift();
  if (!['--bpm', '--downbeat', '--out'].includes(argument) || value === undefined)
    fail(`Unknown option or missing value: ${argument}`);
  options.set(argument, value);
}
if (paths.length !== 1) fail('Usage: npm run analyze:stems -- "<folder>" [--bpm n] [--out dir]');

const folder = resolve(paths[0]);
const title = basename(folder);
const bpm = Number(options.get('--bpm') ?? /\((\d+(?:\.\d+)?)\s*BPM\)/i.exec(title)?.[1]);
if (!(bpm >= 20 && bpm <= 300)) fail('Give the tempo with --bpm, from 20 to 300.');
const downbeat = options.has('--downbeat') ? Number(options.get('--downbeat')) : undefined;
if (downbeat !== undefined && ![0, 1, 2, 3].includes(downbeat)) fail('--downbeat is 0 to 3.');

const files = readdirSync(folder)
  .filter((name) => !name.startsWith('.') && /\.(wav|aiff?|flac|mp3|m4a)$/i.test(name))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
if (!files.length) fail(`There are no audio files in ${folder}`);

function decode(file: string) {
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 2 ** 30 },
  );
  // A copy, because the bytes of a buffer need not start where a float can.
  return new Float32Array(new Uint8Array(bytes).buffer);
}

const stems = files.map((file) => ({
  name: file.replace(/\.[^.]+$/, ''),
  samples: decode(join(folder, file)),
}));
const lengths = stems.map(({ samples }) => samples.length);
if (Math.max(...lengths) - Math.min(...lengths) > RATE / 10)
  console.warn('The stems differ in length. Check that they start together.');

const analysis = analyzeStems(stems, RATE, bpm, downbeat);
const text = report(title, bpm, analysis);
console.log(text);

const out = options.get('--out');
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'structure.txt'), text);
  writeFileSync(join(out, 'structure.json'), JSON.stringify(analysis, null, 1) + '\n');
}
