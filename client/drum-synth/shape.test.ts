import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DrumShape } from '../../shared/drum-shapes.js';
import { decodeWav } from '../../tools/audio-file.js';
import { drumControls, KITS } from '../drum-sounds.js';
import type { Kit } from '../drum-sounds.js';
import { isSynthKit, renderDrum } from './index.js';
import { RECORDINGS, reshape } from './recorded.js';
import { isPlain, weigh } from './shape.js';
import { dominant, rms, soundingTime } from './spectrum.js';

const RATE = 44_100;
const recordings = new Map(
  Object.entries(RECORDINGS).flatMap(([kit, sounds]) =>
    Object.keys(sounds).map((id) => {
      const file = new URL(`../samples/${kit.slice(3)}/${id}.wav`, import.meta.url);
      return [`${kit}/${id}`, decodeWav(readFileSync(file)).channels[0]] as const;
    }),
  ),
);
const strike = (kit: Kit, id: 'BD' | 'SD', shape: DrumShape = {}) =>
  isSynthKit(kit)
    ? renderDrum(kit, id, RATE, shape)
    : reshape(kit, id, recordings.get(`${kit}/${id}`)!, RATE, shape);
/** Seconds in which the sound falls to a tenth, whatever its peak is */
const decay = (samples: Float32Array) => soundingTime(samples, RATE, 0.1);
const between = (samples: Float32Array, from: number, to: number) =>
  rms(samples, Math.round(from * RATE), Math.round(to * RATE));
/** Where the tone of a kick has settled */
const tail = (samples: Float32Array) =>
  dominant(samples.subarray(Math.round(0.08 * RATE), Math.round(0.4 * RATE)), RATE, 25, 200);

describe.each(KITS)('controls of the %s', (kit) => {
  it('leave the sounds as they are until one is turned', () => {
    for (const id of ['BD', 'SD'] as const) {
      const plain = isSynthKit(kit) ? renderDrum(kit, id, RATE) : recordings.get(`${kit}/${id}`);
      // The very same samples, not only equal ones
      expect(strike(kit, id)).toBe(plain);
      expect(strike(kit, id, { tune: 0, length: 1, body: 0, fall: 1 })).toBe(plain);
      expect(isPlain({ length: 1.01 })).toBe(false);
    }
  });

  it('tune the kick', () => {
    const plain = tail(strike(kit, 'BD'));
    for (const tune of [-5, 7]) {
      const ratio = tail(strike(kit, 'BD', { tune })) / plain;
      expect(Math.abs(12 * Math.log2(ratio) - tune)).toBeLessThan(1.6);
    }
  });

  it('make the kick and the snare longer and shorter', () => {
    for (const id of ['BD', 'SD'] as const) {
      const [short, plain, long] = [0.5, 1, 2].map((length) => decay(strike(kit, id, { length })));
      expect(short).toBeLessThan(plain * 0.85);
      expect(long).toBeGreaterThan(plain * 1.25);
    }
  });

  it('bring up what is behind the click of the kick alone', () => {
    const plain = strike(kit, 'BD');
    const heavy = strike(kit, 'BD', { body: 6 });
    expect(heavy.subarray(0, 0.004 * RATE)).toEqual(plain.subarray(0, 0.004 * RATE));
    const gain = between(heavy, 0.03, 0.1) / between(plain, 0.03, 0.1);
    expect(20 * Math.log10(gain)).toBeCloseTo(6, 3);
  });

  it('stay clean at the ends of their ranges', () => {
    for (const id of ['BD', 'SD'] as const) {
      const controls = drumControls(kit, id === 'BD' ? 36 : 38);
      for (const [tune, factor] of [
        [-12, 4],
        [12, 4],
        [-12, 0.25],
        [12, 0.25],
      ]) {
        const shape = { tune, length: factor, ...(controls.includes('fall') && { fall: factor }) };
        const samples = strike(kit, id, shape);
        const peak = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
        const plain = strike(kit, id).reduce((most, value) => Math.max(most, Math.abs(value)), 0);
        expect(samples.every(Number.isFinite), JSON.stringify(shape)).toBe(true);
        expect(peak / plain, JSON.stringify(shape)).toBeLessThan(2);
        expect(peak / plain, JSON.stringify(shape)).toBeGreaterThan(0.4);
        // It ends in silence, without a click.
        expect(Math.abs(samples.at(-1)!) / peak, JSON.stringify(shape)).toBeLessThan(0.01);
      }
    }
  });
});

describe('stroke of a recorded drum', () => {
  it.each([...recordings.keys()])('stays as loud when %s is tuned', (name) => {
    const [kit, id] = name.split('/') as [Kit, 'BD' | 'SD'];
    const loudest = (samples: Float32Array) =>
      samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    const plain = loudest(strike(kit, id));
    for (const tune of [-9, -7, -5, -3, -1, 1, 3, 5, 7, 9]) {
      const louder = 20 * Math.log10(loudest(strike(kit, id, { tune })) / plain);
      expect(louder, `tune ${tune}`).toBeLessThan(1.5);
      expect(louder, `tune ${tune}`).toBeGreaterThan(-4);
    }
  });
});

describe('fall of a kick', () => {
  it.each(KITS.filter((kit) => drumControls(kit, 36).includes('fall')))(
    'takes longer in the %s',
    (kit) => {
      // The pitch in the first moments is higher when it falls more slowly.
      const early = (fall: number) => {
        const samples = strike(kit, 'BD', { fall });
        return dominant(samples.subarray(0.015 * RATE, 0.06 * RATE), RATE, 30, 500);
      };
      expect(early(4)).toBeGreaterThan(early(1) * 1.1);
    },
  );

  it('is no control of a drum whose pitch stands still', () => {
    expect(drumControls('CR-78', 36)).toEqual(['tune', 'length', 'body']);
    expect(drumControls('TR-909', 35)).toEqual(['tune', 'length', 'body', 'fall']);
    expect(drumControls('TR-909', 38)).toEqual(['tune', 'length']);
    expect(drumControls('TR-909', 42)).toEqual([]);
  });
});

describe('body', () => {
  it('does not write to the samples that it weighs', () => {
    const samples = new Float32Array(RATE / 10).fill(0.5);
    expect(weigh(samples, RATE, 0)).toBe(samples);
    const soft = weigh(samples, RATE, -6);
    expect(samples.every((value) => value === 0.5)).toBe(true);
    expect(soft.at(-1)! / 0.5).toBeCloseTo(10 ** (-6 / 20), 5);
  });
});
