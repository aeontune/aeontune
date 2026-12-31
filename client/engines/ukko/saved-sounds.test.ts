import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import ukko from './engine.js';
import { UKKO_PROGRAMS } from './programs.js';
import { SAVED_SOUNDS } from './saved-sounds.fixture.js';
import { fingerprint, render } from './test-helpers.js';

/** A phrase with a glide, a rest and three velocities, as the fixture was made */
const phrase = (pitch: number) => [
  { start: 0, end: 0.55, pitch, velocity: 0.8 },
  { start: 0.5, end: 1, pitch: pitch + 3, velocity: 0.5, slideFrom: pitch },
  { start: 1.1, end: 1.7, pitch: pitch - 2, velocity: 1 },
];

describe('Ukko in saved songs', () => {
  // The numbers come from the engine of version 0.1.102, before the steady filter, the patterns
  // and the arpeggiator. A song that was saved then has to sound the same.
  it('has every program that the songs can name', () => {
    const ids = UKKO_PROGRAMS.map(({ id }) => id);
    expect(Object.keys(SAVED_SOUNDS)).toHaveLength(47);
    expect(ids).toEqual(expect.arrayContaining(Object.keys(SAVED_SOUNDS)));
  });

  it.each(Object.entries(SAVED_SOUNDS))('plays %s as before', (program, saved) => {
    const { note } = UKKO_PROGRAMS.find(({ id }) => id === program)!;
    const values = engineValues(ukko, { program, values: {} });
    // The studio now says where in the song a note starts, which must not matter here.
    const notes = phrase(note).map((entry) => ({ ...entry, beat: 5.3 + 2 * entry.start }));
    const { left, right } = render(values, notes, 2);
    fingerprint(left, right).forEach((value, i) => expect(value).toBeCloseTo(saved[i], 3));
  });
});
