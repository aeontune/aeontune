import { describe, expect, it } from 'vitest';
import type { ProjectNote } from '../shared/project.js';
import { readLine } from './acid-steps.js';
import { td3File } from './td3-file.js';

const STEP = 120;

function note(step: number, pitch: number, more: Partial<ProjectNote> = {}): ProjectNote {
  return {
    id: `${step}-${pitch}`,
    pitch,
    velocity: 96,
    startTick: step * STEP,
    durationTicks: 66,
    origin: 'user',
    locked: false,
    ...more,
  };
}
const save = (notes: ProjectNote[], first = 0, steps = 16) =>
  td3File(readLine({ notes, lengthTicks: steps * STEP }, STEP), first, STEP);
const part = (bytes: Uint8Array, start: number, length: number) => [
  ...bytes.slice(start, start + length),
];

describe('TD-3 file', () => {
  it('has the header and the size of a SynthTribe pattern', () => {
    const { bytes, changes } = save([note(0, 36)]);
    expect(bytes).toHaveLength(146);
    const header =
      '23985476 00000008 0054 0044 002d 0033 ' + '0000000a 0031 002e 0033 002e 0037 00000070 0000';
    expect(part(bytes, 0, 36).map((byte) => byte.toString(16).padStart(2, '0'))).toEqual(
      header.replaceAll(' ', '').match(/../g),
    );
    expect(changes).toEqual([]);
  });

  it('says that the repeats of a step are lost', () => {
    const { changes } = save([
      note(0, 36, { durationTicks: 33 }),
      note(0, 36, { id: 'again', startTick: STEP / 2, durationTicks: 33 }),
    ]);
    expect(changes).toEqual(['1 repeated note plays once']);
  });

  it('lists the notes in order, without places for rests and ties', () => {
    const { bytes } = save([
      note(0, 36, { durationTicks: STEP + 66 }),
      note(3, 38, { accent: true }),
      note(4, 52, { slide: true, durationTicks: STEP }),
      note(5, 60),
    ]);
    expect(part(bytes, 36, 10)).toEqual([1, 8, 1, 10, 2, 8, 11, 0, 1, 8]);
    expect(part(bytes, 68, 8)).toEqual([0, 0, 0, 1, 0, 0, 0, 0]);
    expect(part(bytes, 100, 8)).toEqual([0, 0, 0, 0, 0, 1, 0, 0]);
    expect(part(bytes, 132, 6)).toEqual([0, 0, 1, 0, 0, 0]);
    // Step 2 is a tie, so it has neither bit. Steps 3 and 7 to 16 are rests, with both.
    expect(part(bytes, 138, 4)).toEqual([15, 13, 15, 15]);
    expect(part(bytes, 142, 4)).toEqual([12, 4, 15, 15]);
  });

  it('keeps a slide only where a note follows, also around the end', () => {
    const slide = { slide: true, durationTicks: STEP };
    const slides = (notes: ProjectNote[]) => part(save(notes).bytes, 100, 4);
    expect(slides([note(0, 36, slide), note(2, 38)])).toEqual([0, 0, 0, 0]);
    expect(slides([note(0, 36), note(15, 38, slide)])).toEqual([0, 0, 0, 1]);
  });

  it('writes one page of a longer line, and the length of a shorter one', () => {
    const { bytes } = save([note(0, 36), note(17, 40)], 16, 24);
    expect(part(bytes, 36, 4)).toEqual([1, 12, 1, 8]);
    expect(part(bytes, 134, 2)).toEqual([0, 8]);
    // The steps after the end are rests.
    expect(part(bytes, 142, 4)).toEqual([15, 13, 15, 15]);
  });

  it('moves the whole line by octaves when that makes it fit', () => {
    const { bytes, changes } = save([note(0, 54), note(1, 71)]);
    expect(part(bytes, 36, 4)).toEqual([1, 14, 2, 15]);
    expect(changes).toEqual(['the line plays an octave lower']);
    expect(save([note(0, 4)]).changes).toEqual(['the line plays 2 octaves higher']);
  });

  it('tells what the TD-3 plays differently', () => {
    const { bytes, changes } = save([
      note(0, 23),
      note(1, 61),
      note(2, 36),
      note(2, 40),
      note(4, 36, { startTick: 4 * STEP + 20 }),
    ]);
    expect(part(bytes, 36, 4)).toEqual([1, 7, 2, 5]);
    expect(changes).toEqual([
      '2 notes move to another octave',
      '1 note moves onto its step',
      '1 extra note is left out',
    ]);
    const held = save([note(15, 36, { durationTicks: 2 * STEP })], 16, 32);
    expect(held.changes).toEqual(['the note held from the bar before is left out']);
    expect(part(held.bytes, 142, 4)).toEqual([15, 15, 15, 15]);
  });
});
