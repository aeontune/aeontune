import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readSound } from './audio-file.js';
import { arguments_, bars, fail, numeric } from './cli.js';
import { pitch } from './example-song-kit.js';
import { fullGrid, GRID_OPTIONS } from './song-grid.js';
import { CHORD_RATE, chordTable, transcribeChords } from './transcribe-chords.js';
import { drumTable, transcribeDrums } from './transcribe-drums.js';
import type { DrumOptions } from './transcribe-drums.js';
import { LINE_RATE, lineTable, transcribeLine } from './transcribe-line.js';
import type { Grid } from './transcription.js';

/*
 * Write down what a stem plays, for `play` and `chords` of the song kit:
 *
 *   npm run transcribe -- drums <stem.wav> --structure <structure.json> --out <drums.json>
 *     [--only kick,snare,hat,tom] [--threshold 0.22] [--merge 0.12] [--steps 16]
 *   npm run transcribe -- line <stem.wav> --structure ... [--low E1] [--high C4] [--floor 26]
 *   npm run transcribe -- chords <stem.wav> [<stem.wav> ...] --structure ... [--unit half]
 *
 * Several files are added together. `--bars 9-24` keeps to a part of the song.
 */

const { paths, options } = arguments_([
  ...GRID_OPTIONS,
  '--out',
  '--bars',
  '--only',
  '--threshold',
  '--merge',
  '--steps',
  '--low',
  '--high',
  '--floor',
  '--unit',
  '--hold',
]);
const [kind, ...files] = paths;
if (!['drums', 'line', 'chords'].includes(kind) || !files.length)
  fail('Usage: npm run transcribe -- drums|line|chords <stem.wav> --structure <structure.json>');
const rate = kind === 'drums' ? 48_000 : kind === 'line' ? LINE_RATE : CHORD_RATE;
const sounds = files.map((file) => readSound(file, rate, 1).channels[0]);
const samples = new Float32Array(Math.max(...sounds.map(({ length }) => length)));
for (const sound of sounds) sound.forEach((value, i) => (samples[i] += value));

const found = fullGrid(options);
const barSeconds = 240 / found.bpm;
const count = found.bars ?? Math.floor((samples.length / rate - found.bar1) / barSeconds + 0.02);
const range = options.has('--bars') ? bars(options.get('--bars')!) : { from: 1, to: count };
const steps = numeric(options, '--steps') ?? 16;
if (![8, 12, 16, 24, 32].includes(steps)) fail('--steps is 8, 12, 16, 24 or 32.');
const grid: Grid = {
  bpm: found.bpm,
  bar1: found.bar1 + (range.from - 1) * barSeconds,
  bars: Math.min(count, range.to) - range.from + 1,
  steps,
};
if (grid.bars < 1) fail('The song has none of these bars.');
/** Bars of a part count as bars of the song. */
const placed = <T extends { bar: number }>(items: readonly T[]) =>
  items.map((item) => ({ ...item, bar: item.bar + range.from - 1 }));

function transcribed(): { result: object; table: string } {
  const merge = numeric(options, '--merge');
  if (kind === 'drums') {
    const only = options.get('--only')?.split(',') as DrumOptions['only'];
    if (only?.some((part) => !['kick', 'snare', 'hat', 'tom'].includes(part)))
      fail('--only takes kick, snare, hat and tom.');
    const threshold = numeric(options, '--threshold');
    const heard = transcribeDrums(samples, rate, grid, {
      ...(only && { only }),
      ...(threshold !== undefined && { threshold }),
      ...(merge !== undefined && { merge }),
    });
    const result = { ...heard, order: placed(heard.order) };
    return { result, table: drumTable(result, steps) };
  }
  if (kind === 'line') {
    const note = (name: string) => {
      const text = options.get(name);
      return text === undefined ? undefined : /^\d+$/.test(text) ? Number(text) : pitch(text);
    };
    const [low, high, floorDb] = [note('--low'), note('--high'), numeric(options, '--floor')];
    const heard = transcribeLine(samples, grid, {
      ...(low !== undefined && { low }),
      ...(high !== undefined && { high }),
      ...(floorDb !== undefined && { floorDb }),
      ...(merge !== undefined && { merge }),
    });
    const result = {
      ...heard,
      order: placed(heard.order),
      heard: heard.heard.map((item) => ({ ...item, tick: item.tick + (range.from - 1) * 1920 })),
    };
    return { result, table: lineTable(result, steps) };
  }
  const units = { beat: 4, half: 2, bar: 1 } as const;
  const unit = options.get('--unit') ?? 'half';
  if (!(unit in units)) fail('--unit is beat, half or bar.');
  const hold = numeric(options, '--hold');
  const heard = transcribeChords(samples, grid, {
    perBar: units[unit as keyof typeof units],
    ...(hold !== undefined && { hold }),
  });
  const result = { ...heard, chords: placed(heard.chords) };
  return { result, table: chordTable(result) };
}

const { result, table } = transcribed();
console.log(table);
const out = options.get('--out');
if (out) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
}
