import { describe, expect, it } from 'vitest';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import vipunen from '../vipunen/engine.js';
import ilmatar from './engine.js';

const param = (id: string) =>
  ilmatar.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);

describe('Ilmatar panel', () => {
  it('is an instrument of its own beside Vipunen, with a panel in short groups', () => {
    expect(ilmatar).toMatchObject({ id: 'ilmatar', label: 'Ilmatar' });
    expect(ilmatar.order).toBeGreaterThan(vipunen.order);
    expect(new Set(ilmatar.params.map(({ id }) => id)).size).toBe(ilmatar.params.length);
    const groups = [...new Set(ilmatar.params.map(({ group }) => group))];
    expect(groups).toEqual(['Words', 'Pitch', 'Voice', 'Choir', 'Amp']);
    const order = ilmatar.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const { id, min, max, initial, options, format } of ilmatar.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
  });

  it('shows the controls in real units', () => {
    expect(shown('language', 1)).toBe('Finnish');
    expect(shown('sound', 0)).toBe('Mm');
    // Hard tune shows how long the voice takes from note to note.
    expect(shown('tune', 1)).toBe('5 ms');
    expect(shown('tune', 0)).toBe('140 ms');
    expect(shown('size', -2.5)).toBe('-2.5 st');
    expect(shown('voices', 3)).toBe('4');
    expect(shown('attack', 0)).toBe('8 ms');
    expect(shown('level', -6)).toBe('-6.0 dB');
  });
});

describe('Ilmatar programs', () => {
  it('sets controls that exist, within their range', () => {
    const ids = ilmatar.programs.map(({ id }) => id);
    expect(ids[0]).toBe('studio-voice');
    expect(new Set(ids).size).toBe(ids.length);
    for (const { id, name, values } of ilmatar.programs) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(name.trim()).toBe(name);
      for (const [key, value] of Object.entries(values)) {
        const control = param(key);
        expect(control, `${id}: ${key}`).toBeDefined();
        expect(value, `${id}: ${key}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${id}: ${key}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${id}: ${key}`).toBe(true);
      }
    }
  });

  it('has hums, vowels, hard tuning, soft voices and choirs', () => {
    const categories = [...new Set(ilmatar.programs.map(({ category }) => category))];
    expect(categories).toEqual(['Lead', 'Hard tune', 'Soft', 'Hum', 'Vowel', 'Choir']);
    for (const { id, category, values } of ilmatar.programs) {
      if (category === 'Hard tune') expect(values.tune, id).toBe(1);
      if (category === 'Choir') expect(values.voices, id).toBeGreaterThan(0);
      if (category === 'Hum') expect(values.sound, id).toBe(0);
    }
  });

  it('has no voice in a context that has not loaded it', () => {
    const context = {} as BaseAudioContext;
    expect(ilmatar.create(context, engineValues(ilmatar), 120)).toBeUndefined();
  });
});

describe('Ilmatar words', () => {
  it('splits a line of words as Vipunen does, in every language', () => {
    const lines = ['machine music', 'kone laulaa', 'la lune brille', 'schöne Straße'];
    lines.forEach((text, language) => {
      const values = { ...engineValues(ilmatar), language };
      const pieces = ilmatar.lyrics?.split(text, values);
      expect(pieces).toEqual(vipunen.lyrics?.split(text, { ...engineValues(vipunen), language }));
      expect(pieces?.length).toBeGreaterThan(2);
    });
  });
});
