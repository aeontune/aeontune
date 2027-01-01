import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ProjectChange } from '../shared/project-edits.js';
import { EDIT_CASES_FILE, editCases, editChains } from './edit-cases.js';

describe('the edits that the Rust version of the project model is tested with', () => {
  /** Fails after a change of the edits. The same change belongs in `aeon-project`. */
  it('are written as the TypeScript answers them', () => {
    const written = readFileSync(EDIT_CASES_FILE, 'utf8') === editCases();
    expect(written, 'run npm run cases:project and port the change to aeon-project').toBe(true);
  });

  it('have every kind of edit, accepted and refused', () => {
    const accepted = new Map<string, number>();
    const refusals = new Set<string>();
    for (const step of editChains().flatMap(({ steps }) => steps)) {
      const type: ProjectChange['type'] | 'undo' | 'redo' =
        typeof step.edit === 'string' ? step.edit : step.edit.type;
      accepted.set(type, (accepted.get(type) ?? 0) + ('parts' in step ? 1 : 0));
      if ('refused' in step) refusals.add(step.refused);
    }
    expect([...accepted].filter(([, count]) => count < 2)).toEqual([]);
    for (const refusal of [
      'Edit would affect a locked track',
      'Edit would affect a protected note',
      'The track contains locked notes',
      'The clip contains locked notes',
      'The pattern contains locked notes',
      'Resizing would cut a locked note.',
      'A shorter pattern would cut a locked note.',
      'Only users can change a note lock',
      'A compressor of this track would listen to its own group',
      'A chord crosses the edge of these bars. Choose more bars.',
      'The new chords do not fit the chosen bars',
      'A new note is outside the chosen bars',
    ])
      expect(refusals).toContain(refusal);
  });
});
