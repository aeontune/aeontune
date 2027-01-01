import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import { difference, file, hashes, INAUDIBLE, phrase } from '../parity.js';
import type { Passage } from '../parity.js';
import { C64 } from './dsp.js';
import c64 from './engine.js';
import { C64_INITIAL } from './params.js';
import { C64_PROGRAMS } from './programs.js';
import { WAVE_TABLES } from './tables.js';
import { createC64Wasm } from './wasm.js';

const apart = (passage: Passage) =>
  difference((rate, bpm) => new C64(rate, bpm), createC64Wasm, passage);

describe('Ahjo Kantele in Rust', () => {
  it.each(C64_PROGRAMS.map(({ id }) => id))(
    'plays %s as the signal model in TypeScript does',
    (program) => {
      const values = engineValues(c64, { program, values: {} });
      for (const rate of [44_100, 48_000])
        for (const pitch of [40, 64]) {
          const passage = { values, notes: phrase(pitch), seconds: 2.5, rate, bpm: 131 };
          const { decibels, peak } = apart(passage);
          expect(peak).toBeGreaterThan(0.01);
          expect(decibels).toBeLessThan(INAUDIBLE);
        }
    },
  );

  // Every wave, table, mode and both chips, which no program has all of
  it.each(Array.from({ length: 12 }, (_, set) => set))(
    'follows turned controls, chords and cuts alike, set %i',
    (set) => {
      const turns = Array.from({ length: 6 }, (_, turn): Record<string, number> => {
        const of = (n: number) => ({
          [`o${n}Wave`]: (turn * 4 + set + n) % 9,
          [`o${n}Tune`]: (turn - 2) * n,
          [`o${n}Fine`]: turn * 7 - 20,
          [`o${n}Pw`]: 0.2 + turn / 10,
          [`o${n}Sync`]: (turn + n + set) % 2,
          [`o${n}Ring`]: (turn + n) % 2,
          [`o${n}Filter`]: (turn + n) % 3 ? 1 : 0,
          [`o${n}Attack`]: (turn + n + set) % 6,
          [`o${n}Decay`]: 4 + turn,
          [`o${n}Sustain`]: (turn * 5 + set) % 16,
          [`o${n}Release`]: turn,
          [`o${n}Delay`]: n === 2 ? turn : 0,
        });
        return {
          ...of(1),
          ...of(2),
          ...of(3),
          filterMode: (turn * 3 + set) % 8,
          cutoff: 300 + turn * 300,
          resonance: turn * 3,
          keyTrack: 0.5,
          fEnv: 0.4 - turn / 6,
          fAttack: turn % 2 ? 0.3 : 0,
          vibDepth: 0.5,
          pwmDepth: turn / 6,
          lfoWave: (turn + set) % 4,
          lfoSync: (turn * 4 + set) % 9,
          lfoPitch: 0.2,
          lfoCutoff: 0.3,
          pitchEnv: turn * 6 - 12,
          pitchTarget: turn % 4,
          glide: turn / 6,
          table: (turn * 5 + set) % WAVE_TABLES.length,
          tableSpeed: 1 + (turn % 3),
          mode: (turn > 2 ? set + 3 : set) % 6,
          arpSpeed: 1 + (turn % 2),
          arpOctaves: 1 + (turn % 3),
          model: (turn >> 1) % 2,
          speed: (turn + set) % 4,
          hardRestart: (set >> 1) % 2,
          level: 6 - turn * 2,
        };
      });
      const notes = turns.flatMap((_, turn) =>
        Array.from({ length: 9 }, (_, key) => ({
          start: turn * 0.3 + Math.floor(key / 3) * 0.08,
          end: turn * 0.3 + 0.1 + key * 0.025,
          pitch: 36 + key * 5,
          velocity: 0.2 + key / 10,
          ...(key % 3 === 1 && { slideFrom: 31 + key * 5 }),
        })),
      );
      const before: Passage['before'] = (synth, time) => {
        const turn = Math.floor(time / 0.3);
        if (turns[turn]) synth.set(turns[turn]);
        if (time > 1.7 && time < 1.703) synth.silence();
      };
      const values = { ...C64_INITIAL, ...turns[0] };
      const { decibels, peak } = apart({ values, notes, seconds: 2.4, before });
      expect(peak).toBeGreaterThan(0.01);
      expect(decibels).toBeLessThan(INAUDIBLE);
    },
  );

  it('gives the same bits as the build for this computer', () => {
    expect(hashes(createC64Wasm, C64_PROGRAMS)).toBe(file('native/crates/c64/tests/hashes.txt'));
  });
});
