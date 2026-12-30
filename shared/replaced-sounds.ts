import type { InstrumentPatch } from './instrument-patch.js';

/** An instrument and its program */
export interface TrackSound {
  readonly presetId: string;
  readonly patch: InstrumentPatch;
}

const program = (presetId: string, id: string): TrackSound => ({
  presetId,
  patch: { program: id, values: {} },
});

/**
 * The oscillator presets of the first sound set, and the engine programs that took their place:
 * Sub bass, Deep sub, Bright arp and Warm pad.
 */
export const REPLACED_SOUNDS: Readonly<Record<string, TrackSound>> = {
  sub: program('ukko', 'sub-bass'),
  deep: program('ukko', 'sub-sine'),
  arp: program('otava', 'bright-arp'),
  pad: program('otava', 'warm-pad'),
};

/**
 * The program that a melodic track opens with when its project names a replaced sound, or names
 * none and used to get one by its role: a bass played Sub bass and chords played Warm pad.
 */
export function replacedSound(presetId: string | null, role: unknown): TrackSound | undefined {
  if (presetId === null) {
    return role === 'bass'
      ? REPLACED_SOUNDS.sub
      : role === 'chords'
        ? REPLACED_SOUNDS.pad
        : undefined;
  }
  return Object.hasOwn(REPLACED_SOUNDS, presetId) ? REPLACED_SOUNDS[presetId] : undefined;
}
