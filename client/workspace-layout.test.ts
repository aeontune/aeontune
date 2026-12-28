import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, layoutRows, movePanel, parseLayout } from './workspace-layout.js';

describe('studio workspace layout', () => {
  it('moves panels between docks and reorders them without losing any', () => {
    const side = movePanel(DEFAULT_LAYOUT, 'mixer', 'side');
    expect(side.map(({ id, dock }) => [id, dock])).toEqual([
      ['editor', 'bottom'],
      ['mixer', 'side'],
    ]);
    const swapped = movePanel(DEFAULT_LAYOUT, 'editor', 'bottom', 'mixer');
    expect(swapped.map(({ id }) => id)).toEqual(['editor', 'mixer']);
    expect(movePanel(swapped, 'editor', 'bottom', 'editor')).toHaveLength(2);
  });

  it('keeps the bottom dock below the timeline and every side panel', () => {
    const both = movePanel(movePanel(DEFAULT_LAYOUT, 'mixer', 'side'), 'editor', 'side');
    expect(layoutRows(both, ['mixer', 'editor'])).toMatchObject({ hasSide: true, timelineRows: 2 });
    const mixed = layoutRows(movePanel(DEFAULT_LAYOUT, 'mixer', 'side'), ['mixer', 'editor']);
    expect([...mixed.rows]).toEqual([
      ['mixer', 1],
      ['editor', 2],
    ]);
    expect(layoutRows(both, ['mixer']).timelineRows).toBe(1);
  });

  it('restores a saved layout and ignores damaged or incomplete data', () => {
    const saved = movePanel(DEFAULT_LAYOUT, 'mixer', 'side');
    expect(parseLayout(JSON.stringify(saved))).toEqual(saved);
    for (const json of [
      null,
      '{',
      '[]',
      '[null,null]',
      JSON.stringify([saved[0], saved[0]]),
      JSON.stringify([saved[0], { id: 'mixer', dock: 'top' }]),
    ])
      expect(parseLayout(json)).toBe(DEFAULT_LAYOUT);
  });
});
