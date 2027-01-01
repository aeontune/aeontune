import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FILE_CASES, fileCases } from './file-cases.js';

/** Fails after a change of the file format. The same change belongs in `desktop/files`. */
it('has written what the native app is tested to open', async () => {
  const written = readFileSync(FILE_CASES, 'utf8') === (await fileCases());
  expect(written, 'run npm run cases:files and port the change to desktop/files').toBe(true);
});
