import { describe, expect, it } from 'vitest';
import { isGridClick } from './grid-click.js';

describe('click on a grid of notes', () => {
  const cell = { x: 300, y: 400 };

  it('is a press and a release on the same empty place', () => {
    expect(isGridClick(cell, cell, Infinity)).toBe(true);
    expect(isGridClick(cell, { x: 303, y: 402 }, Infinity)).toBe(true);
  });

  it('is not the release of a note that was dragged or stretched', () => {
    // The press began on a note, and the release landed on the grid beside it.
    expect(isGridClick(undefined, { x: 378, y: 398 }, Infinity)).toBe(false);
    // A browser can send the click of a release to the grid right after the drag.
    expect(isGridClick(cell, cell, 20)).toBe(false);
  });

  it('is not a press that moved away over the grid', () => {
    expect(isGridClick(cell, { x: 340, y: 400 }, Infinity)).toBe(false);
    expect(isGridClick(cell, { x: 300, y: 406 }, Infinity)).toBe(false);
  });
});
