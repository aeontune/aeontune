import { GM_PROGRAMS } from '../../../shared/general-midi.js';
import type { EngineProgram } from '../engine.js';

/**
 * The 128 programs of General MIDI in their order, with the family as the category. A program
 * sets nothing but its own number, so choosing one returns the knobs of the panel to rest.
 */
export const GM_ENGINE_PROGRAMS: readonly EngineProgram[] = GM_PROGRAMS.map(
  ({ id, name, family, number }) => ({ id, name, category: family, values: { program: number } }),
);
