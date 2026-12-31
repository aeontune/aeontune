import { describe, expect, it } from 'vitest';
import { renderOffline } from '../client/engines/vipunen/offline.js';
import { detuneCents } from '../client/engines/vipunen/params.js';
import { VIPUNEN_PROGRAMS } from '../client/engines/vipunen/programs.js';
import {
  heldVowels,
  hissOverVowel,
  MEASURE_RATE,
  sing,
  toldApart,
  valleys,
  VOICED,
  wordDips,
} from '../tools/voice-measure.js';
import type { SungRender } from '../tools/voice-measure.js';

const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

/** A voice of eight sines for each note, with a tone under every note that is not in it */
const sines =
  (under: number, weak = 1): SungRender =>
  (notes, seconds) => {
    const side = new Float32Array(Math.round(seconds * MEASURE_RATE));
    for (const { start, end, pitch } of notes) {
      const level = pitch === 57 ? weak : 1;
      for (let i = Math.round(start * MEASURE_RATE); i < end * MEASURE_RATE; i++) {
        const t = (2 * Math.PI * hz(pitch) * i) / MEASURE_RATE;
        for (let n = 1; n <= 8; n++) side[i] += level * Math.sin(n * t) * 0.02;
        side[i] += under * Math.sin(1.5 * t) * 0.02;
      }
    }
    return [side, side];
  };

describe('the figures of a clean voice', () => {
  it('gives every syllable a note, and the notes of a chord one word', () => {
    const { notes, spans, end } = sing(['ri-ver', 'moon'], [[50, 57], [52]], 0.5, 1);
    expect(notes.map(({ start, pitch, lyric }) => [start, pitch, lyric])).toEqual([
      [1, 50, { word: 'ri-ver', part: 0 }],
      [1, 57, { word: 'ri-ver', part: 0 }],
      [1.5, 52, { word: 'ri-ver', part: 1 }],
      [2, 50, { word: 'moon', part: 0 }],
      [2, 57, { word: 'moon', part: 0 }],
    ]);
    expect(spans).toEqual([
      { word: 'ri-ver', start: 1, end: 2 },
      { word: 'moon', start: 2, end: 2.5 },
    ]);
    expect(end).toBe(2.5);
  });

  it('measures a dip from the lower one of its shoulders, and no fall at an end', () => {
    const line = [...Array(10).fill(0), -6, -15, -6, ...Array(10).fill(-3)];
    expect(Math.max(...valleys(line))).toBe(12);
    expect(valleys([0, 0, 0, -10, -20, -30, -40]).filter((depth) => depth > 0)).toEqual([]);
  });

  it('finds a tone between the partials and a note that is hard to hear in a chord', () => {
    // The edges of the window are what is left of a voice with nothing between its partials.
    expect(heldVowels(sines(0), [50]).grain).toBeLessThan(-38);
    const { grain } = heldVowels(sines(0.1), [50]);
    expect(grain).toBeGreaterThan(-32);
    expect(grain).toBeLessThan(-25);
    expect(heldVowels(sines(0), [50, 57, 65]).weakest).toBeGreaterThan(-1);
    expect(heldVowels(sines(0, 0.1), [50, 57, 65]).weakest).toBeCloseTo(-20, 0);
  });
});

// These renders take seconds on a busy machine.
describe.each(VIPUNEN_PROGRAMS.filter(({ category }) => category === 'House'))(
  'the clean program $name',
  { timeout: 30_000 },
  ({ values }) => {
    const voice =
      (set: Record<string, number>): SungRender =>
      (notes, seconds) => {
        const { left, right } = renderOffline(set, notes, seconds);
        return [left, right];
      };
    const render = voice(values);
    const pitch = { cents: detuneCents(values.detune) };

    it('sings its words without breaks', () => {
      const dips = wordDips(render, VOICED);
      // The V of two words is the only place that comes near, where the voice of a V is weak.
      expect(dips.filter((depth) => depth >= 10).length).toBeLessThanOrEqual(5);
      expect(Math.max(...dips)).toBeLessThan(12);
    });

    it('has little sound between its notes, and every note of a chord in it', () => {
      expect(heldVowels(render, [57], pitch).grain).toBeLessThan(-30);
      const chord = heldVowels(render, [48, 55, 60, 64], pitch);
      expect(chord.grain).toBeLessThan(-29);
      expect(chord.weakest).toBeGreaterThan(-24);
    });

    it('keeps an S under its vowel', () => {
      const hiss = hissOverVowel(render, [57]).sort((a, b) => a - b);
      expect(hiss[2]).toBeLessThan(0);
    });

    it('says consonants that can be told apart', () => {
      const clear = voice({
        ...values,
        ...{ noise: 1, triangle: 0, smooth: 0, deess: 0, response: 0, attack: 0, release: 0 },
        ...{ compress: 0, lowcut: 0, spread: 0 },
      });
      expect(toldApart(render, clear)).toBeGreaterThan(0.7);
    });
  },
);
