import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import { difference, file, hashes, INAUDIBLE, phrase } from '../parity.js';
import type { Passage } from '../parity.js';
import { Ilmarinen } from './dsp.js';
import ilmarinen from './engine.js';
import { ILMARINEN_INITIAL } from './params.js';
import { ILMARINEN_PROGRAMS } from './programs.js';
import { createIlmarinenWasm } from './wasm.js';

const apart = (passage: Passage) =>
  difference((rate, bpm) => new Ilmarinen(rate, bpm), createIlmarinenWasm, passage);

describe('Ilmarinen in Rust', () => {
  it.each(ILMARINEN_PROGRAMS.map(({ id }) => id))(
    'plays %s as the signal model in TypeScript does',
    (program) => {
      const values = engineValues(ilmarinen, { program, values: {} });
      for (const rate of [44_100, 48_000])
        for (const pitch of [40, 64]) {
          const passage = { values, notes: phrase(pitch), seconds: 2.5, rate, bpm: 131 };
          const { decibels, peak } = apart(passage);
          expect(peak).toBeGreaterThan(0.01);
          expect(decibels).toBeLessThan(INAUDIBLE);
        }
    },
  );

  // Every chord, mute and place of an effect, slides, strums and scrapes of the pick
  it.each([0, 1, 2, 3, 4])('follows turned controls, chords and cuts alike, set %i', (set) => {
    const turns = Array.from({ length: 6 }, (_, turn): Record<string, number> => ({
      voices: (turn + set) % 2,
      chord: (turn + set) % 5,
      muteMode: (turn * 2 + set) % 5,
      muteTone: turn / 5,
      sustain: turn === 4 ? 1 : turn / 6,
      damp: 1 - turn / 6,
      glide: turn / 6,
      pick: 1 - turn / 8,
      pickTone: turn / 5,
      pickPosition: turn / 5,
      tight: turn / 6,
      drive: 1 - turn / 6,
      tone: turn / 5,
      cabinet: 1 - turn / 7,
      flanger: (turn + set) % 3,
      flangerRate: 0.9,
      wah: (turn * 2 + set) % 3,
      wahSweep: 0.5,
      width: turn === 1 ? 0 : 0.2 * turn,
      detune: turn / 5,
      loose: turn / 5,
      velocity: 0.7,
    }));
    const notes = turns.flatMap((_, turn) => [
      ...Array.from({ length: 8 }, (_, key) => ({
        start: turn * 0.3 + (key >> 1) * 0.05,
        end: turn * 0.3 + 0.1 + key * 0.03,
        pitch: 34 + key * 7,
        velocity: 0.2 + key / 9,
        ...(key % 3 === 1 && { slideFrom: 30 + key * 7 }),
      })),
      { start: turn * 0.3 + 0.22, end: turn * 0.3 + 0.29, pitch: 20 + turn, velocity: 0.9 },
    ]);
    const before: Passage['before'] = (synth, time) => {
      const turn = Math.floor(time / 0.3);
      if (turns[turn]) synth.set(turns[turn]);
      if (time > 1.7 && time < 1.703) synth.silence();
    };
    const values = { ...ILMARINEN_INITIAL, ...turns[0] };
    expect(apart({ values, notes, seconds: 2.4, before }).decibels).toBeLessThan(INAUDIBLE);
  });

  it('gives the same bits as the build for this computer', () => {
    expect(hashes(createIlmarinenWasm, ILMARINEN_PROGRAMS)).toBe(
      file('native/crates/ilmarinen/tests/hashes.txt'),
    );
  });
});
