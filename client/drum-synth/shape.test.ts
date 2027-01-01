import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DrumShape } from '../../shared/drum-shapes.js';
import { decodeWav } from '../../tools/audio-file.js';
import { drumControls, KITS } from '../drum-sounds.js';
import type { Kit } from '../drum-sounds.js';
import { isSynthKit, renderDrum } from './index.js';
import { RECORDINGS, reshape } from './recorded.js';
import { isPlain, weigh } from './shape.js';
import { centroid, dominant, rms, soundingTime, spectrum } from './spectrum.js';

const RATE = 44_100;
type Shaped = 'BD' | 'SD' | 'CH' | 'OH';
const HATS = ['CH', 'OH'] as const;
const recordings = new Map(
  Object.entries(RECORDINGS).flatMap(([kit, sounds]) =>
    [...Object.keys(sounds), ...HATS].map((id) => {
      const file = new URL(`../samples/${kit.slice(3)}/${id}.wav`, import.meta.url);
      return [`${kit}/${id}`, decodeWav(readFileSync(file)).channels[0]] as const;
    }),
  ),
);
const strike = (kit: Kit, id: Shaped, shape: DrumShape = {}) =>
  isSynthKit(kit)
    ? renderDrum(kit, id, RATE, shape)
    : reshape(kit, id, recordings.get(`${kit}/${id}`)!, RATE, shape);
/** Seconds in which the sound falls to a tenth, whatever its peak is */
const decay = (samples: Float32Array) => soundingTime(samples, RATE, 0.1);
const between = (samples: Float32Array, from: number, to: number) =>
  rms(samples, Math.round(from * RATE), Math.round(to * RATE));
const loudest = (samples: Float32Array) =>
  samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
/** Where the tone of a kick has settled */
const tail = (samples: Float32Array) =>
  dominant(samples.subarray(Math.round(0.08 * RATE), Math.round(0.4 * RATE)), RATE, 25, 200);

