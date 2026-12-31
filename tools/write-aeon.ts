import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';
import { openProjectFile, packProject, sha256, soundFiles } from '../shared/project-file.js';
import { validateProject } from '../shared/project.js';
import { checkSounds, describeProject, instrumentCatalogue } from './aeon-file.js';
import type { StudioSounds } from './aeon-file.js';

const USAGE = `Check a song and write it as an .aeon file for AeonTune.

  npm run aeon -- <song> [--out <file.aeon>] [--audio <folder>] [--force]
  npm run aeon -- --instruments

<song> is a TypeScript file whose default export is a project or a function that builds one, a
project as JSON, a folder with project.json and audio/, or an .aeon file. Without --out the song
is only checked. --audio is the folder of the recordings, which are found by their SHA-256.
--force writes over a file. --instruments writes the list of sounds of the skill anew.`;

const CATALOGUE = new URL(
  '../.agents/skills/aeontune-aeon-files/references/instruments.md',
  import.meta.url,
);

/** The instruments use features of Vite, so Vite loads them. */
async function studioSounds(): Promise<StudioSounds> {
  const load = async <T>(file: string) =>
    (
      await runnerImport<T>(new URL(file, import.meta.url).pathname, {
        configFile: false,
        logLevel: 'error',
      })
    ).module;
  const { engines } = await load<typeof import('../client/engines/registry.js')>(
    '../client/engines/registry.ts',
  );
  const { KITS, voices } =
    await load<typeof import('../client/drum-kit.js')>('../client/drum-kit.ts');
  return { engines, kits: KITS, voices };
}

async function readSong(path: string) {
  const sounds = new Map<string, Uint8Array>();
  if (statSync(path).isDirectory()) {
    const json: unknown = JSON.parse(readFileSync(join(path, 'project.json'), 'utf8'));
    return { project: validateProject(json), sounds, audio: join(path, 'audio') };
  }
  switch (extname(path)) {
    case '.aeon': {
      const opened = await openProjectFile(new Blob([readFileSync(path)]));
      const wanted = new Set(soundFiles(opened.project).map((file) => file.sha256));
      for await (const sound of opened.sounds(wanted))
        sounds.set(sound.sha256, new Uint8Array(sound.bytes));
      return { project: opened.project, sounds };
    }
    case '.json':
      return { project: validateProject(JSON.parse(readFileSync(path, 'utf8'))), sounds };
    default: {
      const song = ((await import(pathToFileURL(path).href)) as { default?: unknown }).default;
      const built: unknown = typeof song === 'function' ? await song() : song;
      if (!built) throw new Error('The file has no default export with a project');
      return { project: validateProject(built), sounds };
    }
  }
}

async function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      audio: { type: 'string' },
      force: { type: 'boolean' },
      instruments: { type: 'boolean' },
    },
  });
  if (options.instruments) {
    writeFileSync(CATALOGUE, instrumentCatalogue(await studioSounds()));
    return;
  }
  if (positionals.length !== 1) throw new Error(USAGE);
  const out = options.out && resolve(options.out);
  if (out && extname(out) !== '.aeon') throw new Error('--out needs a name that ends in .aeon');
  if (out && existsSync(out) && !options.force)
    throw new Error(`${out} exists. Choose a new name, or write over it with --force.`);

  const { project, sounds, audio } = await readSong(resolve(positionals[0]));
  const folder = options.audio ? resolve(options.audio) : audio;
  if (folder && (options.audio || existsSync(folder))) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const bytes = new Uint8Array(readFileSync(join(folder, entry.name)));
      sounds.set(await sha256(bytes), bytes);
    }
  }
  for (const row of describeProject(project)) console.log(row);

  const { problems, warnings } = checkSounds(project, await studioSounds());
  const packed = await packProject(project, async ({ sha256: hash }) => sounds.get(hash));
  const errors = [
    ...problems,
    ...packed.missing.map(({ name }) => `the file of the recording ${name} is missing`),
  ];
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  if (errors.length) throw new Error(errors.map((error) => `Problem: ${error}`).join('\n'));
  if (!out) return;
  const bytes = new Uint8Array(await packed.file.arrayBuffer());
  // Read it back as the studio does, before it is on the disk.
  await openProjectFile(new Blob([bytes]));
  writeFileSync(out, bytes);
  console.log(`${out}, ${bytes.length} bytes`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
