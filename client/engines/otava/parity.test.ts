import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import { difference, file, hashes, INAUDIBLE, phrase } from '../parity.js';
import type { Passage } from '../parity.js';
import { Otava } from './dsp.js';
import otava from './engine.js';
import { OTAVA_INITIAL } from './params.js';
import { OTAVA_PROGRAMS } from './programs.js';
import { createOtavaWasm } from './wasm.js';

const apart = (passage: Passage) =>
  difference((rate, bpm) => new Otava(rate, bpm), createOtavaWasm, passage);

describe('Otava in Rust', () => {
  it.each(OTAVA_PROGRAMS.map(({ id }) => id))(
    'plays %s as the signal model in TypeScript does',
    (program) => {
      const values = engineValues(otava, { program, values: {} });
      for (const rate of [44_100, 48_000])
        for (const pitch of [36, 64]) {
          const passage = { values, notes: phrase(pitch), seconds: 2.5, rate, bpm: 131 };
          const { decibels, peak } = apart(passage);
          expect(peak).toBeGreaterThan(0.01);
          expect(decibels).toBeLessThan(INAUDIBLE);
        }
    },
  );

  // Every wave, modulation, filter and LFO, which no program has all of
  it.each([0, 1, 2, 3, 4])('follows turned controls, chords and cuts alike, set %i', (set) => {
    const turns = Array.from({ length: 6 }, (_, turn): Record<string, number> => ({
      osc1Wave: (turn + set) % 5,
      osc2Wave: turn % 3,
      osc2Mod: (turn + set) % 3,
      filterType: (turn * 3 + set) % 4,
      lfoWave: (turn + 2 * set) % 5,
      lfoSync: (turn * 4 + set) % 9,
      voiceMode: turn === 3 ? 1 + (set % 2) : 0,
      balance: 0.5,
      sub: turn / 6,
      pulseWidth: 0.2 + turn / 10,
      osc2Semi: turn * 4.3 - 8,
      detune: turn / 5,
      resonance: 1 - turn / 6,
      lfoPitch: 0.2,
      lfoFilter: 0.4,
      lfoAmp: 0.5,
      lfoPw: 0.6,
      chorus: turn / 5,
      delayMix: 0.4,
      delayTime: turn % 5,
      velCutoff: 0.8,
    }));
    const notes = turns.flatMap((_, turn) =>
      Array.from({ length: 10 }, (_, key) => ({
        start: turn * 0.3 + key * 0.011,
        end: turn * 0.3 + 0.3 + key * 0.005,
        pitch: 33 + key * 5,
        velocity: 0.2 + key / 13,
        ...(key % 3 === 1 && { slideFrom: 28 + key * 5 }),
      })),
    );
    const before: Passage['before'] = (synth, time) => {
      const turn = Math.floor(time / 0.3);
      if (turns[turn]) synth.set(turns[turn]);
      if (time > 1.7 && time < 1.703) synth.silence();
    };
    const values = { ...OTAVA_INITIAL, ...turns[0] };
    expect(apart({ values, notes, seconds: 2.4, before }).decibels).toBeLessThan(INAUDIBLE);
  });

  it('gives the same bits as the build for this computer', () => {
    expect(hashes(createOtavaWasm, OTAVA_PROGRAMS)).toBe(
      file('native/crates/otava/tests/hashes.txt'),
    );
  });
});
