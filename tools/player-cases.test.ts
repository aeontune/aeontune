import { expect, it } from 'vitest';
import { playerCases } from './player-cases.js';

/** Fails after a change of an effect or an instrument. The same change belongs in `native/`. */
it('has written what the Rust version of the player is tested with', async () => {
  const lines = Object.entries(playerCases()).map(
    ([name, value]) => `${JSON.stringify(name)}:${JSON.stringify(value)}`,
  );
  // `npm run cases:player` writes the file.
  await expect(`{${lines.join(',\n')}}\n`).toMatchFileSnapshot(
    '../native/crates/aeon-play/tests/cases.json',
  );
});
