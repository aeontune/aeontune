import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DrumShape } from '../../shared/drum-shapes.js';
import { decodeWav } from '../../tools/audio-file.js';
import { rms } from '../drum-synth/spectrum.js';
import { reshape } from './kaleva-takes.js';

const RATE = 44_100;
const KIT = 'tr-909';
const recordings = new Map(
  ['BD', 'SD', 'CH', 'OH'].map((id) => {
    const file = new URL(`../samples/909/${id}.wav`, import.meta.url);
    return [id, decodeWav(readFileSync(file)).channels[0]] as const;
  }),
);
const strike = (id: string, shape: DrumShape = {}) =>
  reshape(KIT, id, recordings.get(id)!, RATE, shape);
const loudest = (samples: Float32Array) =>
  samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

describe('recorded hi-hats', () => {
  const hats = ['CH', 'OH'];

  /** How alike a stretch of 30 ms is to any one that follows it within 100 ms, at the most */
  const repeats = (samples: Float32Array, from: number) => {
    const size = Math.round(0.03 * RATE);
    const start = Math.round(from * RATE);
    const here = samples.subarray(start, start + size);
    let most = 0;
    for (let lag = Math.round(0.006 * RATE); lag < 0.1 * RATE; lag++) {
      let both = 0;
      let other = 0;
      for (let i = 0; i < size; i++) {
        both += here[i] * samples[start + lag + i];
        other += samples[start + lag + i] ** 2;
      }
      most = Math.max(most, Math.abs(both) / Math.sqrt(other));
    }
    return most / Math.sqrt(here.reduce((sum, value) => sum + value * value, 0));
  };

  it.each(hats)('do not repeat themselves when the %s is four times as long', (id) => {
    for (const tune of [0, 12]) {
      const long = strike(id, { length: 4, tune });
      for (const from of [0.02, 0.05, 0.08, 0.12, 0.2])
        // A loop would be 1. The metal of the recordings themselves reaches 0.47.
        expect(repeats(long, from), `${tune} at ${from}`).toBeLessThan(0.7);
    }
  });

  it.each(hats)('keep the stroke of the %s', (id) => {
    const plain = strike(id);
    const start = Math.round(0.006 * RATE);
    for (const length of [0.5, 2, 4]) {
      const samples = strike(id, { length });
      let both = 0;
      for (let i = 0; i < start; i++) both += samples[i] * plain[i];
      const alike = both / (start * rms(samples, 0, start) * rms(plain, 0, start));
      expect(alike, `length ${length}`).toBeGreaterThan(0.95);
    }
  });

  it('do not change the recording', () => {
    const plain = recordings.get('OH')!;
    const before = plain.slice();
    strike('OH', { tune: 3, length: 2, tone: 6 });
    expect(plain).toEqual(before);
    expect(() => reshape(KIT, 'CY', plain, RATE, { length: 2 })).toThrow(RangeError);
  });
});

describe('stroke of a recorded drum', () => {
  it.each(['BD', 'SD'])('stays as loud when %s is tuned', (id) => {
    const plain = loudest(strike(id));
    for (const tune of [-9, -7, -5, -3, -1, 1, 3, 5, 7, 9]) {
      const louder = 20 * Math.log10(loudest(strike(id, { tune })) / plain);
      expect(louder, `tune ${tune}`).toBeLessThan(1.5);
      expect(louder, `tune ${tune}`).toBeGreaterThan(-4);
    }
  });
});
