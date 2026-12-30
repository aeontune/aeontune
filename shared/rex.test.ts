import { describe, expect, it } from 'vitest';
import { aiffFile, encodeDwop, rcyApp, rexApp, rx2File } from './rex-fixture.js';
import { decodeDwop, isRex, parseRex } from './rex.js';
import { LOOP_PPQ } from './sampler.js';
import { seededRandom } from './seeded-random.js';

const random = seededRandom(5);
/** A decaying tone with noise, silence and full-scale jumps, which reach every order and step */
const sound = (frames: number, full = 32_767) =>
  Array.from({ length: frames }, (_, frame) => {
    if (frame % 1000 > 900) return 0;
    if (frame % 977 === 0) return frame % 2 ? full : -full - 1;
    const tone = Math.sin(frame / (5 + (frame % 3000) / 100)) * Math.exp(-(frame % 1000) / 300);
    return Math.round((tone * 0.7 + (random() - 0.5) * 0.02) * full) + 0;
  });
const whole = (channel: Float32Array, scale: number) => Array.from(channel, (x) => x * scale);

describe('the sound of REX2 files', () => {
  it('decodes the first words of the format description', () => {
    // Silence is one bit for a zero prefix and five for the rest: 1 00000 ... in groups of six.
    const data = Uint8Array.from([0x82, 0x08, 0x20, 0x82]);
    expect(whole(decodeDwop(data, 5, 1, 16)[0], 1)).toEqual([0, 0, 0, 0, 0]);
  });

  it('decodes mono and stereo without loss, in 16 and 24 bits', () => {
    const left = sound(6000);
    const right = sound(6000);
    expect(whole(decodeDwop(encodeDwop([left]), 6000, 1, 16)[0], 2 ** 15)).toEqual(left);
    const stereo = decodeDwop(encodeDwop([left, right]), 6000, 2, 16);
    expect(whole(stereo[0], 2 ** 15)).toEqual(left);
    expect(whole(stereo[1], 2 ** 15)).toEqual(right);
    const fine = sound(6000, 2 ** 20);
    expect(whole(decodeDwop(encodeDwop([fine]), 6000, 1, 24)[0], 2 ** 23)).toEqual(fine);
  });

  it('reports sound that ends early', () => {
    const data = encodeDwop([sound(2000)]);
    expect(() => decodeDwop(data.subarray(0, 400), 2000, 1, 16)).toThrow('damaged');
  });
});

