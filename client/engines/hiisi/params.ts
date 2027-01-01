/**
 * The controls of Hiisi as a list, for its version in Rust. The studio saves them as the field
 * `tb303` of a track and draws them in `rack/sound-panels.tsx`.
 */
import { DEFAULT_TB303, TB303_KNOBS, TB303_WAVES } from '../../../shared/tb303-settings.js';
import type { Tb303Settings } from '../../../shared/tb303-settings.js';
import type { EngineParam, EngineProgram } from '../engine.js';

const knob = (id: (typeof TB303_KNOBS)[number], label: string, group: string): EngineParam => ({
  id,
  label,
  group,
  min: 0,
  max: 1,
  initial: DEFAULT_TB303[id],
});

/** The knobs that glide to where they are turned come first, which the version in Rust expects. */
export const HIISI_PARAMS: readonly EngineParam[] = [
  knob('cutoff', 'Cutoff', 'Filter'),
  knob('resonance', 'Resonance', 'Filter'),
  knob('envMod', 'Env mod', 'Filter'),
  knob('decay', 'Decay', 'Filter'),
  knob('accent', 'Accent', 'Accent'),
  {
    id: 'tuning',
    label: 'Tuning',
    group: 'Oscillator',
    min: -1,
    max: 1,
    initial: DEFAULT_TB303.tuning,
  },
  {
    id: 'wave',
    label: 'Waveform',
    group: 'Oscillator',
    min: 0,
    max: 1,
    initial: TB303_WAVES.indexOf(DEFAULT_TB303.wave),
    options: ['Saw', 'Square'],
  },
];

/** The studio has no programs for Hiisi. Plugins and the tests start from its two waveforms. */
export const HIISI_PROGRAMS: readonly EngineProgram[] = [
  { id: 'saw', name: 'Saw', category: 'Bass', values: { wave: 0 } },
  { id: 'square', name: 'Square', category: 'Bass', values: { wave: 1 } },
];

/** A panel as the numbers that both versions take */
export const hiisiValues = (settings: Partial<Tb303Settings>): Record<string, number> => {
  const { wave, ...knobs } = settings;
  return { ...knobs, ...(wave && { wave: TB303_WAVES.indexOf(wave) }) };
};
