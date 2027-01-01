import { describe, expect, it } from 'vitest';
import { badgeOf, GLYPHS, glyphPath } from './badge.js';

describe('pixel badges of the rack', () => {
  it('draws every glyph on a grid of eight by eight pixels', () => {
    for (const [name, glyph] of Object.entries(GLYPHS)) {
      expect(glyph, name).toHaveLength(8);
      for (const row of glyph) expect(row, name).toMatch(/^[#.]{8}$/);
      expect(glyph.join('').includes('#'), name).toBe(true);
    }
    expect(GLYPHS.plough.join('').split('#')).toHaveLength(8);
  });

  it('gives engines and drum machines their badge and every other sound the level bars', () => {
    expect(badgeOf('otava')).toBe('plough');
    expect(badgeOf('ukko')).toBe('bolt');
    expect(badgeOf('kullervo')).toBe('sword');
    expect(badgeOf('ilmarinen')).toBe('hammer');
    expect(badgeOf('turso')).toBe('octopus');
    expect(badgeOf('louhi')).toBe('hill');
    expect(badgeOf('c64')).toBe('chip');
    expect(badgeOf('vipunen')).toBe('bubble');
    expect(badgeOf('ilmatar')).toBe('bird');
    expect(badgeOf('acid')).toBe('squiggle');
    expect(['tr-808', 'tr-909', 'tuoni-model', 'tr-606'].map(badgeOf)).toEqual([
      'drum',
      'drum',
      'drum',
      'drum',
    ]);
    expect(['cr-78', 'chip', 'sid', 'hex', 'kohina'].map(badgeOf)).toEqual([
      'metronome',
      'square',
      'square',
      'hexagon',
      'snow',
    ]);
    for (const id of [undefined, '', 'warm-pad', 'toString', 'constructor'])
      expect(badgeOf(id)).toBe('bars');
  });

  it('turns the pixels of a glyph into unit squares', () => {
    expect(glyphPath(['#.', '.#'])).toBe('M0 0h1v1h-1zM1 1h1v1h-1z');
    expect(glyphPath(['..'])).toBe('');
  });
});