describe('REX2 files', () => {
  const channels = [sound(4000)];
  const slices = [
    { start: 0, frames: 1000 },
    { start: 1000, frames: 1000 },
    { start: 2000, frames: 2000 },
  ];

  it('reads the loop with its slices and their musical places', () => {
    const loop = parseRex(rx2File({ channels, slices, sampleRate: 48_000 }));
    expect(loop).toMatchObject({ sampleRate: 48_000, start: 0, frames: 4000, dropped: 0 });
    expect(loop.lengthTicks).toBe(4 * LOOP_PPQ);
    expect(loop.slices).toEqual([
      { start: 0, frames: 1000, tick: 0 },
      { start: 1000, frames: 1000, tick: LOOP_PPQ },
      { start: 2000, frames: 2000, tick: 2 * LOOP_PPQ },
    ]);
    expect(whole(loop.channels[0], 2 ** 15)).toEqual(channels[0]);
  });

  it('counts the length in the meter of the file', () => {
    const length = (options: object) =>
      parseRex(rx2File({ channels, slices, ...options })).lengthTicks / LOOP_PPQ;
    expect(length({ meter: [7, 8] })).toBe(3.5);
    expect(length({ bars: 2, beats: 1, meter: [3, 4] })).toBe(7);
  });

  it('starts at the loop point and gives the part before the first boundary a slice', () => {
    const loop = parseRex(rx2File({ channels, slices, loop: [500, 3500] }));
    expect(loop).toMatchObject({ start: 500, frames: 3000 });
    expect(loop.slices.map(({ start, frames }) => [start, frames])).toEqual([
      [500, 500],
      [1000, 1000],
      [2000, 1500],
    ]);
    const late = parseRex(rx2File({ channels, slices: slices.slice(1) }));
    expect(late.slices[0]).toEqual({ start: 0, frames: 1000, tick: 0 });
  });

  it('uses the weak boundaries that the sensitivity of the file shows', () => {
    const marks = [
      ...slices,
      { start: 1500, frames: 1, points: 0x5000 },
      { start: 2500, frames: 1, points: 0x1000 },
      { start: 3000, frames: 1, points: 0, flags: 2 },
    ];
    const starts = (sensitivity: number) =>
      parseRex(rx2File({ channels, slices: marks, sensitivity })).slices.map(({ start }) => start);
    expect(starts(0)).toEqual([0, 1000, 2000, 3000]);
    expect(starts(50)).toEqual([0, 1000, 1500, 2000, 3000]);
    expect(starts(99)).toEqual([0, 1000, 1500, 2000, 2500, 3000]);
  });

  it('keeps gated slices short and muted slices silent', () => {
    const gated = slices.map((slice) => ({ ...slice, frames: 300, flags: 0 }));
    gated[1].flags = 1;
    const loop = parseRex(rx2File({ channels, slices: gated, gate: 60 }));
    expect(loop.slices.map(({ frames }) => frames)).toEqual([300, 300, 300]);
    expect(loop.slices.map(({ level }) => level)).toEqual([undefined, 0, undefined]);
  });

  it('applies the gain of the file without going over full scale', () => {
    const quiet = [channels[0].map((sample) => Math.round(sample / 4))];
    const peak = (gain: number) =>
      parseRex(rx2File({ channels: quiet, slices, gain })).channels[0].reduce(
        (top, x) => Math.max(top, Math.abs(x)),
        0,
      );
    expect(peak(600)).toBeCloseTo(0.125, 3);
    expect(peak(12_000)).toBeCloseTo(1, 6);
  });

  it('keeps as many slices as there are keys', () => {
    const many = Array.from({ length: 100 }, (_, index) => ({ start: index * 40, frames: 40 }));
    const loop = parseRex(rx2File({ channels, slices: many }));
    expect(loop.slices).toHaveLength(92);
    expect(loop.dropped).toBe(8);
  });

  it('rejects files that are damaged, cut or too long', () => {
    const file = rx2File({ channels, slices });
    for (const length of [0, 11, 40, 200, file.length - 100])
      expect(() => parseRex(file.subarray(0, length)), String(length)).toThrow();
    expect(() => parseRex(Uint8Array.from({ length: 64 }, () => 7))).toThrow('not a REX file');
    const newer = file.slice();
    newer[25] = 4;
    expect(() => parseRex(newer)).toThrow('newer');
    expect(() => parseRex(rx2File({ channels, slices, bars: 40 }))).toThrow('16 bars');
    // Any changed byte gives a loop or an error, and never hangs or another kind of failure.
    for (let at = 0; at < 400; at += 3) {
      const broken = file.slice();
      broken[at] ^= 0xff;
      try {
        expect(parseRex(broken).slices.length).toBeGreaterThan(0);
      } catch (error) {
        expect(String(error), String(at)).toMatch(/REX|Loops/);
      }
    }
  });
});

describe('older files of ReCycle', () => {
  const samples = sound(4000);

  it('reads the slices of a .rex file at their own places', () => {
    const file = aiffFile(
      samples,
      rexApp(3840, [
        [0, 900, 0],
        [1024, 900, 960],
        [2048, 1900, 1900],
      ]),
    );
    expect(isRex(file)).toBe(true);
    const loop = parseRex(file);
    expect(loop.sampleRate).toBe(44_100);
    expect(loop.lengthTicks).toBe(4 * LOOP_PPQ);
    expect(loop.slices).toEqual([
      { start: 0, frames: 900, tick: 0 },
      { start: 1024, frames: 900, tick: LOOP_PPQ },
      { start: 2048, frames: 1900, tick: 1900 * 16 },
    ]);
    expect(whole(loop.channels[0], 2 ** 15)).toEqual(samples);
  });

  it('reads the slices of a .rcy file between its loop markers', () => {
    const app = rcyApp(1, 500, [
      { start: 100, points: 0x7fff },
      { start: 1100, points: 0x6000 },
      { start: 1600, points: 0x1000 },
      { start: 2100, points: 0, flags: 0x82 },
      { start: 3900, points: 0x7fff },
    ]);
    const loop = parseRex(aiffFile(samples, app, { 'Loop start': 100, 'Loop end': 3300 }));
    expect(loop).toMatchObject({ start: 100, frames: 3200, lengthTicks: 4 * LOOP_PPQ });
    expect(loop.slices).toEqual([
      { start: 100, frames: 1000, tick: 0 },
      { start: 1100, frames: 1000, tick: (4 * LOOP_PPQ * 1000) / 3200 },
      { start: 2100, frames: 1200, tick: (4 * LOOP_PPQ * 2000) / 3200, level: 0 },
    ]);
  });

  it('rejects AIFF files without slices and files without a length', () => {
    expect(() => parseRex(aiffFile(samples, []))).toThrow('no slices');
    const app = rcyApp(0, 500, [{ start: 0, points: 0x7fff }]);
    expect(() => parseRex(aiffFile(samples, app))).toThrow('no loop length');
  });
});
