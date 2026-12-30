import type { EngineProgram } from '../engine.js';

const program = (
  id: string,
  name: string,
  category: string,
  values: Record<string, number> = {},
): EngineProgram => ({ id, name, category, values });

/** Ways to play any loop. The loop itself is not part of a program. */
export const SAMPO_PROGRAMS: readonly EngineProgram[] = [
  program('loop', 'Loop', 'Loop'),
  program('loop-dry', 'Dry Cut', 'Loop', { tail: 0 }),
  program('loop-long', 'Long Tails', 'Loop', { tail: 0.75, release: 0.35 }),
  program('tight', 'Tight', 'Shaped', { tail: 0, decay: 0.42, sustain: 0 }),
  program('ticks', 'Ticks', 'Shaped', { tail: 0, decay: 0.22, sustain: 0, level: 3 }),
  program('soft', 'Soft Attack', 'Shaped', { attack: 0.42, tail: 0.5 }),
  program('muffled', 'Muffled', 'Filtered', { filterType: 1, cutoff: 0.5, resonance: 0.2 }),
  program('plucked', 'Plucked', 'Filtered', {
    filterType: 1,
    cutoff: 0.4,
    resonance: 0.35,
    envDepth: 0.65,
    fDecay: 0.45,
  }),
  program('radio', 'Radio', 'Filtered', { filterType: 2, cutoff: 0.62, resonance: 0.35, level: 4 }),
  program('thin', 'Thin', 'Filtered', { filterType: 3, cutoff: 0.52, resonance: 0.15 }),
  program('reversed', 'Reversed', 'Effect', { direction: 1, tail: 0 }),
  program('octave-down', 'Octave Down', 'Effect', { transpose: -12, tail: 0 }),
  program('octave-up', 'Octave Up', 'Effect', { transpose: 12, tail: 0.5 }),
];
