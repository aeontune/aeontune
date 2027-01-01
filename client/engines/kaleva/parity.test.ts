import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRUM_SETTINGS } from '../../../shared/drum-shapes.js';
import type { DrumShape } from '../../../shared/drum-shapes.js';
import { decodeWav } from '../../../tools/audio-file.js';
import { drumControls } from '../../drum-sounds.js';
import { reshape } from '../../drum-synth/recorded.js';
import { file, INAUDIBLE } from '../parity.js';
import { KALEVA_SOUNDS } from './sounds.js';
import { loadKalevaWasm } from './wasm.js';

const recordings = new Map(
  KALEVA_SOUNDS.map(({ id }) => {
    const wav = new URL(`../../samples/909/${id}.wav`, import.meta.url);
    return [id, decodeWav(readFileSync(wav)).channels[0]] as const;
  }),
);

/** The sounds with controls, each control at its ends and some of them together */
const cases = KALEVA_SOUNDS.flatMap(({ id, pitches }) => {
  const controls = drumControls('tr-909', pitches[0]);
  const only = (shape: DrumShape) =>
    Object.fromEntries(Object.entries(shape).filter(([name]) => controls.some((c) => c === name)));
  const ends = controls.flatMap((name) =>
    [DRUM_SETTINGS[name].min, DRUM_SETTINGS[name].max].map((value) => ({ [name]: value })),
  );
  if (!controls.length) return [];
  return [
    ...ends,
    only({ tune: 3.3, length: 1.7, body: 4, fall: 0.6, tone: 5 }),
    only({ tune: -4, length: 0.6, body: -3, fall: 2.2, tone: -5 }),
    only({ tune: -12, length: 4, body: 12, fall: 4, tone: 12 }),
    only({ tune: 12, length: 0.25, body: -12, fall: 0.25, tone: -12 }),
  ].map((shape) => [id, shape] as const);
});

describe('Kaleva in Rust', () => {
  it('has every sound with controls in the comparison', () => {
    expect([...new Set(cases.map(([id]) => id))]).toEqual(['BD', 'SD', 'CH', 'OH']);
  });

  it.each(cases)('renders %s with %o as TypeScript does', (id, shape) => {
    for (const rate of [44_100, 48_000]) {
      // What TypeScript reads from a recording is kept with the array, whatever the rate.
      const samples = recordings.get(id)!.slice();
      const expected = reshape('tr-909', id, samples, rate, shape);
      const rendered = loadKalevaWasm().reshape(id, samples, rate, shape);
      expect(rendered).toHaveLength(expected.length);
      let most = 0;
      expected.forEach((x, i) => (most = Math.max(most, Math.abs(x - rendered[i]))));
      expect(20 * Math.log10(most)).toBeLessThan(INAUDIBLE);
      expect(rendered.every(Number.isFinite)).toBe(true);
    }
  });

  it('takes another recording of the same sound', () => {
    const kit = loadKalevaWasm();
    const shape = { tune: 3 };
    const [kick, snare] = ['BD', 'SD'].map((id) => recordings.get(id)!);
    const before = kit.reshape('BD', kick, 44_100, shape);
    const other = kit.reshape('BD', snare, 44_100, shape);
    expect(other).not.toEqual(before);
    expect(kit.reshape('BD', kick, 44_100, shape)).toEqual(before);
  });

  it('gives the same bits as the build for this computer', () => {
    // `SHAPES` of `native/crates/kaleva/tests/sound.rs`
    const shapes: DrumShape[] = [
      { tune: 5 },
      { tune: -7, length: 0.5, body: 6, fall: 2, tone: 4 },
      { tune: 3, length: 2.5, body: -4, fall: 0.5, tone: -6 },
      { body: 6, tone: 8 },
    ];
    const hashes = KALEVA_SOUNDS.flatMap(({ id }) =>
      shapes.map((shape, number) => {
        const samples = loadKalevaWasm().reshape(id, recordings.get(id)!, 44_100, shape);
        const bits = new Int32Array(samples.buffer);
        const hash = bits.reduce((value, x) => Math.imul(value ^ x, 0x01000193), 0x811c9dc5);
        return `${id} ${number} ${(hash >>> 0).toString(16).padStart(8, '0')}\n`;
      }),
    );
    expect(hashes.join('')).toBe(file('native/crates/kaleva/tests/hashes.txt'));
  });
});
