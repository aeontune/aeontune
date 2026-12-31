import { runnerImport } from 'vite';
import { KITS, voices } from '../client/drum-sounds.js';
import type { StudioSounds } from './aeon-file.js';

/** The sounds of the studio for a tool. The instruments use features of Vite, so Vite loads them. */
export async function studioSounds(): Promise<StudioSounds> {
  const { module } = await runnerImport<typeof import('../client/engines/registry.js')>(
    new URL('../client/engines/registry.ts', import.meta.url).pathname,
    { configFile: false, logLevel: 'error' },
  );
  return { engines: module.engines, kits: KITS, voices };
}
