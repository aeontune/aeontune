import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRIAL_KITS, voices } from '../client/drum-sounds.js';
import { renderDrum } from '../client/drum-synth/index.js';
import { dominant, rms, soundingTime } from '../client/drum-synth/spectrum.js';
import { OSCILLATORS, tr808, TR808_VOICES } from '../client/drum-synth/tr808.js';
import { TR808_APART, TR808_VALUES } from '../client/drum-synth/tr808-values.js';
import { decodeWav } from '../tools/audio-file.js';
import { apart, wantedOf } from '../tools/drum-fit.js';

const MODEL = 'TR-808M';
const recorded = voices.filter(({ levels }) => levels['TR-808'] !== undefined);
const ids = recorded.map(({ id }) => id);
const recording = (id: string) => {
  const file = new URL(`../client/samples/808/${id}.wav`, import.meta.url);
  const { rate, channels } = decodeWav(readFileSync(file));
  return { rate, samples: channels[0] };
};
/** The level of the loudest 50 ms of a sound */
function loudest(samples: Float32Array, rate: number) {
  const size = Math.round(0.05 * rate);
  let top = 0;
  for (let from = 0; from + size <= samples.length; from += Math.round(size / 10))
    top = Math.max(top, rms(samples, from, from + size));
  return top || rms(samples);
}

describe('model of the TR-808', () => {
  it('has the sounds of the recorded machine and is a kit on trial', () => {
    expect(Object.keys(tr808).sort()).toEqual([...ids].sort());
    expect(Object.keys(TR808_VOICES).sort()).toEqual([...ids].sort());
    expect(Object.keys(TR808_VALUES).sort()).toEqual([...ids].sort());
    expect(voices.filter(({ levels }) => levels[MODEL] !== undefined)).toEqual(recorded);
    expect(TRIAL_KITS).toEqual([MODEL]);
  });

  it.each(ids)('keeps %s as close to its recording as its table says', (id) => {
    const { rate, samples } = recording(id);
    const { distance } = apart(tr808[id](rate), wantedOf(samples, rate));
    // The table is what `npm run fit -- --write` measured, in tenths of a decibel
    expect(Math.abs(distance - TR808_APART[id])).toBeLessThan(0.06);
    expect(TR808_APART[id]).toBeLessThan(id === 'RS' ? 7.5 : 5);
  });

  it.each(ids)('plays %s as loud as the recording at the level of each', (id) => {
    const { rate, samples } = recording(id);
    const { levels } = voices.find((voice) => voice.id === id)!;
    const model = levels[MODEL]! * loudest(tr808[id](rate), rate);
    const wanted = levels['TR-808']! * loudest(samples, rate);
    expect(Math.abs(20 * Math.log10(model / wanted))).toBeLessThan(0.5);
  });

  it.each(['BD', 'LT', 'MT', 'HT', 'LC', 'MC', 'HC', 'CL'])(
    'rings %s at the pitch of its recording',
    (id) => {
      const { rate, samples } = recording(id);
      const wanted = dominant(samples, rate, 30, 4000);
      expect(Math.abs(dominant(tr808[id](rate), rate, 30, 4000) / wanted - 1)).toBeLessThan(0.04);
    },
  );

  it('makes the cowbell from two of its six oscillators', () => {
    expect(OSCILLATORS).toHaveLength(6);
    expect([...OSCILLATORS].sort((a, b) => a - b)).toEqual([...OSCILLATORS]);
    const bell = tr808.CB(48_000);
    expect(dominant(bell, 48_000, 500, 620)).toBeCloseTo(OSCILLATORS[3], 0);
    expect(dominant(bell, 48_000, 780, 838)).toBeCloseTo(OSCILLATORS[4], 0);
  });

  it('renders the same samples again, at any rate, from silence to silence', () => {
    for (const id of ids)
      for (const rate of [44_100, 48_000]) {
        const samples = tr808[id](rate);
        expect(tr808[id](rate), id).toEqual(samples);
        expect(samples.every(Number.isFinite), id).toBe(true);
        expect(Math.abs(samples[0]), id).toBe(0);
        expect(Math.abs(samples.at(-1)!), id).toBeLessThan(1e-3);
      }
  });

  it('follows the controls of the kick, the snare and the hats', () => {
    const rate = 44_100;
    const kick = dominant(renderDrum(MODEL, 'BD', rate), rate, 30, 400);
    expect(dominant(renderDrum(MODEL, 'BD', rate, { tune: 12 }), rate, 30, 400) / kick).toBeCloseTo(
      2,
      1,
    );
    for (const id of ['BD', 'SD', 'CH', 'OH']) {
      const plain = soundingTime(renderDrum(MODEL, id, rate), rate);
      const long = soundingTime(renderDrum(MODEL, id, rate, { length: 2 }), rate);
      expect(long / plain, id).toBeGreaterThan(1.6);
      expect(long / plain, id).toBeLessThan(2.4);
    }
  });
});
