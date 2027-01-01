import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INSTRUMENTS } from '../../../tools/instrument-spec.js';
import { engineValues } from '../engine.js';
import { decodeBase64 } from '../wasm-synth.js';
import { Ukko } from './dsp.js';
import ukko from './engine.js';
import { UKKO_PROGRAMS } from './programs.js';
import { createUkko, decibels, note, RATE, render, useEngine } from './test-helpers.js';
import { createUkkoWasm } from './wasm.js';

const file = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

/** The loudest difference between the signal models in TypeScript and in Rust, in dBFS */
function difference(...[values, notes, seconds, options]: Parameters<typeof render>) {
  useEngine((rate, bpm) => new Ukko(rate, bpm));
  const before = render(values, notes, seconds, options);
  useEngine(createUkkoWasm);
  const after = render(values, notes, seconds, options);
  let most = 0;
  for (const side of ['left', 'right'] as const)
    before[side].forEach((x, i) => (most = Math.max(most, Math.abs(x - after[side][i]))));
  return decibels(most);
}

describe('Ukko in Rust', () => {
  it.each(INSTRUMENTS)('has the controls and programs of $id in the studio', (instrument) => {
    // After a change of them run `npm run build:native`.
    expect(file(instrument.specFile)).toBe(instrument.spec());
  });

  it.each(UKKO_PROGRAMS.map(({ id, note: pitch }) => [id, pitch] as const))(
    'plays %s as the signal model in TypeScript does',
    (program, pitch) => {
      const values = engineValues(ukko, { program, values: {} });
      const notes = [
        note(0, 0.55, pitch, { velocity: 0.8, beat: 5.3 }),
        note(0.5, 1, pitch + 3, { velocity: 0.5, slideFrom: pitch, beat: 6.3 }),
        note(1.1, 1.7, pitch - 2, { beat: 7.5 }),
      ];
      for (const rate of [44_100, 48_000])
        expect(difference(values, notes, 2.5, { rate })).toBeLessThan(-100);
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
    const before: NonNullable<Parameters<typeof render>[3]>['before'] = (synth, time) => {
      const turn = Math.floor(time / 0.3);
      if (turns[turn]) synth.set(turns[turn]);
      if (time > 1.4 && time < 1.4 + 128 / RATE) synth.silence();
    };
    const values = { mode: 2, l1Cut: 0.4, aUni: 3, aLevel: 0.9 };
    expect(difference(values, chords, 2, { before })).toBeLessThan(-100);
  });

  it('gives the same bits as the build for this computer', () => {
    const floats = new Float32Array(1);
    const bits = new Int32Array(floats.buffer);
    const hashes = UKKO_PROGRAMS.map(({ id, values }) => {
      const synth = createUkkoWasm(RATE, 120);
      synth.set(values);
      synth.add([
        note(0, 0.55, 45, { velocity: 0.8, beat: 5 }),
        note(0.5, 1, 48, { velocity: 0.5, slideFrom: 45, beat: 6 }),
      ]);
      const left = new Float32Array(128);
      const right = new Float32Array(128);
      let hash = 0x811c9dc5;
      for (let block = 0; block < Math.floor((1.5 * RATE) / 128); block++) {
        synth.render(left, right, (block * 128) / RATE);
        for (let i = 0; i < 128; i++)
          for (const x of [left[i], right[i]]) {
            floats[0] = x;
            hash = Math.imul(hash ^ bits[0], 0x01000193);
          }
      }
      synth.free();
      return `${id} ${(hash >>> 0).toString(16).padStart(8, '0')}\n`;
    });
    expect(hashes.join('')).toBe(file('native/crates/ukko/tests/hashes.txt'));
  });

  it('keeps players apart, also when the memory grows and after one is freed', () => {
    useEngine(createUkkoWasm);
    const notes = [note(0, 0.3)];
    const alone = render({}, notes, 0.4);
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    const first = createUkko(RATE, 120);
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
