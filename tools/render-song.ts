import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { openProjectFile } from '../shared/project-file.js';
import { cutWav } from './audio-file.js';
import { arguments_, bars, fail } from './cli.js';
import { renderFiles } from './render-files.js';
import type { RenderJob } from './render-page.js';

/*
 * Render an .aeon file to WAV without the studio, with the same code as Save WAV:
 *
 *   npm run render -- <song.aeon> [--out <mix.wav>] [--stems <folder>] [--mode mixed|dry|raw]
 *     [--only <track,...>] [--mute <track,...>] [--bars 9-16] [--no-mix] [--float] [--jobs 4]
 *
 * `--stems` writes a file for each track without its group, and then one for each group, which is
 * its tracks through its channel. `--only` and `--mute` take tracks and groups.
 *
 * `--float` writes the mix with floats in place of 24 bits. They keep the peaks that the limiter
 * lets through above full scale, which `npm run loudness` then measures.
 *
 * It serves a page on a free port of this computer and opens it in a browser without a window.
 * Both end with the tool, so several renders can run at the same time.
 */

const { paths, options, flags } = arguments_(
  ['--out', '--stems', '--mode', '--only', '--mute', '--bars', '--jobs'],
  ['--no-mix', '--float'],
);
if (paths.length !== 1) fail('Usage: npm run render -- <song.aeon> [--out mix.wav] [--stems dir]');
const file = resolve(paths[0]);
if (!existsSync(file)) fail(`There is no file ${file}`);
const range = options.has('--bars') ? bars(options.get('--bars')!) : undefined;
const mode = options.get('--mode') ?? 'mixed';
if (mode !== 'mixed' && mode !== 'dry' && mode !== 'raw') fail('--mode is mixed, dry or raw.');
const stems = options.has('--stems') ? resolve(options.get('--stems')!) : undefined;
const out = resolve(options.get('--out') ?? file.replace(/\.aeon$/i, '') + '.wav');
const list = (name: string) =>
  options
    .get(name)
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const job: RenderJob = {
  mix: !flags.has('--no-mix'),
  float: flags.has('--float'),
  stems: stems === undefined ? undefined : mode,
  only: list('--only'),
  mute: list('--mute'),
  endBar: range?.to,
  jobs: Number(options.get('--jobs') ?? 4),
};
if (!(job.jobs >= 1)) fail('--jobs is a number from 1.');
if (!job.mix && !stems) fail('--no-mix needs --stems.');

const started = performance.now();
const { project } = await openProjectFile(new Blob([readFileSync(file)]));
const barSeconds = 240 / project.tempoMap[0].bpm;
const written: string[] = [];
await renderFiles(file, job, (name, part) => {
  const target = name === 'mix' ? out : join(stems!, `${name}.wav`);
  mkdirSync(dirname(target), { recursive: true });
  if (range && range.from > 1)
    writeFileSync(target, cutWav(readFileSync(part), (range.from - 1) * barSeconds));
  else {
    // Another disk cannot take a rename.
    try {
      renameSync(part, target);
    } catch {
      writeFileSync(target, readFileSync(part));
    }
  }
  written.push(target);
}).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
const seconds = (performance.now() - started) / 1000;
const length = ((project.songEndTick ?? project.durationTicks) / project.ppq / 4) * barSeconds;
for (const path of written.sort()) console.log(path);
console.log(
  `${basename(file)}: ${written.length} files of ${Math.round(length)} s of song in ${seconds.toFixed(1)} s`,
);
