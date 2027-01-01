import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { packProject } from '../shared/project-file.js';
import { describeProject } from './aeon-file.js';
import { EXAMPLE_SONGS } from './example-songs.js';
import { studioSounds } from './studio-sounds.js';

/*
 * Write the example songs as .aeon files, as the studio exports a project. Run it again after a
 * change of a song or of the project schema: `npm run examples:songs`. With `--table` it also
 * prints what each track plays, for reading a song without hearing it.
 */

const table = process.argv.includes('--table');
const directory = resolve(
  process.argv.find((argument, index) => index > 1 && !argument.startsWith('--')) ??
    'examples/songs',
);
const sounds = table ? await studioSounds() : undefined;
mkdirSync(directory, { recursive: true });
for (const { file, build } of EXAMPLE_SONGS) {
  const project = build();
  // The same date every time, so that a file changes only with its song.
  const packed = await packProject(project, async () => undefined, new Date(2026, 0, 1));
  writeFileSync(join(directory, file), new Uint8Array(await packed.file.arrayBuffer()));
  console.log(`${join(directory, file)}, ${packed.file.size} bytes`);
  for (const row of describeProject(project, table, sounds)) console.log(row);
}
