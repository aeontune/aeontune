import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  DEFAULT_SIZES,
  foldInstrument,
  layoutRows,
  limitSize,
  movePanel,
  parseLayout,
  parseSizes,
  SIZE_LIMITS,
} from './workspace-layout.js';

describe('studio workspace layout', () => {
  it('moves panels between docks and reorders them without losing any', () => {
    const side = movePanel(DEFAULT_LAYOUT, 'mixer', 'side');
    expect(side.map(({ id, dock }) => [id, dock])).toEqual([
      ['editor', 'bottom'],
      ['rack', 'bottom'],
      ['lyrics', 'bottom'],
      ['mixer', 'side'],
    ]);
    const swapped = movePanel(DEFAULT_LAYOUT, 'editor', 'bottom', 'mixer');
    expect(swapped.map(({ id }) => id)).toEqual(['rack', 'editor', 'mixer', 'lyrics']);
    expect(movePanel(swapped, 'editor', 'bottom', 'editor')).toHaveLength(4);
  });

  it('stacks the bottom dock below the timeline and the side dock beside both', () => {
    const one = layoutRows(movePanel(DEFAULT_LAYOUT, 'rack', 'side'), ['editor', 'rack', 'mixer']);
    // A tall rack beside the timeline spans the rows of the bottom dock and the spare row.
    expect(one).toMatchObject({ hasSide: true, timelineRows: 1, count: 3 });
    expect([...one.rows]).toEqual([
      ['rack', { row: 1, span: 4 }],
      ['editor', { row: 2, span: 1 }],
      ['mixer', { row: 3, span: 1 }],
    ]);
    const all = DEFAULT_LAYOUT.reduce(
      (layout, { id }) => movePanel(layout, id, 'side'),
      DEFAULT_LAYOUT,
    );
    const three = layoutRows(all, ['editor', 'rack', 'mixer']);
    expect(three).toMatchObject({ timelineRows: 3, count: 3 });
    expect([...three.rows.values()]).toEqual([
      { row: 1, span: 1 },
      { row: 2, span: 1 },
      { row: 3, span: 2 },
    ]);
    expect(layoutRows(all, ['mixer'])).toMatchObject({ timelineRows: 1, count: 1 });
    const none = layoutRows(DEFAULT_LAYOUT, ['editor', 'mixer']);
    expect(none).toMatchObject({ hasSide: false, timelineRows: 1 });
    expect([...none.rows.values()].map(({ row }) => row)).toEqual([2, 3]);
  });

  it('adds a new panel to a layout that was saved before it, in its default place', () => {
    const old = [
      { id: 'mixer', dock: 'side', collapsed: true },
      { id: 'editor', dock: 'bottom', collapsed: false },
    ];
    expect(parseLayout(JSON.stringify(old))).toEqual([
      DEFAULT_LAYOUT[1],
      ...old,
      DEFAULT_LAYOUT[3],
    ]);
    expect(parseLayout(JSON.stringify([old[1], old[0]]))).toEqual([
      old[1],
      DEFAULT_LAYOUT[1],
      old[0],
      DEFAULT_LAYOUT[3],
    ]);
  });

  it('leaves out the AI panel of earlier versions, which is the assistant sidebar now', () => {
    const old = [
      { id: 'ai', dock: 'bottom', collapsed: false },
      { id: 'editor', dock: 'side', collapsed: false },
      { id: 'mixer', dock: 'bottom', collapsed: true },
    ];
    expect(parseLayout(JSON.stringify(old))).toEqual([
      old[1],
      DEFAULT_LAYOUT[1],
      old[2],
      DEFAULT_LAYOUT[3],
    ]);
    expect(parseLayout(JSON.stringify([old[0]]))).toEqual(DEFAULT_LAYOUT);
  });

  it('restores a saved layout and ignores damaged data', () => {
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

  it('remembers sizes, the assistant and folded instruments, and repairs damaged values', () => {
    const saved = {
      rackHeight: 420,
      sideWidth: 500,
      assistantWidth: 300,
      assistantOpen: true,
      folded: ['project/bass'],
    };
    expect(parseSizes(JSON.stringify(saved))).toEqual(saved);
    for (const json of [null, '{', '[]', 'null', '3']) expect(parseSizes(json)).toBe(DEFAULT_SIZES);
    expect(
      parseSizes(
        JSON.stringify({
          rackHeight: 5,
          sideWidth: 1e9,
          assistantWidth: 'wide',
          assistantOpen: 'yes',
          folded: ['a', 7, '', 'a', null],
        }),
      ),
    ).toEqual({
      rackHeight: SIZE_LIMITS.rackHeight.min,
      sideWidth: SIZE_LIMITS.sideWidth.max,
      assistantWidth: SIZE_LIMITS.assistantWidth.initial,
      assistantOpen: false,
      folded: ['a'],
    });
    expect(limitSize('rackHeight', 300.6)).toBe(301);
    expect(limitSize('rackHeight', NaN)).toBe(SIZE_LIMITS.rackHeight.initial);
  });

  it('folds and unfolds instruments and forgets the earliest beyond the limit', () => {
    const folded = foldInstrument(foldInstrument([], 'a', true), 'b', true);
    expect(folded).toEqual(['a', 'b']);
    expect(foldInstrument(folded, 'a', true)).toEqual(['b', 'a']);
    expect(foldInstrument(folded, 'a', false)).toEqual(['b']);
    const many = Array.from({ length: 80 }, (_, index) => 'track-' + index);
    const limited = many.reduce((list, id) => foldInstrument(list, id, true), folded);
    expect(limited).toHaveLength(64);
    expect(limited.at(-1)).toBe('track-79');
    expect(limited).not.toContain('a');
  });
});
