import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { voices } from '../client/drum-sounds.js';
import { Biquad } from '../client/drum-synth/dsp.js';
import { renderDrum } from '../client/drum-synth/index.js';
import { kaleva, KALEVA_VOICES } from '../client/drum-synth/kaleva.js';
import { KALEVA_APART, KALEVA_TOP, KALEVA_VALUES } from '../client/drum-synth/kaleva-values.js';
import { dominant, soundingTime, spectrum } from '../client/drum-synth/spectrum.js';
import { RECORDED_LEVELS } from '../client/spike/kaleva-levels.js';
import { decodeWav } from '../tools/audio-file.js';
import { apart, loudest, measure, peakHeight, toneCurve } from '../tools/drum-fit.js';
import { KALEVA_BOTTOM, KALEVA_TONES } from '../tools/fit-ranges.js';

const KIT = 'tr-909';
const RATE = 44_100;
const ids = voices.filter(({ levels }) => levels[KIT] !== undefined).map(({ id }) => id);
const recordings = new Map(
  ids.map((id) => {
    const file = new URL(`../client/samples/909/${id}.wav`, import.meta.url);
    const { rate, channels } = decodeWav(readFileSync(file));
    expect(rate).toBe(RATE);
    const bottom = KALEVA_BOTTOM[id] && Biquad.highpass(rate, KALEVA_BOTTOM[id]);
    return [id, bottom ? channels[0].map((value) => bottom.process(value)) : channels[0]] as const;
  }),
);
const measured = (id: string) =>
  measure(recordings.get(id)!, RATE, RECORDED_LEVELS[id], KALEVA_TONES[id]);

/**
 * How flat a spectrum is from 4 to 11 kHz between two seconds: near 0 for a few lines, and above a
 * half for noise. This tells a hiss from metal, which the measures of the fit do not.
 */
function flatness(samples: Float32Array, from: number, to: number) {
  const part = samples.subarray(Math.round(from * RATE), Math.round(to * RATE));
  const frame = new Float32Array(32_768);
  part.forEach((value, i) => {
    frame[i] = value * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / part.length));
  });
  const bins = spectrum(frame);
  const width = RATE / frame.length;
  const powers = bins.slice(Math.round(4000 / width), Math.round(11_000 / width));
  let logs = 0;
  let sum = 0;
  for (const value of powers) {
    logs += Math.log(value ** 2 + 1e-20);
    sum += value ** 2;
  }
  return Math.exp(logs / powers.length) / (sum / powers.length);
}

describe('Kaleva, fitted to the recordings of its machine', () => {
  it('has a model and a recorded level for each of its sounds', () => {
    for (const table of [kaleva, KALEVA_VOICES, KALEVA_VALUES, RECORDED_LEVELS])
      expect(Object.keys(table).sort()).toEqual([...ids].sort());
  });

  it.each(ids)('keeps %s as close to its recording as its table says', (id) => {
    const { distance, top } = apart(kaleva[id](RATE), measured(id).wanted);
    // The tables are what `npm run fit -- kaleva --write` measured, in tenths of a decibel
    expect(Math.abs(distance - KALEVA_APART[id])).toBeLessThan(0.06);
    expect(Math.abs(top - KALEVA_TOP[id])).toBeLessThan(0.06);
    expect(KALEVA_APART[id]).toBeLessThan(5);
    expect(KALEVA_TOP[id]).toBeLessThan(4);
  });

  it.each(ids)('plays %s as loud as the recording was, with a peak as high', (id) => {
    const { wanted, loudness } = measured(id);
    const samples = kaleva[id](RATE);
    const level = voices.find((voice) => voice.id === id)!.levels[KIT]!;
    expect(Math.abs(20 * Math.log10((level * loudest(samples, RATE)) / loudness))).toBeLessThan(
      0.5,
    );
    expect(Math.abs(peakHeight(samples, RATE) - wanted.peak)).toBeLessThan(3);
  });

  it('lets the kick fall as the recording does', () => {
    /** Milliseconds from the third time that the wave goes through zero to each later one */
    const crossings = (samples: Float32Array) => {
      const times: number[] = [];
      for (let i = 1; i < 0.15 * RATE; i++)
        if (samples[i - 1] < 0 !== samples[i] < 0) times.push((1000 * i) / RATE);
      return times.slice(3, 16).map((time) => time - times[2]);
    };
    // The halves of a wave of the recording are not as long as each other, by up to 2 ms
    const wanted = crossings(recordings.get('BD')!);
    crossings(kaleva.BD(RATE)).forEach((time, i) =>
      expect(Math.abs(time - wanted[i]), `half wave ${i}`).toBeLessThan(2.5),
    );
  });

  it.each([
    ['LT', 87.2, 59.6],
    ['MT', 109.6, 73.9],
    ['HT', 128.9, 87.2],
  ] as const)('rings both tones of %s where the recording has them', (id, high, low) => {
    const tail = (samples: Float32Array) => samples.subarray(0.28 * RATE, 0.42 * RATE);
    for (const hz of [high, low]) {
      const near = (samples: Float32Array) => dominant(tail(samples), RATE, hz * 0.88, hz * 1.12);
      expect(Math.abs(near(kaleva[id](RATE)) / near(recordings.get(id)!) - 1)).toBeLessThan(0.02);
    }
  });

  it('rings both tones of the snare and lets them die in the time of the recording', () => {
    const { tones, ringing } = measured('SD').wanted;
    const model = toneCurve(kaleva.SD(RATE), RATE, tones);
    const steps = ringing.length / tones.length;
    // From 20 to 150 ms. The first two hits of the phase differ, which is not measured here.
    for (let tone = 0; tone < tones.length; tone++)
      for (let step = 5; step < 9; step++)
        expect(
          Math.abs(model[tone * steps + step] - ringing[tone * steps + step]),
          `${tones[tone]} Hz in step ${step}`,
        ).toBeLessThan(8);
  });

  it.each([
    ['CH', 0.01, 0.05],
    ['OH', 0.02, 0.12],
    ['CY', 0.02, 0.12],
    ['CY', 0.1, 0.3],
    ['RD', 0.02, 0.12],
  ] as const)('makes %s as much of a hiss as the recording from %s s on', (id, from, to) => {
    const ratio = flatness(kaleva[id](RATE), from, to) / flatness(recordings.get(id)!, from, to);
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2);
  });

  it('follows the controls of the kick, the snare and the hats', () => {
    for (const id of ['BD', 'SD', 'CH', 'OH']) {
      const plain = soundingTime(renderDrum(KIT, id, RATE), RATE);
      const long = soundingTime(renderDrum(KIT, id, RATE, { length: 2 }), RATE);
      expect(long / plain, id).toBeGreaterThan(1.6);
      expect(long / plain, id).toBeLessThan(2.4);
    }
  });
});
