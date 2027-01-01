import { describe, expect, it } from 'vitest';
import { Hiisi } from '../../hiisi.js';
import type { HiisiNote } from '../../hiisi.js';
import type { Tb303Settings } from '../../../shared/tb303-settings.js';
import { difference, file, hashes, INAUDIBLE } from '../parity.js';
import type { Passage } from '../parity.js';
import { WasmSynth } from '../wasm-synth.js';
import { HIISI_PROGRAMS, hiisiValues } from './params.js';
import { createHiisiWasm, loadHiisiWasm, PLACES } from './wasm.js';

const apart = (passage: Passage<HiisiNote>) =>
  difference((rate) => new Hiisi(rate), createHiisiWasm, passage);

/** Two bars of sixteenths with every kind of step: accents in a row, slides, rests and levels */
const line: HiisiNote[] = Array.from({ length: 32 }, (_, step) => ({
  start: step / 8,
  end: step / 8 + (step % 4 === 1 ? 0.125 : 0.07),
  pitch: 31 + ((step * 7) % 24),
  accent: step % 8 > 4,
  slide: step % 4 === 2,
  level: step % 5 === 4 ? 0.6 : 1,
})).filter((_, step) => step % 11 !== 10);

describe('Hiisi in Rust', () => {
  const waves = ['saw', 'square'] as const;
  const panels = waves.flatMap((wave): Partial<Tb303Settings>[] => [
    { wave },
    { wave, cutoff: 0.1, resonance: 1, envMod: 1, decay: 0, accent: 1 },
    { wave, cutoff: 0.9, resonance: 0, envMod: 0, decay: 1, accent: 0, tuning: -1 },
    { wave, cutoff: 0.5, resonance: 0.9, envMod: 0.3, decay: 0.7, accent: 1, tuning: 0.37 },
  ]);

  it.each(panels)('plays a line with %o as the signal model in TypeScript does', (panel) => {
    for (const rate of [44_100, 48_000, 96_000]) {
      const passage = { values: hiisiValues(panel), notes: line, seconds: 4.3, rate };
      const { decibels, peak } = apart(passage);
      expect(peak).toBeGreaterThan(0.01);
      expect(decibels).toBeLessThan(INAUDIBLE);
    }
  });

  it('follows turned controls and cuts alike', () => {
    const before: Passage<HiisiNote>['before'] = (synth, time) => {
      const place = time / 4;
      synth.set({ cutoff: place, resonance: 1 - place, envMod: (time * 3) % 1, decay: place });
      if (time > 1 && time < 1.003) synth.set({ wave: 1, tuning: 0.5, accent: 0.2 });
      if (time > 2.45 && time < 2.453) synth.silence();
      if (time > 2.45 && time < 2.453) synth.add(line.filter(({ start }) => start > 2.6));
      if (time > 3.5 && time < 3.503) synth.clear();
    };
    const { decibels, peak } = apart({ values: {}, notes: line, seconds: 4.3, before });
    expect(peak).toBeGreaterThan(0.01);
    expect(decibels).toBeLessThan(INAUDIBLE);
  });

  it('gives the same bits as the build for this computer', () => {
    const create = (rate: number, bpm: number) => new WasmSynth(loadHiisiWasm(), PLACES, rate, bpm);
    expect(hashes(create, HIISI_PROGRAMS)).toBe(file('native/crates/hiisi/tests/hashes.txt'));
  });
});
