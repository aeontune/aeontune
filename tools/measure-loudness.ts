import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  FULL_SCALE_24_BIT,
  countFullScale,
  measureLoudness,
  measurePeaks,
} from '../shared/loudness.js';
import { decodeWav, wavChunks } from './audio-file.js';
import { arguments_, fail } from './cli.js';

/*
 * Measure how loud WAV files are and whether they clip, by ITU-R BS.1770-4:
 *
 *   npm run loudness -- <file.wav> [<file.wav> ...] [--json <file>]
 *
 * For each file: the loudness of the whole in LUFS, the loudest 3 seconds, the true peak, the
 * highest sample, the distance from the loudness to the true peak, and the samples at full scale
 * with the longest row of them. A file with floats also shows how far above full scale it goes.
 */

const { paths, options } = arguments_(['--json']);
if (!paths.length) fail('Usage: npm run loudness -- <file.wav> [<file.wav> ...] [--json <file>]');

const rows = paths.map((path) => {
  const bytes = readFileSync(path);
  const { code, bits } = wavChunks(bytes);
  const { rate, channels } = decodeWav(bytes);
  const float = code === 3;
  const loudness = measureLoudness(channels, rate);
  const peaks = measurePeaks(channels);
  return {
    file: basename(path),
    format: `${float ? 'float' : 'int'} ${bits}`,
    seconds: channels[0].length / rate,
    ...loudness,
    ...peaks,
    peakToLoudness: peaks.truePeak - loudness.integrated,
    // An integer file cannot hold more than its highest sample, so the samples there are clipped.
    fullScale: countFullScale(channels, float || bits !== 24 ? 1 : FULL_SCALE_24_BIT),
  };
});

const number = (value: number, digits = 1) =>
  Number.isFinite(value) ? value.toFixed(digits) : '-inf';
const table = [
  ['File', 'Format', 'Seconds', 'LUFS', 'Max 3 s', 'dBTP', 'dBFS', 'PLR', 'At full scale', 'Row'],
  ...rows.map((row) => [
    row.file,
    row.format,
    number(row.seconds),
    number(row.integrated),
    number(row.shortTerm),
    number(row.truePeak, 2),
    number(row.sample, 2),
    number(row.peakToLoudness),
    String(row.fullScale.samples),
    String(row.fullScale.longest),
  ]),
];
const widths = table[0].map((_, column) => Math.max(...table.map((row) => row[column].length)));
for (const row of table)
  console.log(
    row
      .map((cell, column) => (column ? cell.padStart(widths[column]) : cell.padEnd(widths[column])))
      .join('  '),
  );
if (options.has('--json')) writeFileSync(options.get('--json')!, JSON.stringify(rows, null, 2));
