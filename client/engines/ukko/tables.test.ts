import { describe, expect, it } from 'vitest';
import {
  BASE_HARMONICS,
  HARMONIC_LIMIT,
  LEVELS,
  levelFor,
  SIZES,
  TABLE_NAMES,
  TABLE_SCALE,
  wavetables,
} from './tables.js';
import { decibels, hertz, inharmonic, maxStep, note, render, rms } from './test-helpers.js';

const tables = wavetables();
/** One cycle of a frame on a level, from -1 to 1 */
const cycle = (table: number, frame: number, level = 0) => {
  const size = SIZES[level];
  const start = tables[table].offsets[level] + frame * (size + 1);
  return Array.from(tables[table].data.subarray(start, start + size), (x) => x / TABLE_SCALE);
};
const level = (samples: number[]) =>
  Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);

describe('Ukko wavetables', () => {
  it('offers ten named tables that are computed once', () => {
    expect(tables.map(({ name }) => name)).toEqual([...TABLE_NAMES]);
    expect(tables.length).toBeGreaterThanOrEqual(8);
    expect(wavetables()).toBe(tables);
    const bytes = tables.reduce((sum, { data }) => sum + data.byteLength, 0);
    expect(bytes).toBeLessThan(4 * 1024 * 1024);
  });

  it('keeps every frame free of DC, inside full scale and at one loudness', () => {
    tables.forEach((table, t) => {
      for (let frame = 0; frame < table.frames; frame++) {
        const samples = cycle(t, frame);
        const mean = samples.reduce((sum, x) => sum + x, 0) / samples.length;
        expect(Math.abs(mean), `${table.name} ${frame}`).toBeLessThan(2e-4);
        expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(1);
        // The level is 0.5 unless the peak would pass full scale.
        expect(level(samples)).toBeLessThan(0.501);
        expect(level(samples), `${table.name} ${frame}`).toBeGreaterThan(0.12);
      }
    });
  });

  it('closes every cycle and repeats the last frame for interpolation', () => {
    for (const table of tables) {
      for (let mip = 0; mip < LEVELS; mip++) {
        const stride = SIZES[mip] + 1;
        const start = table.offsets[mip];
        for (let frame = 0; frame <= table.frames; frame++) {
          expect(table.data[start + frame * stride + SIZES[mip]]).toBe(
            table.data[start + frame * stride],
          );
        }
        const last = start + (table.frames - 1) * stride;
        expect(table.data.subarray(last + stride, last + 2 * stride)).toEqual(
          table.data.subarray(last, last + stride),
        );
      }
    }
  });

  it('makes distinct frames within a table and distinct tables', () => {
    const distance = (a: number[], b: number[]) => level(a.map((x, i) => x - b[i]));
    tables.forEach((table, t) => {
      expect(distance(cycle(t, 0), cycle(t, table.frames - 1)), table.name).toBeGreaterThan(0.1);
      for (let other = t + 1; other < tables.length; other++) {
        const frame = (index: number) => cycle(index, Math.floor(tables[index].frames / 2));
        expect(distance(frame(t), frame(other)), `${table.name} ${other}`).toBeGreaterThan(0.1);
      }
    });
  });

  it('starts the Basic table with a sine and ends it with a square', () => {
    const sine = cycle(0, 0);
    const amplitude = Math.SQRT1_2;
    sine.forEach((x, n) =>
      expect(x).toBeCloseTo(amplitude * Math.sin((2 * Math.PI * n) / sine.length), 3),
    );
    const square = cycle(0, 3);
    expect(square[512] * square[1536]).toBeLessThan(0);
    expect(Math.abs(square[512])).toBeCloseTo(Math.abs(square[1536]), 3);
  });

  it('halves the harmonics from level to level', () => {
    // The last level of a saw is a sine.
    const top = cycle(0, 2, LEVELS - 1);
    const peak = Math.max(...top);
    top.forEach((x, n) => expect(x).toBeCloseTo(peak * Math.sin((2 * Math.PI * n) / 512), 3));
    expect(BASE_HARMONICS >> (LEVELS - 1)).toBe(1);
  });

  it('picks the level whose highest harmonic stays under the limit', () => {
    for (const hz of [20, 55, 110, 440, 1000, 2093, 4186, 12_000]) {
      for (const rate of [44_100, 48_000, 96_000]) {
        const mip = levelFor(hz / rate);
        const harmonics = BASE_HARMONICS >> mip;
        if (mip < LEVELS - 1) expect(harmonics * hz).toBeLessThanOrEqual(HARMONIC_LIMIT * rate);
        if (mip > 0) expect(2 * harmonics * hz).toBeGreaterThan(HARMONIC_LIMIT * rate);
      }
    }
  });
});

describe('Ukko oscillator', () => {
  const PITCHES = [31, 43, 55, 67, 79, 91, 100, 108];
  it.each(TABLE_NAMES.map((name, index) => [name, index] as const))(
    'plays the %s table without aliasing up to the highest notes',
    (_, aTable) => {
      for (const rate of [48_000, 44_100]) {
        for (const pitch of PITCHES) {
          for (const aPos of [0, 0.37, 0.75, 1]) {
            const { left } = render({ aTable, aPos }, [note(0, 2, pitch)], 0.8, { rate });
            expect(rms(left, 0.3, 0.8, rate), `silent at ${pitch}`).toBeGreaterThan(0.01);
            // Nothing but harmonics of the note under 15 kHz
            expect(
              decibels(inharmonic(left, hertz(pitch), 15_000, rate)),
              `${rate} Hz, note ${pitch}, position ${aPos}`,
            ).toBeLessThan(-58);
          }
        }
      }
    },
  );

  it('morphs between frames without a step', () => {
    // The first frames of the Fold table are smooth waves, so a step would stand out.
    const fold = TABLE_NAMES.indexOf('Fold');
    const still = (aPos: number) =>
      maxStep(render({ aTable: fold, aPos }, [note(0, 2, 36)], 1).left, 0.2, 1);
    const natural = Math.max(still(0), still(0.1), still(0.2));
    // Sweep over three frame borders and back, ten times a second.
    const swept = render(
      { aTable: fold, aPos: 0.1, l1Shape: 0, l1Rate: 0.795, l1Pos: 0.1 },
      [note(0, 2, 36)],
      1,
    ).left;
    expect(maxStep(swept, 0.2, 1)).toBeLessThan(1.3 * natural);
    // A sample-and-hold jumps between frames. The position still moves smoothly.
    const jumped = render(
      { aTable: fold, aPos: 0.1, l1Shape: 5, l1Rate: 0.9, l1Pos: 0.1 },
      [note(0, 2, 36)],
      1,
    ).left;
    expect(maxStep(jumped, 0.2, 1)).toBeLessThan(1.5 * natural);
  });

  it('rests on the first and the last frame', () => {
    tables.forEach((table, aTable) => {
      for (const aPos of [0, 1]) {
        const { left } = render({ aTable, aPos }, [note(0, 2, 45)], 0.5);
        expect(rms(left, 0.2, 0.5), `${table.name} ${aPos}`).toBeGreaterThan(0.02);
      }
    });
  });
});
