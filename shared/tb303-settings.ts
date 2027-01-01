/**
 * The front panel of Hiisi, which a track saves as `tb303`. The code of these settings keeps the
 * name of the field (docs/adr/0034-names-apart-from-ids.md). Every knob runs from 0 to 1, tuning from -1 to 1. */
export interface Tb303Settings {
  readonly wave: 'saw' | 'square';
  readonly tuning: number;
  readonly cutoff: number;
  readonly resonance: number;
  readonly envMod: number;
  readonly decay: number;
  readonly accent: number;
}

export const TB303_WAVES = ['saw', 'square'] as const;
export const TB303_KNOBS = ['cutoff', 'resonance', 'envMod', 'decay', 'accent'] as const;

export const DEFAULT_TB303: Tb303Settings = {
  wave: 'saw',
  tuning: 0,
  cutoff: 0.35,
  resonance: 0.75,
  envMod: 0.5,
  decay: 0.35,
  accent: 0.6,
};

export const TB303_MIN_CUTOFF = 313.8;
export const TB303_MAX_CUTOFF = 2394.4;

/** Position of the cutoff knob for a frequency, limited to the range of the knob */
export function tb303CutoffPosition(hz: number) {
  const position = Math.log(hz / TB303_MIN_CUTOFF) / Math.log(TB303_MAX_CUTOFF / TB303_MIN_CUTOFF);
  return Math.min(1, Math.max(0, position));
}
