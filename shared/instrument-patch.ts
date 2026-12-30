/**
 * The sound of a synth engine on a track: the program it started from and the controls that were
 * turned away from that program. The engine is the sound of the track, so a patch belongs to it
 * and is dropped when the track changes its sound.
 */
export interface InstrumentPatch {
  readonly program: string;
  /** Control values by control ID. A control without one keeps the value of the program. */
  readonly values: Readonly<Record<string, number>>;
}

export const MAX_PATCH_VALUES = 128;
