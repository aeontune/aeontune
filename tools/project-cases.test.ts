import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CASES_FILE, projectCases } from './project-cases.js';

/** Fails after a change of the project model. The same change belongs in `aeon-project`. */
it('has written what the Rust version of the project model is tested with', async () => {
  const written = readFileSync(CASES_FILE, 'utf8') === (await projectCases());
  expect(written, 'run npm run cases:project and port the change to aeon-project').toBe(true);
});
