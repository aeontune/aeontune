/**
 * Compares the signal model of an instrument in TypeScript with the one in Rust, for the
 * `parity.test.ts` of each instrument. Runs in Node.
 */
import { readFileSync } from 'node:fs';
import type { EngineProgram } from './engine.js';
import { portable } from './portable.js';
import type { Synth, SynthNote, WasmSynth } from './wasm-synth.js';

/** A difference that nobody hears. The versions agree far better, so this is already a fault. */
export const INAUDIBLE = -100;

export const file = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

export interface Passage<Note = SynthNote> {
  values: Readonly<Record<string, number>>;
  notes: readonly Note[];
  seconds: number;
  rate?: number;
  bpm?: number;
  /** Called before each block, to turn controls or cut notes */
  before?: (synth: Synth<Note>, time: number) => void;
}

export function play<Note = SynthNote>(
  create: (rate: number, bpm: number) => Synth<Note>,
  { values, notes, seconds, rate = 48_000, bpm = 120, before }: Passage<Note>,
) {
  const synth = create(rate, bpm);
  synth.set(values);
  synth.add(notes);
  const length = Math.ceil((seconds * rate) / 128) * 128;
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i += 128) {
    before?.(synth, i / rate);
    synth.render(left.subarray(i, i + 128), right.subarray(i, i + 128), i / rate);
  }
  synth.free?.();
  return { left, right };
}

/** The loudest difference between two versions in dBFS, and the peak of the first one */
export function difference<Note = SynthNote>(
  one: (rate: number, bpm: number) => Synth<Note>,
  other: (rate: number, bpm: number) => Synth<Note>,
  passage: Passage<Note>,
) {
  const [a, b] = [play(one, passage), play(other, passage)];
  let most = 0;
  let peak = 0;
  for (const side of ['left', 'right'] as const)
    a[side].forEach((x, i) => {
      // A sample that is not a number would pass every comparison.
      const apart = Math.abs(x - b[side][i]);
      most = Number.isNaN(apart) ? Infinity : Math.max(most, apart);
      peak = Math.max(peak, Math.abs(x));
    });
  return { decibels: 20 * Math.log10(most), peak };
}

/** Three notes around a pitch: one that the next glides from, and one after a rest */
export const phrase = (pitch: number): SynthNote[] => [
  { start: 0, end: 0.55, pitch, velocity: 0.8, beat: 5.3 },
  { start: 0.5, end: 1, pitch: pitch + 3, velocity: 0.5, slideFrom: pitch, beat: 6.3 },
  { start: 1.1, end: 1.7, pitch: pitch - 2, velocity: 1, beat: 7.5 },
];

/** What `plays_as_webassembly_does` of `native/crates/testing` writes, from WebAssembly */
export function hashes(
  create: (rate: number, bpm: number) => WasmSynth,
  programs: readonly EngineProgram[],
) {
  const bits = new Int32Array(1);
  const floats = new Float32Array(bits.buffer);
  const notes = [
    { start: 0, end: 0.55, pitch: 45, velocity: 0.8, beat: 5 },
    { start: 0.5, end: 1, pitch: 48, velocity: 0.5, slideFrom: 45, beat: 6 },
  ];
  return programs
    .map(({ id, values }) => {
      const synth = create(48_000, 120);
      // As the programs are in Rust
      for (const [control, value] of Object.entries(values)) synth.turn(control, portable(value));
      synth.add(notes);
      const left = new Float32Array(128);
      const right = new Float32Array(128);
      let hash = 0x811c9dc5;
      for (let block = 0; block < Math.floor((1.5 * 48_000) / 128); block++) {
        synth.render(left, right, (block * 128) / 48_000);
        for (let i = 0; i < 128; i++)
          for (const x of [left[i], right[i]]) {
            floats[0] = x;
            hash = Math.imul(hash ^ bits[0], 0x01000193);
          }
      }
      synth.free();
      return `${id} ${(hash >>> 0).toString(16).padStart(8, '0')}\n`;
    })
    .join('');
}
