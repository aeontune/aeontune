/** Intervals of the chord qualities that AeonTune can write as notes, from the root */
export const TRIADS: ReadonlyMap<string, readonly [number, number, number]> = new Map([
  ['major', [0, 4, 7]],
  ['minor', [0, 3, 7]],
  ['diminished', [0, 3, 6]],
  ['augmented', [0, 4, 8]],
  ['sus2', [0, 2, 7]],
  ['sus4', [0, 5, 7]],
]);
