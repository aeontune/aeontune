import { expect, it } from 'vitest';
import { rackLook } from './rack-look.js';

/** Fails after a change of a name, a badge or a skin. `npm run build:rack` writes the file. */
it('has given the native app the looks of the instruments', async () => {
  await expect(rackLook()).toMatchFileSnapshot('../desktop/studio/src/rack/look.rs');
});
