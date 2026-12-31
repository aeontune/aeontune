/**
 * The settings of the vocal processor of a channel: pitch correction, a de-esser, a compressor
 * and a doubler. See ADR 0028.
 */

/** Semitones of each note of a scale from its root */
export const VOCAL_SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
} as const satisfies Readonly<Record<string, readonly number[]>>;
export type VocalScale = keyof typeof VOCAL_SCALES;
export const VOCAL_SCALE_IDS = Object.keys(VOCAL_SCALES) as VocalScale[];

export interface VocalSettings {
  /** The root of the scale, from 0 for C to 11 for B */
  readonly root: number;
  readonly scale: VocalScale;
  /** Percent of the way to the note that the pitch is moved. 0 turns the correction off. */
  readonly tune: number;
  /** Milliseconds in which the pitch moves to the note. 0 holds it there at once. */
  readonly speedMs: number;
  /** Percent. 0 turns the stage off, as for the two below. */
  readonly deEss: number;
  readonly compress: number;
  readonly double: number;
}

/** Every setting is a whole number in its unit. */
export const VOCAL_LIMITS = {
  tune: { label: 'Tune', unit: '%', min: 0, max: 100, step: 1 },
  speedMs: { label: 'Speed', unit: ' ms', min: 0, max: 400, step: 5 },
  deEss: { label: 'De-ess', unit: '%', min: 0, max: 100, step: 1 },
  compress: { label: 'Compress', unit: '%', min: 0, max: 100, step: 1 },
  double: { label: 'Double', unit: '%', min: 0, max: 100, step: 1 },
} as const;

/** A preset leaves the key alone, which belongs to the song. */
export type VocalPresetValues = Omit<VocalSettings, 'root' | 'scale'>;
export interface VocalPreset {
  readonly id: string;
  readonly name: string;
  readonly values: VocalPresetValues;
}

export const VOCAL_PRESETS: readonly VocalPreset[] = [
  {
    id: 'natural-lead',
    name: 'Natural lead',
    values: { tune: 60, speedMs: 120, deEss: 50, compress: 45, double: 0 },
  },
  {
    id: 'hard-tuned',
    name: 'Hard tuned',
    values: { tune: 100, speedMs: 0, deEss: 50, compress: 60, double: 15 },
  },
  {
    id: 'backing-vocal',
    name: 'Backing vocal',
    values: { tune: 85, speedMs: 40, deEss: 70, compress: 65, double: 70 },
  },
];

/** The nearest note of a scale, for a pitch in semitones that may lie between two notes */
export function nearestScaleNote(pitch: number, root: number, scale: VocalScale) {
  const degrees: readonly number[] = VOCAL_SCALES[scale];
  let best = NaN;
  for (let note = Math.floor(pitch) - 2; note <= pitch + 3; note++) {
    if (!degrees.includes((((note - root) % 12) + 12) % 12)) continue;
    if (Number.isNaN(best) || Math.abs(note - pitch) < Math.abs(best - pitch)) best = note;
  }
  return best;
}
