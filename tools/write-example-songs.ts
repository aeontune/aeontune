import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileProject } from '../shared/project.js';
import { packProject } from '../shared/project-file.js';
import { EXAMPLE_SONGS } from './example-songs.js';

/*
 * Write the example songs as .aeon files, as the studio exports a project. Run it again after a
 * change of a song or of the project schema: `npm run examples:songs`. With `--table` it also
 * prints what each track plays, for reading a song without hearing it.
 */

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const name = (pitch: number) => NAMES[pitch % 12] + (Math.floor(pitch / 12) - 1);

const table = process.argv.includes('--table');
const directory = resolve(
  process.argv.find((argument, index) => index > 1 && !argument.startsWith('--')) ??
    'examples/songs',
);
mkdirSync(directory, { recursive: true });
for (const { file, build } of EXAMPLE_SONGS) {
  const project = build();
  // The same date every time, so that a file changes only with its song.
  const packed = await packProject(project, async () => undefined, new Date(2026, 0, 1));
  writeFileSync(join(directory, file), new Uint8Array(await packed.file.arrayBuffer()));
  const song = compileProject(project);
  const bar = song.ppq * 4;
  const seconds = (song.duration / song.ppq) * (60 / song.bpm);
  console.log(
    `${join(directory, file)}: ${song.duration / bar} bars at ${song.bpm} BPM, ` +
      `${Math.round(seconds)} s, ${project.tracks.length} tracks, ${packed.file.size} bytes`,
  );
  if (!table) continue;
  for (const track of song.tracks) {
    const source = project.tracks.find(({ id }) => id === track.id)!;
    const pitches = track.notes.map(({ pitch }) => pitch);
    const bars = [...new Set(track.notes.map(({ tick }) => Math.floor(tick / bar) + 1))];
    const sound = source.patch ? `${source.presetId} ${source.patch.program}` : source.presetId;
    console.log(
      [
        '  ' + track.name.padEnd(22),
        String(sound).padEnd(26),
        `${String(track.notes.length).padStart(5)} notes`,
        pitches.length
          ? `${name(Math.min(...pitches))} to ${name(Math.max(...pitches))}`.padEnd(12)
          : ''.padEnd(12),
        `bars ${spans(bars)}`,
      ].join('  '),
    );
  }
}

/** Bars as ranges, such as 1-4, 9-16 */
function spans(bars: readonly number[]) {
  const ranges: [number, number][] = [];
  for (const bar of [...bars].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && bar === last[1] + 1) last[1] = bar;
    else ranges.push([bar, bar]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(', ');
}
