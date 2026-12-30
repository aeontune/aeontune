import { describe, expect, it } from 'vitest';
import { isTransportSpace, keepsSpace } from './space-key.js';

/** An element that answers `closest` by the kind of place it is in */
function element(kind: 'page' | 'text' | 'menu' | 'control', keyboard = false) {
  const control = { matches: (selector: string) => selector === ':focus-visible' && keyboard };
  return {
    closest: (selector: string) =>
      selector.includes('textarea')
        ? kind === 'text' || kind === 'menu'
          ? control
          : null
        : kind === 'control'
          ? control
          : null,
  } as unknown as Element;
}

const press = (target: unknown, change = {}) => ({
  key: ' ',
  code: 'Space',
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target,
  ...change,
});

describe('space bar of the transport', () => {
  it('plays from the page and from a control that was clicked', () => {
    expect(isTransportSpace(press(element('page')))).toBe(true);
    expect(isTransportSpace(press(element('control')))).toBe(true);
    expect(isTransportSpace(press(null))).toBe(true);
  });

  it('stays with text fields, open menus and controls that the keyboard moved to', () => {
    expect(keepsSpace(element('text'))).toBe(true);
    expect(keepsSpace(element('menu'))).toBe(true);
    expect(keepsSpace(element('control', true))).toBe(true);
    expect(isTransportSpace(press(element('text')))).toBe(false);
    expect(isTransportSpace(press(element('control', true)))).toBe(false);
  });

  it('leaves other keys, held keys, key combinations and handled presses alone', () => {
    const page = element('page');
    expect(isTransportSpace(press(page, { key: 'a', code: 'KeyA' }))).toBe(false);
    expect(isTransportSpace(press(page, { repeat: true }))).toBe(false);
    expect(isTransportSpace(press(page, { metaKey: true }))).toBe(false);
    expect(isTransportSpace(press(page, { shiftKey: true }))).toBe(false);
    expect(isTransportSpace(press(page, { defaultPrevented: true }))).toBe(false);
  });
});
