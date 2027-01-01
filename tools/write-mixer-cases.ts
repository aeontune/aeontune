import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packProject, projectJson } from '../shared/project-file.js';
import { decodeWav } from './audio-file.js';
import { mixerSong } from './mixer-song.js';
import { renderFiles } from './render-files.js';

/*
 * Render the song of `mixer-song.ts` in the web version and keep a part of its frames, for the
 * tests of the player in Rust: `npm run cases:mixer`
 */

const folder = new URL('../native/crates/aeon-play/tests/', import.meta.url);
/** One frame in so many is kept. It is a prime, so that the kept ones fall on every beat. */
const EVERY = 1999;

const project = mixerSong();
const song = join(tmpdir(), `aeontune-mixer-${process.pid}.aeon`);
const { file } = await packProject(project, () => Promise.resolve(undefined));
writeFileSync(song, new Uint8Array(await file.arrayBuffer()));

const files: Record<string, { frames: number; kept: number[][] }> = {};
const job = { mix: true, float: true, stems: 'mixed', jobs: 4 } as const;
await renderFiles(song, job, (name, path) => {
  const { channels } = decodeWav(readFileSync(path));
  const kept = channels.map((channel) =>
    Array.from(channel).filter((_, frame) => frame % EVERY === 0),
  );
  files[name] = { frames: channels[0].length, kept };
});
rmSync(song);
const lines = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, value]) => `${JSON.stringify(name)}:${JSON.stringify(value)}`);
writeFileSync(new URL('mixer-song.json', folder), projectJson(project) + '\n');
writeFileSync(
  new URL('mixer-web.json', folder),
  `{"every":${EVERY},"files":{\n${lines.join(',\n')}}}\n`,
);
