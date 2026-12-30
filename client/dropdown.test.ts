import { describe, expect, it } from 'vitest';
import { placeList, typedChoice } from './dropdown.js';

const view = { width: 1000, height: 600 };

describe('place of the list of a dropdown', () => {
  it('opens below its button, at least as wide as the button', () => {
    const button = { left: 100, top: 50, width: 180, height: 32 };
    expect(placeList(button, { width: 120, height: 200 }, view)).toEqual({
      left: 100,
      top: 84,
      minWidth: 180,
      maxHeight: 512,
    });
  });

  it('opens above its button where there is more room, and scrolls where neither side fits', () => {
    const low = { left: 100, top: 500, width: 180, height: 32 };
    expect(placeList(low, { width: 180, height: 200 }, view)).toMatchObject({
      top: 298,
      maxHeight: 494,
    });
    // A long list near the bottom takes the room above and scrolls.
    expect(placeList(low, { width: 180, height: 900 }, view)).toMatchObject({
      top: 4,
      maxHeight: 494,
    });
    // In the middle a list that fits on neither side opens to the larger one.
    const middle = { left: 100, top: 250, width: 180, height: 32 };
    expect(placeList(middle, { width: 180, height: 900 }, view)).toMatchObject({
      top: 284,
      maxHeight: 312,
    });
  });

  it('stays inside the window at the right and the left edge', () => {
    const right = { left: 900, top: 50, width: 90, height: 32 };
    expect(placeList(right, { width: 240, height: 100 }, view).left).toBe(756);
    const wide = { left: -20, top: 50, width: 90, height: 32 };
    expect(placeList(wide, { width: 2000, height: 100 }, view).left).toBe(4);
  });
});

describe('typing in a dropdown', () => {
  const options = [
    'Otava',
    'Ukko',
    'Kullervo',
    'General MIDI',
    'MIDI',
    'TB-303',
    'Glass pluck',
  ].map((label) => ({ label }));

  it('goes to the next choice that starts with the letter, and around', () => {
    expect(typedChoice(options, 0, 'g')).toBe(3);
    expect(typedChoice(options, 3, 'g')).toBe(6);
    expect(typedChoice(options, 6, 'G')).toBe(3);
    expect(typedChoice(options, -1, 'o')).toBe(0);
    expect(typedChoice(options, 0, 'x')).toBe(-1);
  });

  it('steps through the choices with a repeated letter and matches a word', () => {
    expect(typedChoice(options, 3, 'gg')).toBe(6);
    expect(typedChoice(options, 0, 'gl')).toBe(6);
    // The current choice stays while the word still matches it.
    expect(typedChoice(options, 6, 'gla')).toBe(6);
    expect(typedChoice(options, 1, 'tb')).toBe(5);
  });

  it('skips choices that are off', () => {
    const some = [{ label: 'One' }, { label: 'Off', disabled: true }, { label: 'Other' }];
    expect(typedChoice(some, 0, 'o')).toBe(2);
    expect(typedChoice(some, 2, 'o')).toBe(0);
  });
});
