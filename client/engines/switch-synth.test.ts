import { describe, expect, it } from 'vitest';
import { engineValues } from './engine.js';
import { Otava } from './otava/dsp.js';
import { createOtavaWasm } from './otava/wasm.js';
import { SwitchSynth } from './switch-synth.js';
import { Ukko } from './ukko/dsp.js';
import ukko from './ukko/engine.js';
import { maxStep, note, RATE, rms } from './ukko/test-helpers.js';
import { createUkkoWasm } from './ukko/wasm.js';
import type { Synth } from './wasm-synth.js';

const BLOCK = 128;

/** Renders the program with changes of the version, each after the block that holds its time */
function play(
  program: string,
  notes: ReturnType<typeof note>[],
  seconds: number,
  changes: Record<string, 'wasm' | 'ts'> = {},
) {
  const made: Synth[] = [];
  const synth = new SwitchSynth(
    (model) => {
      const next = model === 'wasm' ? createUkkoWasm(RATE) : new Ukko(RATE);
      made.push(next);
      return next;
    },
    'wasm',
    RATE,
  );
  synth.set(engineValues(ukko, { program, values: {} }));
  synth.add(notes);
  const audio = new Float32Array(Math.ceil((seconds * RATE) / BLOCK) * BLOCK);
  const right = new Float32Array(BLOCK);
  const waiting = Object.entries(changes);
  for (let i = 0; i < audio.length; i += BLOCK) {
    while (waiting.length && Number(waiting[0][0]) <= i / RATE) synth.use(waiting.shift()![1]);
    synth.render(audio.subarray(i, i + BLOCK), right, i / RATE);
  }
  return { audio, synth, made };
}

describe('An instrument that changes its signal model', () => {
  const notes = [0, 1, 2, 3].map((beat) => note(0.1 + beat / 2, 0.4 + beat / 2, 45));

  it('plays every note once when it changes between and inside notes', () => {
    const plain = play('sync-lead', notes, 2.5).audio;
    const { audio } = play('sync-lead', notes, 2.5, { 0.3: 'ts', 1: 'wasm', 1.2: 'ts' });
    for (const { start, end } of notes)
      expect(rms(audio, start, end) / rms(plain, start, end)).toBeCloseTo(1, 1);
  });

  it('lets a sounding note end without a click', () => {
    const held = [note(0.1, 1.5, 45)];
    const plain = play('sync-lead', held, 2).audio;
    const { audio } = play('sync-lead', held, 2, { 0.7: 'ts' });
    expect(maxStep(audio)).toBeLessThanOrEqual(maxStep(plain) * 1.001);
    expect(rms(audio, 0.8, 1.4)).toBeCloseTo(rms(plain, 0.8, 1.4), 4);
  });

  it('gives the controls that were turned to the other version', () => {
    const { synth, made } = play('sync-lead', [], 0.1);
    synth.turn('volume', -36);
    synth.use('ts');
    expect(made).toHaveLength(2);
    synth.add([note(0.2, 0.5)]);
    const left = new Float32Array(BLOCK);
    let loudest = 0;
    for (let i = 38; i < 180; i++) {
      synth.render(left, new Float32Array(BLOCK), (i * BLOCK) / RATE);
      loudest = Math.max(loudest, ...left.map(Math.abs));
    }
    // The program is about 30 dB louder than this.
    expect(loudest).toBeGreaterThan(0);
    expect(loudest).toBeLessThan(0.05);
  });

  it('forgets and cuts notes in both versions, and finishes', () => {
    const { synth } = play('sync-lead', [note(0.1, 9), note(5, 6)], 0.5, { 0.3: 'ts' });
    expect(synth.finished).toBe(false);
    synth.silence();
    const [left, right] = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    for (let i = 0; i < 2000 && !synth.finished; i++)
      synth.render(left, right, 0.5 + (i * BLOCK) / RATE);
    expect(synth.finished).toBe(true);
  });

  it('gives the new end of a sounding note to the version that plays it', () => {
    const held = { start: 0.1, end: 9, pitch: 57, velocity: 1 };
    const synth = new SwitchSynth(
      (model) => (model === 'wasm' ? createOtavaWasm(RATE) : new Otava(RATE)),
      'wasm',
      RATE,
    );
    synth.add([held]);
    const [left, right] = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const loudest = (from: number, to: number) => {
      let most = 0;
      for (let i = Math.round((from * RATE) / BLOCK); i < (to * RATE) / BLOCK; i++) {
        synth.render(left, right, (i * BLOCK) / RATE);
        most = Math.max(most, ...left.map(Math.abs));
      }
      return most;
    };
    expect(loudest(0, 1)).toBeGreaterThan(0.01);
    synth.use('ts');
    synth.add([{ ...held, end: 1.5 }]);
    expect(loudest(1, 1.5)).toBeGreaterThan(0.01);
    loudest(1.5, 4);
    expect(loudest(4, 5)).toBe(0);
    expect(synth.finished).toBe(true);
  });
});
