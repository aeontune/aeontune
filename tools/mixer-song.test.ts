import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { projectJson } from '../shared/project-file.js';
import { mixerSong } from './mixer-song.js';

it('is the song that the Rust version of the player is tested with', () => {
  const file = new URL('../native/crates/aeon-play/tests/mixer-song.json', import.meta.url);
  expect(readFileSync(file, 'utf8'), 'run npm run cases:mixer').toBe(
    projectJson(mixerSong()) + '\n',
  );
});
