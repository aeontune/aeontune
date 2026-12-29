import { describe, expect, it } from 'vitest';
import { dropPlace, rackAxis } from './reorder.js';

const row = [0, 210, 420, 630].map((left) => ({ left, top: 0, width: 200, height: 300 }));
const column = [0, 110, 220].map((top) => ({ left: 0, top, width: 400, height: 100 }));

describe('reordering modules of the rack by dragging', () => {
  it('tells a row of modules from a column', () => {
    expect(rackAxis(row)).toBe('x');
    expect(rackAxis(column)).toBe('y');
    expect(rackAxis([])).toBe('x');
    expect(rackAxis(row.slice(0, 1))).toBe('x');
  });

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

  it('keeps a single module in its place', () => {
    expect(dropPlace(row.slice(0, 1), 0, { x: 900, y: 0 })).toBe(0);
  });
});
