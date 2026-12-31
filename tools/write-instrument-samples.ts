import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { measureLoudness, measurePeaks } from '../shared/loudness.js';
import { decodeWav } from './audio-file.js';
import { arguments_, fail } from './cli.js';
import { INSTRUMENT_SAMPLES } from './instrument-samples.js';
import type { InstrumentSample } from './instrument-samples.js';
import { readRecording, writeSong } from './song-files.js';

/*
 * Render what the Instruments page plays, with the sound of the studio, as MP3 files:
 *
 *   npm run site:samples                       all samples
 *   npm run site:samples -- otava tr-808       those of some instruments, or single files
 *
 * It needs ffmpeg, and a browser as `npm run render` does.
 */

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const target = join(root, 'site/src/assets/samples');
/** Samples that are as loud as each other, unless the peaks of one do not allow it */
const LOUDNESS = -18;
const TRUE_PEAK = -1.5;
/** Seconds that a sample rings after its last bar, and how long it fades there */
const RING = 1.5;

const { paths: names } = arguments_([]);
const chosen = INSTRUMENT_SAMPLES.filter(
  ({ instrument, file }) => !names.length || names.includes(instrument) || names.includes(file),
);
for (const name of names)
  if (!chosen.some(({ instrument, file }) => name === instrument || name === file))
    fail(`There is no sample ${name}`);

const work = mkdtempSync(join(tmpdir(), 'aeontune-samples-'));

const rendered = new Map<string, Promise<{ wav: string; seconds: number }>>();
function render(sample: InstrumentSample) {
  const known = rendered.get(sample.file);
  if (known) return known;
  const made = (async () => {
    const source = INSTRUMENT_SAMPLES.find(({ file }) => file === sample.loopOf);
    const loop = source && (await readRecording('loop', (await render(source)).wav));
    const project = sample.build(loop);
    const song = join(work, `${sample.file}.aeon`);
    const wav = join(work, `${sample.file}.wav`);
    await writeSong(project, song);
    await run(join(root, 'node_modules/.bin/tsx'), [
      join(root, 'tools/render-song.ts'),
      song,
      '--out',
      wav,
    ]);
    const { durationTicks, ppq, tempoMap } = project;
    return { wav, seconds: (durationTicks / ppq) * (60 / tempoMap[0].bpm) };
  })();
  rendered.set(sample.file, made);
  return made;
}

async function write(sample: InstrumentSample) {
  const { wav, seconds } = await render(sample);
  const { rate, channels } = decodeWav(readFileSync(wav));
  const { integrated } = measureLoudness(channels, rate);
  const { truePeak } = measurePeaks(channels);
  if (!Number.isFinite(integrated)) throw new Error(`${sample.file} is silent`);
  const gain = Math.min(LOUDNESS - integrated, TRUE_PEAK - truePeak);
  const filters = [
    `atrim=end=${seconds + RING}`,
    `volume=${gain.toFixed(2)}dB`,
    `afade=t=out:st=${seconds}:d=${RING}`,
  ];
  await run('ffmpeg', [
    ...['-y', '-v', 'error', '-i', wav, '-af', filters.join(',')],
    ...['-map_metadata', '-1', '-fflags', '+bitexact', '-codec:a', 'libmp3lame', '-q:a', '5'],
    resolve(target, `${sample.file}.mp3`),
  ]);
  console.log(
    `${sample.file}: ${(seconds + RING).toFixed(1)} s, ${integrated.toFixed(1)} LUFS, ` +
      `peak ${truePeak.toFixed(1)} dBTP, gain ${gain.toFixed(1)} dB`,
  );
}

mkdirSync(target, { recursive: true });
try {
  const queue = [...chosen];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await write(next);
    }),
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
