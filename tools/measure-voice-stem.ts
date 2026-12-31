import { readFileSync } from 'node:fs';
import { readSound } from './audio-file.js';
import { arguments_, fail } from './cli.js';
import { measureStem, STEM_RATE } from './voice-stem.js';

const { paths, options } = arguments_(['--reference']);
if (paths.length !== 2)
  fail('Usage: npm run voices:stem -- voice.wav intervals.json [--reference aligned.wav]');
const [file, intervals] = paths;
const reference = options.get('--reference');
const rows = measureStem(
  readSound(file, STEM_RATE),
  JSON.parse(readFileSync(intervals, 'utf8')),
  reference === undefined ? undefined : readSound(reference, STEM_RATE),
);
console.log('start(s)\tend(s)\tsustain\tcough\tbeep\twhistle');
const flag = (value?: boolean) => (value === undefined ? 'n/a' : value ? 'yes' : '-');
for (const row of rows)
  console.log(
    [
      row.start,
      row.end,
      row.sustain.toFixed(2),
      flag(row.cough),
      flag(row.beep),
      flag(row.whistle),
    ].join('\t'),
  );
for (const name of ['cough', 'beep', 'whistle'] as const) {
  const tested = rows.filter((row) => row[name] !== undefined);
  console.log(
    `${name}: ${tested.length ? `${tested.filter((row) => row[name]).length}/${tested.length}` : 'n/a'}`,
  );
}
