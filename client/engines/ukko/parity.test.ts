import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import { difference, file, hashes, INAUDIBLE, phrase } from '../parity.js';
import type { Passage } from '../parity.js';
import { decodeBase64 } from '../wasm-synth.js';
import { Ukko } from './dsp.js';
import ukko from './engine.js';
import { INITIAL_VALUES } from './params.js';
import { UKKO_PROGRAMS } from './programs.js';
import { createUkko, note, RATE, render, useEngine } from './test-helpers.js';
import { createUkkoWasm } from './wasm.js';

const apart = (passage: Passage) =>
  difference((rate, bpm) => new Ukko(rate, bpm), createUkkoWasm, passage).decibels;

describe('Ukko in Rust', () => {
  it.each(UKKO_PROGRAMS.map(({ id, note: pitch }) => [id, pitch] as const))(
    'plays %s as the signal model in TypeScript does',
    (program, pitch) => {
      const values = engineValues(ukko, { program, values: {} });
      for (const rate of [44_100, 48_000])
        expect(apart({ values, notes: phrase(pitch), seconds: 2.5, rate })).toBeLessThan(INAUDIBLE);
    },
  );

  it('follows turned controls, chords and cuts alike', () => {
    const turns: Record<string, number>[] = [
      { spread: 1, dAmount: 0.6, dCurve: 2 },
      { fMode: 1, subLevel: 0.8, cutoff: 0.3 },
      { aTable: 7, bLevel: 0.9, bTable: 3, spaceMix: 0.6 },
      { dCurve: 4, fType: 2, spread: 0, noiseLevel: 0.5 },
      { fMode: 0, dAmount: 0, spaceMix: 0, l2Shape: 5 },
    ];
    const chords = turns.flatMap((_, turn) =>
      [0, 3, 7, 10].map((step) => note(turn * 0.3, turn * 0.3 + 0.4, 45 + step)),
    );
    const before: Passage['before'] = (synth, time) => {
      const turn = Math.floor(time / 0.3);
      if (turns[turn]) synth.set(turns[turn]);
      if (time > 1.4 && time < 1.4 + 128 / RATE) synth.silence();
    };
    const values = { ...INITIAL_VALUES, mode: 2, l1Cut: 0.4, aUni: 3, aLevel: 0.9 };
    expect(apart({ values, notes: chords, seconds: 2, before })).toBeLessThan(INAUDIBLE);
  });

  it('gives the same bits as the build for this computer', () => {
    expect(hashes(createUkkoWasm, UKKO_PROGRAMS)).toBe(file('native/crates/ukko/tests/hashes.txt'));
  });

  it('keeps players apart, also when the memory grows and after one is freed', () => {
    useEngine(createUkkoWasm);
    const notes = [note(0, 0.3)];
    const alone = render({}, notes, 0.4);
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    const first = createUkko(RATE, 120);
    first.set(INITIAL_VALUES);
    first.add(notes);
    const others = [];
    const heard: number[] = [];
    for (let i = 0; i < 0.4 * RATE; i += 128) {
      // Each player takes some hundred kilobytes.
      if (others.length < 60) others.push(createUkkoWasm(RATE, 90));
      else others[i % 60].free();
      first.render(left, right, i / RATE);
      heard.push(...left);
    }
    expect(heard).toEqual([...alone.left]);
    others[0].free();
    others[0].add(notes);
    others[0].render(left, right, 0);
    expect(left.every((x) => x === 0)).toBe(true);
    expect(others[0].finished).toBe(true);
  });

  it('reads base64 without the functions of a page', () => {
    for (const length of [0, 1, 2, 3, 4, 255]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + 200) % 256);
      expect(decodeBase64(Buffer.from(bytes).toString('base64'))).toEqual(bytes);
    }
  });
});
