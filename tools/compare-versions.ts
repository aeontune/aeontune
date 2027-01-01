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
import { openProjectFile, projectJson } from '../shared/project-file.js';
import { decodeWav } from './audio-file.js';
import { arguments_, fail } from './cli.js';
import { renderFiles } from './render-files.js';
import type { RenderJob } from './render-page.js';
import { SOUND_LIMITS, soundDifference, withinLimits } from './version-sound.js';

/*
 * Render a song in the web version and in a desktop version, and measure how far they are apart:
 *
 *   npm run compare:versions -- <song.aeon> [--version tauri|rust] [--mode raw,dry,mixed]
 *     [--out <folder>] [--json <file>]
 *
 * Raw is the instrument of a track alone, dry its channel without inserts and mixed all of it. The
 * mix is always compared. Web is a Chromium. Build the other version before:
 *
 *   npm run build:desktop:checks     for Tauri, which is compared without --version
 *   npm run build:desktop:render     for Rust
 *
 * The Rust version does not have all instruments yet. What needs a missing one is listed and not
 * compared. It ends with 1 when a file is over its limit or nothing was compared.
 */

const root = resolve(fileURLToPath(import.meta.url), '../..');
const VERSIONS = {
  tauri: { program: 'aeontune-tauri', build: 'build:desktop:checks' },
  rust: { program: 'aeon-render', build: 'build:desktop:render' },
} as const;
const MODES = ['raw', 'dry', 'mixed'] as const;
const { paths, options } = arguments_(['--version', '--mode', '--out', '--json']);
if (paths.length !== 1) fail('Usage: npm run compare:versions -- <song.aeon>');
const song = resolve(paths[0]);
if (!existsSync(song)) fail(`There is no file ${song}`);
const modes = (options.get('--mode') ?? MODES.join(',')).split(',') as (typeof MODES)[number][];
if (!modes.every((mode) => MODES.includes(mode))) fail('--mode takes raw, dry and mixed.');
const version = options.get('--version') ?? 'tauri';
if (version !== 'tauri' && version !== 'rust') fail('--version takes tauri or rust.');
const program = join(root, 'desktop/target/release', VERSIONS[version].program);
if (!existsSync(program)) fail(`Run npm run ${VERSIONS[version].build} first.`);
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
const run = (arguments_: string[], env: NodeJS.ProcessEnv = {}) => {
  const done = spawnSync(program, arguments_, {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 600_000,
  });
  if (done.status !== 0) fail(`The ${version} version failed.\n${done.stdout}${done.stderr}`);
  return done.stdout;
};
/** The files that need an instrument that the version does not have, with the tracks that do */
const silent = new Map<string, string>();

/** Render a job in the other version into a folder. */
async function renderOther(mode: string, job: RenderJob, into: string) {
  if (version === 'tauri') {
    const check = { kind: 'render', project: song, out: into, render: job };
    run([], { AEONTUNE_CHECK: JSON.stringify(check) });
    return;
  }
  const { project } = await openProjectFile(new Blob([readFileSync(song)]));
  const json = join(out, 'project.json');
  writeFileSync(json, projectJson(project));
  for (const line of run([json, into, ...(job.mix ? ['--mix'] : []), '--stems', mode]).split(
    '\n',
  )) {
    const [, name, tracks] = /^silent (.*)\t(.*)$/.exec(line) ?? [];
    if (name) silent.set(name, tracks);
  }
}

const rows = [];
for (const [mode, job] of jobs) {
  const web = folder('web', mode);
  await renderFiles(song, job, (name, part) =>
    writeFileSync(join(web, `${name}.wav`), readFileSync(part)),
  ).catch((error: unknown) => fail(String(error)));
  const desktop = folder(version, mode);
  await renderOther(mode, job, desktop);
  const wavs = (path: string) => readdirSync(path).filter((name) => name.endsWith('.wav'));
  for (const name of new Set([...wavs(web), ...wavs(desktop)])) {
    if (silent.has(name)) continue;
    const files = [join(web, name), join(desktop, name)];
    const kind = name === 'mix.wav' ? 'mix' : mode;
    if (!files.every(existsSync)) {
      rows.push({ name, kind, missing: existsSync(files[0]) ? version : 'web', passed: false });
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
console.log(`\nCompared web with ${version}.`);
if (silent.size) {
  console.log('\nNot compared, because these instruments are missing:');
  for (const [name, tracks] of silent) console.log(`- ${name}: ${tracks}`);
}
console.log(`The files are in ${out}`);
if (options.has('--json'))
  writeFileSync(
    options.get('--json')!,
    JSON.stringify({ song, version, rows, silent: [...silent.keys()] }, null, 1) + '\n',
  );
if (!rows.length || rows.some(({ passed }) => !passed)) process.exitCode = 1;
