import { describe, expect, it } from 'vitest';
import type { CompiledArrangement } from '../../../shared/project.js';
import type { Channel } from '../../preview.js';
import { playbackEvents } from '../../preview.js';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import vipunen from './engine.js';

const param = (id: string) =>
  vipunen.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);

describe('Vipunen panel', () => {
  it('is an instrument of its own with a panel in short groups', () => {
    expect(vipunen).toMatchObject({ id: 'vipunen', label: 'Vipunen', order: 45 });
    expect(new Set(vipunen.params.map(({ id }) => id)).size).toBe(vipunen.params.length);
    const groups = [...new Set(vipunen.params.map(({ group }) => group))];
    expect(groups).toEqual(['Speech', 'Carrier', 'Vocoder', 'Amp']);
    const order = vipunen.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const { id, min, max, initial, options, format } of vipunen.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
  });

  it('shows the controls in real units', () => {
    expect(shown('language', 1)).toBe('Finnish');
    expect(shown('language', 2)).toBe('French');
    expect(shown('language', 3)).toBe('German');
    expect(shown('speed', 0.5)).toBe('×0.50');
    expect(shown('bands', 3)).toBe('24');
    expect(shown('octave', -2)).toBe('-2');
    expect(shown('formant', 7)).toBe('+7.0 st');
    expect(shown('response', 0)).toBe('6.0 ms');
    expect(shown('response', 1)).toBe('300 ms');
    expect(shown('attack', 1)).toBe('1.00 s');
    expect(shown('detune', 1)).toBe('±35.0 ct');
    expect(shown('lowcut', 0)).toBe('Off');
    expect(shown('lowcut', 0.5)).toBe('200 Hz');
    expect(shown('lowcut', 1)).toBe('800 Hz');
    expect(shown('deess', 0)).toBe('Off');
    expect(shown('deess', 0.5)).toBe('-9.0 dB');
    expect(shown('bright', 0)).toBe('0.0 dB/oct');
    expect(shown('bright', -1)).toBe('-3.0 dB/oct');
    expect(shown('level', -6)).toBe('-6.0 dB');
  });

  it('has programs that set known controls within their range', () => {
    const ids = vipunen.programs.map(({ id }) => id);
    expect(ids[0]).toBe('speaking-machine');
    expect(new Set(ids).size).toBe(ids.length);
    for (const { id, name, category, values } of vipunen.programs) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(name.trim()).toBe(name);
      expect(['Robot', 'Choir', 'Effect', 'Lead', 'Soft', 'House']).toContain(category);
      for (const [key, value] of Object.entries(values)) {
        const control = param(key);
        expect(control, `${id}: ${key}`).toBeDefined();
        expect(value, `${id}: ${key}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${id}: ${key}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${id}: ${key}`).toBe(true);
      }
    }
  });

  it('has no voice in a context that has not loaded it', () => {
    const context = {} as BaseAudioContext;
    expect(vipunen.create(context, engineValues(vipunen), 120)).toBeUndefined();
  });
});

describe('Vipunen words', () => {
  it('splits a line of words in the language of the panel', () => {
    const english = engineValues(vipunen);
    const finnish = engineValues(vipunen, { program: 'speaking-machine', values: { language: 1 } });
    expect(vipunen.lyrics?.split('machine music', english)).toEqual(['ma-', 'chine', 'mu-', 'sic']);
    expect(vipunen.lyrics?.split('kone laulaa', finnish)).toEqual(['ko-', 'ne', 'lau-', 'laa']);
  });

  it('gets the words of its notes from playback, with the whole word around a piece', () => {
    const song: CompiledArrangement = {
      title: 'Words',
      bpm: 120,
      ppq: 480,
      duration: 1920,
      sections: [],
      tracks: [
        {
          id: 'voice',
          name: 'Voice',
          channel: 0,
          notes: [
            { pitch: 60, tick: 0, duration: 480, velocity: 96, lyric: 'ma-' },
            { pitch: 64, tick: 0, duration: 480, velocity: 96, lyric: 'ma-' },
            { pitch: 62, tick: 480, duration: 480, velocity: 96, lyric: 'chine' },
            { pitch: 62, tick: 960, duration: 480, velocity: 96 },
          ],
        },
        {
          id: 'other',
          name: 'Other',
          channel: 1,
          notes: [{ pitch: 48, tick: 0, duration: 480, velocity: 96, lyric: 'unheard' }],
        },
      ],
    };
    const channel = { muted: false, solo: false, gain: 1, pan: 0, preset: 'pluck' } as Channel;
    const speaking = { ...channel, engine: { engine: vipunen, values: engineValues(vipunen) } };
    const events = playbackEvents(song, { start: 0, end: 1920, loop: false }, [speaking, channel]);
    expect(events.map(({ track, tick, lyric }) => [track, tick, lyric])).toEqual([
      [0, 0, { word: 'ma-chine', part: 0 }],
      [0, 0, { word: 'ma-chine', part: 0 }],
      // A track whose sound does not speak plays its notes without their words.
      [1, 0, undefined],
      [0, 480, { word: 'ma-chine', part: 1 }],
      [0, 960, undefined],
    ]);
    // A song that starts in the middle of a word still says the right piece.
    const later = playbackEvents(song, { start: 480, end: 1920, loop: false }, [speaking, channel]);
    expect(later[0].lyric).toEqual({ word: 'ma-chine', part: 1 });
  });
});
