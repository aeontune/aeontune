import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeWav } from './audio-file.js';
import { arguments_, fail } from './cli.js';
import { renderFiles } from './render-files.js';
import type { RenderJob } from './render-page.js';
import { SOUND_LIMITS, soundDifference, withinLimits } from './version-sound.js';

/*
 * Render a song in the web version and in a desktop version, and measure how far they are apart:
 *
 *   npm run compare:versions -- <song.aeon> [--mode raw,dry,mixed] [--out <folder>] [--json <file>]
 *
 * Raw is the instrument of a track alone, dry its channel without inserts and mixed all of it. The
 * mix is always compared. Web is a Chromium. Build the Tauri version with its checks before:
 *
 *   npm run build:desktop:checks
 *
 * It ends with 1 when a file is over its limit or there is no version to compare with.
 */

const root = resolve(fileURLToPath(import.meta.url), '../..');
const tauri = join(root, 'desktop/target/release/aeontune-tauri');
const MODES = ['raw', 'dry', 'mixed'] as const;
const { paths, options } = arguments_(['--mode', '--out', '--json']);
if (paths.length !== 1) fail('Usage: npm run compare:versions -- <song.aeon>');
const song = resolve(paths[0]);
if (!existsSync(song)) fail(`There is no file ${song}`);
const modes = (options.get('--mode') ?? MODES.join(',')).split(',') as (typeof MODES)[number][];
if (!modes.every((mode) => MODES.includes(mode))) fail('--mode takes raw, dry and mixed.');
if (!existsSync(tauri)) fail('There is no Tauri version. Run npm run build:desktop:checks.');
const out = options.has('--out')
  ? resolve(options.get('--out')!)
  : mkdtempSync(join(tmpdir(), 'aeontune-versions-'));

const jobs = modes.map(
  (mode, index) =>
    [mode, { mix: index === 0, float: true, stems: mode, jobs: 4 } satisfies RenderJob] as const,
);
const folder = (version: string, mode: string) => {
  const path = join(out, version, mode);
  mkdirSync(path, { recursive: true });
  return path;
};
const rows = [];
for (const [mode, job] of jobs) {
  const web = folder('web', mode);
  await renderFiles(song, job, (name, part) =>
    writeFileSync(join(web, `${name}.wav`), readFileSync(part)),
  ).catch((error: unknown) => fail(String(error)));
  const desktop = folder('tauri', mode);
  const done = spawnSync(tauri, {
    env: {
      ...process.env,
      AEONTUNE_CHECK: JSON.stringify({ kind: 'render', project: song, out: desktop, render: job }),
    },
    encoding: 'utf8',
    timeout: 600_000,
  });
  if (done.status !== 0) fail(`The Tauri version failed.\n${done.stdout}${done.stderr}`);
  const wavs = (path: string) => readdirSync(path).filter((name) => name.endsWith('.wav'));
  for (const name of new Set([...wavs(web), ...wavs(desktop)])) {
    const files = [join(web, name), join(desktop, name)];
    const kind = name === 'mix.wav' ? 'mix' : mode;
    if (!files.every(existsSync)) {
      rows.push({ name, kind, missing: existsSync(files[0]) ? 'tauri' : 'web', passed: false });
      continue;
    }
    const [first, second] = files.map((path) => decodeWav(readFileSync(path)));
    const difference = soundDifference(first, second);
    const limits = SOUND_LIMITS[kind === 'raw' ? 'raw' : 'mixer'];
    rows.push({ name, kind, ...difference, passed: withinLimits(difference, limits) });
  }
}

const number = (value: number, digits = 1) =>
  Number.isFinite(value) ? value.toFixed(digits) : 'none';
console.log('| File | What | Difference dBFS | Peak dBFS | At s | Lag | LU | True peak dB | |');
console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
for (const row of rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)))
  console.log(
    'missing' in row
      ? `| ${row.name} | ${row.kind} | | | | | | | no file from ${row.missing} |`
      : `| ${row.name} | ${row.kind} | ${number(row.level)} | ${number(row.peak)} | ` +
          `${number(row.at, 2)} | ${row.lag} | ${number(row.loudness, 2)} | ` +
          `${number(row.truePeak, 2)} | ${row.passed ? 'within the limit' : '**over the limit**'} |`,
  );
console.log('\nCompared web with Tauri. The Rust version cannot render yet.');
console.log(`The files are in ${out}`);
if (options.has('--json'))
  writeFileSync(options.get('--json')!, JSON.stringify({ song, rows }, null, 1) + '\n');
if (!rows.length || rows.some(({ passed }) => !passed)) process.exitCode = 1;
