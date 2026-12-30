import { describe, expect, it } from 'vitest';
import { dropPlace } from './reorder.js';

const row = [0, 210, 420, 630].map((left) => ({ left, top: 0, width: 200, height: 300 }));
const column = [0, 110, 220].map((top) => ({ left: 0, top, width: 400, height: 100 }));

describe('reordering modules of the rack by dragging', () => {
  it('finds the place in a row from the middles of the other modules', () => {
    // The first module is dragged to the right.
    expect(dropPlace(row, 0, { x: 50, y: 10 })).toBe(0);
    expect(dropPlace(row, 0, { x: 309, y: 10 })).toBe(0);
    expect(dropPlace(row, 0, { x: 311, y: 10 })).toBe(1);
    expect(dropPlace(row, 0, { x: 600, y: 10 })).toBe(2);
    expect(dropPlace(row, 0, { x: 5000, y: 10 })).toBe(3);
    // The last module is dragged to the left.
    expect(dropPlace(row, 3, { x: 700, y: 10 })).toBe(3);
    expect(dropPlace(row, 3, { x: 400, y: 10 })).toBe(2);
    expect(dropPlace(row, 3, { x: -50, y: 10 })).toBe(0);
  });

  it('finds the place in a column from the height of the pointer', () => {
    expect(dropPlace(column, 2, { x: 9999, y: 20 })).toBe(0);
    expect(dropPlace(column, 2, { x: 0, y: 100 })).toBe(1);
    expect(dropPlace(column, 0, { x: 0, y: 400 })).toBe(2);
  });

  it('finds the row first where the modules wrap', () => {
    // Two rows of two, then a wide module alone in its row
    const wrapped = [
      { left: 0, top: 0, width: 200, height: 300 },
      { left: 210, top: 0, width: 600, height: 300 },
      // A folded module is shorter than its row.
      { left: 0, top: 310, width: 200, height: 40 },
      { left: 210, top: 310, width: 600, height: 300 },
      { left: 0, top: 620, width: 810, height: 200 },
    ];
    // Within the first row, and from the first row to the second
    expect(dropPlace(wrapped, 0, { x: 700, y: 100 })).toBe(1);
    expect(dropPlace(wrapped, 0, { x: 50, y: 400 })).toBe(1);
    expect(dropPlace(wrapped, 0, { x: 150, y: 400 })).toBe(2);
    expect(dropPlace(wrapped, 0, { x: 700, y: 400 })).toBe(3);
    // Beside a folded module the pointer is still in its row.
    expect(dropPlace(wrapped, 4, { x: 50, y: 500 })).toBe(2);
    // The gap below a row belongs to the next one.
    expect(dropPlace(wrapped, 3, { x: 50, y: 305 })).toBe(2);
    // The upper half of a module that fills its row is before it, the lower half after it.
    expect(dropPlace(wrapped, 0, { x: 400, y: 650 })).toBe(3);
    expect(dropPlace(wrapped, 0, { x: 400, y: 800 })).toBe(4);
    expect(dropPlace(wrapped, 0, { x: 400, y: 5000 })).toBe(4);
    // Back up to the first row, at its end and at its start
    expect(dropPlace(wrapped, 4, { x: 700, y: 100 })).toBe(2);
    expect(dropPlace(wrapped, 4, { x: 10, y: -50 })).toBe(0);
  });

  it('keeps a single module in its place', () => {
    expect(dropPlace(row.slice(0, 1), 0, { x: 900, y: 0 })).toBe(0);
  });
});
