import { describe, expect, it } from 'vitest';
import { KITS, kitId } from '../drum-sounds.js';
import { isDark, luminance, rgb, skinOf, SKINS, skinStyle } from './skins.js';
import type { Skin } from './skins.js';

const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/** A color with a share of white or black over it, as the gloss and the texture of a plate lay */
const under = (color: string, over: 0 | 255, share: number) =>
  '#' +
  rgb(color)
    .map((channel) =>
      Math.round(channel + (over - channel) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

/** The most that the stylesheet lays over a faceplate: the gloss in white, the texture in black */
const GLOSS = 0.16;
const TEXTURE = 0.1;

/** Every ground that the text of a faceplate can stand on */
const grounds = (skin: Skin) => [
  skin.plate,
  under(skin.plate, 255, GLOSS),
  under(skin.plate, 0, TEXTURE),
  skin.field,
  skin.ruler,
];

describe('skins of the rack', () => {
  const skins = Object.entries<Skin>(SKINS);

  it('gives every synth, the TB-303 and every drum machine a skin', () => {
    for (const id of [
      'otava',
      'ukko',
      'kullervo',
      'ilmarinen',
      'turso',
      'louhi',
      'c64',
      'sampo',
      'vipunen',
      'ilmatar',
    ])
      expect(skinOf(id), id).toBe(id);
    expect(skinOf('general-midi')).toBe('general-midi');
    expect(skinOf('midi')).toBe('midi');
    expect(skinOf('acid')).toBe('acid');
    for (const kit of KITS) expect(skinOf(kitId(kit)), kit).toBeDefined();
    expect(skinOf('sid')).toBe('c64');
    expect(skinOf('gm')).toBe('general-midi');
    // The model of the TR-808 is a trial of that machine and looks like it
    expect(skinOf('tr-808m')).toBe('tr-808');
  });

  it('leaves the other sounds in the plain look of the studio', () => {
    for (const id of [undefined, '', 'audio', 'pluck', 'toString', 'constructor'])
      expect(skinOf(id)).toBeUndefined();
  });

  it('writes every color with six hex digits', () => {
    for (const [name, skin] of skins)
      for (const [key, color] of Object.entries(skin))
        expect(color, `${name}.${key}`).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('keeps text at WCAG AA on every ground of a faceplate, under gloss and texture', () => {
    for (const [name, skin] of skins) {
      for (const ground of grounds(skin)) {
        expect(contrast(skin.ink, ground), `${name}: ink on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const ground of grounds(skin).slice(0, 4))
        expect(contrast(skin.quiet, ground), `${name}: quiet on ${ground}`).toBeGreaterThanOrEqual(
          4.5,
        );
      // A name strip has a gloss of 0.12 of white over its upper half.
      for (const ground of [skin.label, under(skin.label, 255, 0.12)])
        expect(
          contrast(skin.labelInk, ground),
          `${name}: label on ${ground}`,
        ).toBeGreaterThanOrEqual(4.5);
      expect(contrast(skin.displayInk, skin.display), `${name}: display`).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        contrast(skin.displayQuiet, skin.display),
        `${name}: category on the display`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the marks of a control at a contrast of 3 to 1', () => {
    for (const [name, skin] of skins) {
      for (const ground of grounds(skin).slice(0, 3)) {
        expect(contrast(skin.focus, ground), `${name}: focus on ${ground}`).toBeGreaterThanOrEqual(
          3,
        );
        expect(
          contrast(skin.control, ground),
          `${name}: control on ${ground}`,
        ).toBeGreaterThanOrEqual(3);
      }
      expect(
        contrast(skin.control, skin.field),
        `${name}: control on field`,
      ).toBeGreaterThanOrEqual(3);
      expect(contrast(skin.pointer, skin.cap), `${name}: pointer on cap`).toBeGreaterThanOrEqual(3);
      // The lamp of a switch that is on stands out from the switch or from its own black edge.
      expect(
        Math.max(contrast(skin.accent, skin.field), contrast(skin.accent, '#141414')),
        `${name}: lamp of a switch`,
      ).toBeGreaterThanOrEqual(3);
      // The cap or its ring stands out from the skirt, so the knob reads as a knob.
      expect(
        Math.max(contrast(skin.cap, skin.skirt), contrast(skin.ring, skin.skirt)),
        `${name}: cap on skirt`,
      ).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('knows a dark faceplate from a light one', () => {
    const dark = skins.filter(([, skin]) => isDark(skin)).map(([name]) => name);
    expect(dark).toEqual([
      'otava',
      'ukko',
      'kullervo',
      'ilmarinen',
      'turso',
      'louhi',
      'vipunen',
      'midi',
      'tr-808',
      'hex',
      'kohina',
    ]);
    // Light text on a dark plate and dark text on a light one
    for (const [name, skin] of skins)
      expect(luminance(skin.ink) > luminance(skin.plate), name).toBe(isDark(skin));
  });

  it('hands the colors to the stylesheet as custom properties', () => {
    const style = skinStyle('otava');
    expect(style['--skin-plate']).toBe(SKINS.otava.plate);
    expect(style['--skin-label-ink']).toBe(SKINS.otava.labelInk);
    expect(style['--skin-display-quiet']).toBe(SKINS.otava.displayQuiet);
    expect(Object.keys(style)).toHaveLength(Object.keys(SKINS.otava).length);
  });
});
