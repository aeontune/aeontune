import { writeFileSync } from 'node:fs';
import { readSound } from './audio-file.js';
import { arguments_, bars, fail, numeric } from './cli.js';
import { compareSounds, comparisonTable } from './sound-compare.js';
import type { Part } from './sound-compare.js';
import { evenParts, GRID_OPTIONS, projectParts, songGrid, writtenParts } from './song-grid.js';

/*
 * Compare a render with the song, or the file of one track with a stem:
 *
 *   npm run compare -- <render.wav> <reference.wav> --structure <structure.json>
 *     [--project <song.aeon> | --parts "Intro:1-8,Verse:9-24" | --every 8] [--bars 9-24]
 *     [--render-bar1 0] [--render-from 1] [--top 20] [--json <file>]
 *
 * `--bar1` and the structure say where bar 1 is in the reference. A render of a project starts
 * on bar 1, unless `--render-bar1` or `--render-from` tells otherwise.
 */

const { paths, options } = arguments_([
  ...GRID_OPTIONS,
  '--project',
  '--parts',
  '--every',
  '--bars',
  '--render-bar1',
  '--render-from',
  '--top',
  '--json',
]);
if (paths.length !== 2)
  fail('Usage: npm run compare -- <render.wav> <reference.wav> --structure <structure.json>');
const project = options.has('--project')
  ? await projectParts(options.get('--project')!)
  : undefined;
const grid = songGrid(options);
const bpm = grid.bpm ?? project?.bpm ?? fail('Give the tempo with --structure or --bpm.');
const bar1 = grid.bar1 ?? 0;
const barSeconds = 240 / bpm;
const [render, reference] = paths.map((path) => readSound(path));
const renderBar1 =
  numeric(options, '--render-bar1') ?? (1 - (numeric(options, '--render-from') ?? 1)) * barSeconds;
/** The bars that both sounds have whole */
const whole = (frames: number, rate: number, start: number) =>
  Math.floor((frames / rate - start) / barSeconds + 0.02);
const last = Math.min(
  whole(render.channels[0].length, render.rate, renderBar1),
  whole(reference.channels[0].length, reference.rate, bar1),
);
const first = Math.max(1, Math.ceil(-renderBar1 / barSeconds - 0.02) + 1);
if (last < first) fail('The two sounds have no bar in common.');
const range = options.has('--bars') ? bars(options.get('--bars')!) : { from: first, to: last };
const from = Math.max(first, range.from);
const to = Math.min(last, range.to);

const wanted: Part[] = options.has('--parts')
  ? writtenParts(options.get('--parts')!)
  : project?.parts.length
    ? project.parts
    : evenParts(from, to, numeric(options, '--every') ?? 8);
const parts = wanted
  .map((part) => ({ ...part, from: Math.max(from, part.from), to: Math.min(to, part.to) }))
  .filter((part) => part.to >= part.from);
if (!parts.length) fail('No part is inside the bars that both sounds have.');

const result = compareSounds(
  { ...render, bar1: renderBar1 },
  { ...reference, bar1 },
  bpm,
  parts,
);
console.log(comparisonTable(result, numeric(options, '--top') ?? 20));
const json = options.get('--json');
if (json) writeFileSync(json, JSON.stringify(result, null, 1) + '\n');
