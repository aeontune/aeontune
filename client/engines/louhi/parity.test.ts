import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import { difference, file, hashes, INAUDIBLE, phrase } from '../parity.js';
import type { Passage } from '../parity.js';
import { Louhi } from './dsp.js';
import louhi from './engine.js';
import { LOUHI_INITIAL } from './params.js';
import { LOUHI_PROGRAMS } from './programs.js';
import { createLouhiWasm } from './wasm.js';

const apart = (passage: Passage) => difference((rate) => new Louhi(rate), createLouhiWasm, passage);

describe('Louhi in Rust', () => {
  it.each(LOUHI_PROGRAMS.map(({ id }) => id))(
    'plays %s as the signal model in TypeScript does',
    (program) => {
      const values = engineValues(louhi, { program, values: {} });
      for (const rate of [44_100, 48_000])
        for (const pitch of [36, 64]) {
          const { decibels, peak } = apart({ values, notes: phrase(pitch), seconds: 2.5, rate });
          expect(peak).toBeGreaterThan(0.01);
          expect(decibels).toBeLessThan(INAUDIBLE);
        }
    },
  );

  it('follows turned controls, more keys than it has, and cuts alike', () => {
    const turns: Record<string, number>[] = [
      { movement: 2, speed: 1, drive: 0.6, bar4: 1 },
      { movement: 1, depth: 1, cutoff: 0.4, resonance: 0.8, envMod: 0.5 },
      { mode: 1, slide: 0.6, percussion: 1, strike: 0.9 },
      { mode: 0, speed: 0, percussionMode: 1, hold: 0.2, click: 1, velocityStrike: 1 },
      { movement: 0, bar16: 0.05, velocityFilter: 1, volume: 1 },
    ];
    const notes = turns.flatMap((_, turn) =>
      Array.from({ length: 20 }, (_, key) => ({
        start: turn * 0.3 + key * 0.007,
        end: turn * 0.3 + 0.35,
        pitch: 30 + key * 4,
        velocity: 0.3 + key / 30,
        ...(key % 3 === 1 && { slideFrom: 26 + key * 4 }),
      })),
    );
    const before: Passage['before'] = (synth, time) => {
      const turn = Math.floor(time / 0.3);
      if (turns[turn]) synth.set(turns[turn]);
      if (time > 1.4 && time < 1.403) synth.silence();
    };
    const { decibels } = apart({ values: LOUHI_INITIAL, notes, seconds: 2, before });
    expect(decibels).toBeLessThan(INAUDIBLE);
  });

  it('turns nothing for a name that is no control', () => {
    const odd = { ...LOUHI_INITIAL, toString: 0, constructor: 0 } as Record<string, number>;
    const notes = phrase(40);
    const passage = { values: odd, notes, seconds: 1 };
    expect(apart(passage).decibels).toBeLessThan(INAUDIBLE);
  });

  it('gives the same bits as the build for this computer', () => {
    expect(hashes(createLouhiWasm, LOUHI_PROGRAMS)).toBe(
      file('native/crates/louhi/tests/hashes.txt'),
    );
  });
});
