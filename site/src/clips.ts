/*
 * The clips that the site draws as decoration, in the look of the tracks in the studio. A clip is a
 * list of notes in steps of a sixteenth, on rows from 0 at the top to 11.
 */
export interface Note {
  step: number;
  row: number;
  length: number;
}
export type Part = 'drums' | 'bass' | 'chords' | 'lead';

export const STEPS = 16;

const chordRows = [
  [2, 5, 9],
  [1, 5, 8],
  [3, 6, 10],
  [1, 4, 8],
];
const bassRows = [6, 9, 4, 8];
const leadRows = [9, 6, 4, 1, 4, 6];

export function notes(part: Part, bars: number): Note[] {
  const found: Note[] = [];
  for (let step = 0; step < bars * STEPS; step++) {
    const bar = Math.floor(step / STEPS);
    const beat = step % 4;
    if (part === 'drums') {
      if (beat === 0) found.push({ step, row: 10, length: 1 });
      if (beat === 2) found.push({ step, row: 2, length: 1 });
      if (step % 8 === 4) found.push({ step, row: 6, length: 1 });
    } else if (part === 'bass') {
      if (beat !== 0) found.push({ step, row: bassRows[bar % 4]!, length: 0.7 });
    } else if (part === 'chords') {
      if (step % STEPS === 0)
        for (const row of chordRows[bar % 4]!) found.push({ step, row, length: STEPS - 0.5 });
    } else if (step % 16 !== 15) {
      found.push({ step, row: leadRows[step % 6]! + (bar % 2), length: 0.8 });
    }
  }
  return found;
}

/** One path for all the notes, a unit wide for a step and high for a row. */
export function notesPath(part: Part, bars: number, from = 0) {
  return notes(part, bars)
    .map(({ step, row, length }) => `M${from * STEPS + step} ${row}h${length}v1h-${length}z`)
    .join('');
}