describe.each(KITS)('controls of the %s', (kit) => {
  it('leave the sounds as they are until one is turned', () => {
    for (const id of ['BD', 'SD', 'CH', 'OH'] as const) {
      const plain = isSynthKit(kit) ? renderDrum(kit, id, RATE) : recordings.get(`${kit}/${id}`);
      // The very same samples, not only equal ones
      expect(strike(kit, id)).toBe(plain);
      expect(strike(kit, id, { tune: 0, length: 1, body: 0, fall: 1, tone: 0 })).toBe(plain);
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

describe.each(KITS)('hi-hats of the %s', (kit) => {
  it('sound longer and shorter', () => {
    for (const id of HATS) {
      const [short, plain, long] = [0.5, 1, 2].map((length) => decay(strike(kit, id, { length })));
      expect(short, id).toBeLessThan(plain * 0.75);
      expect(long, id).toBeGreaterThan(plain * 1.5);
    }
  });

  it('move up and down in the spectrum', () => {
    for (const id of HATS) {
      const [low, plain, high] = [-7, 0, 7].map((tune) =>
        centroid(strike(kit, id, { tune }), RATE),
      );
      expect(low / plain, id).toBeLessThan(0.8);
      expect(high / plain, id).toBeGreaterThan(1.15);
      // The time in which it sounds stays, in the chips within a frame.
      const time = decay(strike(kit, id, { tune: 7 })) / decay(strike(kit, id));
      expect(time, id).toBeGreaterThan(0.8);
      expect(time, id).toBeLessThan(1.25);
    }
  });

  it('get darker and brighter at the level that they have', () => {
    for (const id of HATS) {
      const plain = strike(kit, id);
      const balance = (samples: Float32Array) => {
        const padded = new Float32Array(1 << 15);
        padded.set(samples.subarray(0, padded.length));
        const bins = Float32Array.from(spectrum(padded));
        const energy = (from: number, to: number) =>
          rms(
            bins,
            ...([from, to].map((hz) => Math.round((hz / RATE) * 2 * bins.length)) as [
              number,
              number,
            ]),
          );
        return 20 * Math.log10(energy(12_000, 16_000) / energy(3000, 5000));
      };
      for (const tone of [-8, 8]) {
        const tinted = strike(kit, id, { tone });
        expect(tinted).toHaveLength(plain.length);
        expect((balance(tinted) - balance(plain)) / tone, id).toBeGreaterThan(0.6);
        expect((balance(tinted) - balance(plain)) / tone, id).toBeLessThan(1.1);
        expect(rms(tinted) / rms(plain), id).toBeCloseTo(1, 3);
      }
    }
  });

  it('stay clean at the ends of their ranges', () => {
    for (const id of HATS)
      for (const tune of [-12, 12])
        for (const length of [0.25, 4])
          for (const tone of [-12, 12]) {
            const shape = { tune, length, tone };
            const samples = strike(kit, id, shape);
            const peak = loudest(samples);
            expect(samples.every(Number.isFinite), JSON.stringify(shape)).toBe(true);
            expect(peak / loudest(strike(kit, id)), JSON.stringify(shape)).toBeLessThan(2);
            expect(peak / loudest(strike(kit, id)), JSON.stringify(shape)).toBeGreaterThan(0.4);
            expect(Math.abs(samples[0]) / peak, JSON.stringify(shape)).toBeLessThan(0.05);
            expect(Math.abs(samples.at(-1)!) / peak, JSON.stringify(shape)).toBeLessThan(0.01);
          }
  });
});

describe('recorded hi-hats', () => {
  const hats = (['TR-808', 'TR-909'] as const).flatMap((kit) =>
    HATS.map((id) => [kit, id] as const),
  );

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

  it.each(hats)(
    'of the %s do not repeat themselves when the %s is four times as long',
    (kit, id) => {
      for (const tune of [0, 12]) {
        const long = strike(kit, id, { length: 4, tune });
        for (const from of [0.02, 0.05, 0.08, 0.12, 0.2])
          // A loop would be 1. The metal of the recordings themselves reaches 0.47.
          expect(repeats(long, from), `${tune} at ${from}`).toBeLessThan(0.7);
      }
    },
  );

  it.each(hats)('of the %s keep the stroke of the %s', (kit, id) => {
    const plain = strike(kit, id);
    const start = Math.round(0.006 * RATE);
    for (const length of [0.5, 2, 4]) {
      const samples = strike(kit, id, { length });
      let both = 0;
      for (let i = 0; i < start; i++) both += samples[i] * plain[i];
      const alike = both / (start * rms(samples, 0, start) * rms(plain, 0, start));
      expect(alike, `length ${length}`).toBeGreaterThan(0.95);
    }
  });

  it('do not change the recording', () => {
    const plain = recordings.get('TR-909/OH')!;
    const before = plain.slice();
    strike('TR-909', 'OH', { tune: 3, length: 2, tone: 6 });
    expect(plain).toEqual(before);
    expect(() => reshape('TR-909', 'CY', plain, RATE, { length: 2 })).toThrow(RangeError);
  });
});

describe('noise hats of the Static', () => {
  const level = (samples: Float32Array, from: number, to: number) =>
    20 * Math.log10(between(samples, from, to));

  it.each([
    ['CH', 0.04],
    ['OH', 0.2],
  ] as const)('%s is cut after %s seconds and does not fade before', (id, time) => {
    for (const length of [0.5, 1, 3]) {
      const samples = strike('Static', id, { length });
      const end = time * length;
      const start = level(samples, 0.001, end / 4);
      expect(level(samples, (3 * end) / 4, end - 0.002)).toBeGreaterThan(start - 8);
      // Silent 1 ms later, and for as long as the fade that playback puts on the end of a sound
      expect(loudest(samples.subarray(Math.round((end + 0.001) * RATE)))).toBeLessThan(0.02);
      const whole = samples.length / RATE;
      expect(whole - Math.min(whole / 3, 0.025)).toBeGreaterThan(end - 0.0005);
    }
  });

  it('reaches down to 300 Hz, where the other machines are silent', () => {
    /** The level from 300 Hz to 1.2 kHz against that from 6 to 12 kHz, for each Hz */
    const body = (kit: Kit) => {
      const bins = Float32Array.from(spectrum(strike(kit, 'OH').subarray(0, 4096)));
      const energy = (from: number, to: number) =>
        rms(
          bins,
          Math.round((from / RATE) * 2 * bins.length),
          Math.round((to / RATE) * 2 * bins.length),
        );
      return 20 * Math.log10(energy(300, 1200) / energy(6000, 12_000));
    };
    expect(body('Static')).toBeGreaterThan(-4);
    for (const kit of ['CR-78', 'TR-606', 'Hex'] as const) expect(body(kit)).toBeLessThan(-20);
  });
});

describe('stroke of a recorded drum', () => {
  it.each([...recordings.keys()].filter((name) => !name.endsWith('H')))(
    'stays as loud when %s is tuned',
    (name) => {
      const [kit, id] = name.split('/') as [Kit, 'BD' | 'SD'];
      const plain = loudest(strike(kit, id));
      for (const tune of [-9, -7, -5, -3, -1, 1, 3, 5, 7, 9]) {
        const louder = 20 * Math.log10(loudest(strike(kit, id, { tune })) / plain);
        expect(louder, `tune ${tune}`).toBeLessThan(1.5);
        expect(louder, `tune ${tune}`).toBeGreaterThan(-4);
      }
    },
  );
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
    expect(drumControls('TR-909', 44)).toEqual(['tune', 'length', 'tone']);
    expect(drumControls('TR-909', 46)).toEqual(['tune', 'length', 'tone']);
    expect(drumControls('TR-909', 39)).toEqual([]);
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
