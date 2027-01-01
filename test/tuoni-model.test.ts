import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRIAL_KITS, voices } from '../client/drum-sounds.js';
import { renderDrum } from '../client/drum-synth/index.js';
import { dominant, soundingTime, spectrum } from '../client/drum-synth/spectrum.js';
import { OSCILLATORS, tuoniModel, TUONI_VOICES } from '../client/drum-synth/tuoni-model.js';
import { TUONI_APART, TUONI_TOP, TUONI_VALUES } from '../client/drum-synth/tuoni-model-values.js';
import { decodeWav } from '../tools/audio-file.js';
import {
  apart,
  BEATS,
  loudest,
  peakHeight,
  QUIET,
  SPANS,
  toneCurve,
  topCurve,
  TOPS,
  wantedOf,
} from '../tools/drum-fit.js';

const MODEL = 'tuoni-model';
const recorded = voices.filter(({ levels }) => levels['tr-808'] !== undefined);
const ids = recorded.map(({ id }) => id);
const recording = (id: string) => {
  const file = new URL(`../client/samples/808/${id}.wav`, import.meta.url);
  const { rate, channels } = decodeWav(readFileSync(file));
  return { rate, samples: channels[0] };
};
/** Decibels of a harmonic of a tone against the tone itself, between two times in seconds */
function overtone(samples: Float32Array, rate: number, from: number, to: number, harmonic: number) {
  const start = Math.round(from * rate);
  const size = Math.round((to - from) * rate);
  const frame = new Float32Array(65_536);
  for (let i = 0; i < size; i++)
    frame[i] = samples[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const levels = spectrum(frame);
  const bin = rate / frame.length;
  const peak = (hz: number) => {
    let top = 0;
    for (let k = Math.round((hz * 0.9) / bin); k <= Math.round((hz * 1.1) / bin); k++)
      top = Math.max(top, levels[k]);
    return top;
  };
  const tone = dominant(samples.subarray(start, start + size), rate, 30, 400);
  return 20 * Math.log10(peak(tone * harmonic) / peak(tone));
}

describe('model of Tuoni', () => {
  it('has the sounds of the recorded machine and is a kit on trial', () => {
    expect(Object.keys(tuoniModel).sort()).toEqual([...ids].sort());
    expect(Object.keys(TUONI_VOICES).sort()).toEqual([...ids].sort());
    expect(Object.keys(TUONI_VALUES).sort()).toEqual([...ids].sort());
    expect(voices.filter(({ levels }) => levels[MODEL] !== undefined)).toEqual(recorded);
    expect(TRIAL_KITS).toEqual([MODEL]);
  });

  it.each(ids)('keeps %s as close to its recording as its table says', (id) => {
    const { rate, samples } = recording(id);
    const { distance } = apart(tuoniModel[id](rate), wantedOf(samples, rate));
    // The table is what `npm run fit -- --write` measured, in tenths of a decibel
    expect(Math.abs(distance - TUONI_APART[id])).toBeLessThan(0.06);
    expect(TUONI_APART[id]).toBeLessThan(id === 'RS' ? 7.5 : 5);
  });

  it.each(ids)(
    'keeps the top of %s over time as close to its recording as its table says',
    (id) => {
      const { rate, samples } = recording(id);
      const { top } = apart(tuoniModel[id](rate), wantedOf(samples, rate));
      expect(Math.abs(top - TUONI_TOP[id])).toBeLessThan(0.06);
      expect(TUONI_TOP[id]).toBeLessThan(5);
    },
  );

  // The first fit put noise behind the toms and a conga that an ear found at once: 20 to 35 dB
  // more above 2 kHz than the recordings have, where the measure of the match hears nothing.
  it.each(['BD', 'LT', 'MT', 'HT', 'LC', 'MC', 'HC'])('leaves no hiss behind %s', (id) => {
    const { rate, samples } = recording(id);
    const spans = SPANS.length - 1;
    const model = topCurve(tuoniModel[id](rate), rate);
    const wanted = topCurve(samples, rate);
    TOPS.forEach((hz, top) => {
      if (hz < 2500) return;
      // From 20 ms on, when the click of the trigger is over
      for (let span = 2; span < spans; span++) {
        const at = top * spans + span;
        expect(model[at], `${id} above ${hz} Hz in span ${span}`).toBeLessThan(
          Math.max(QUIET, wanted[at]) + 6,
        );
      }
    });
  });

  it('pushes the kick less as it dies, so its overtones go before its tone', () => {
    const rate = 44_100;
    const kick = tuoniModel.BD(rate);
    for (const harmonic of [2, 3]) {
      const early = overtone(kick, rate, 0.01, 0.08, harmonic);
      const late = overtone(kick, rate, 0.25, 0.45, harmonic);
      expect(late, `harmonic ${harmonic}`).toBeLessThan(early - 6);
    }
    // The recording has the second overtone above the third: the wave leans to one side
    expect(overtone(kick, rate, 0.01, 0.08, 2)).toBeGreaterThan(
      overtone(kick, rate, 0.01, 0.08, 3),
    );
  });

  // The first two fits let both tones of the snare ring for 0.15 s, the upper one a semitone
  // low. In the recording the upper one is over in 0.07 s and the lower one rings for 0.19 s,
  // which the owner heard as the largest difference of the kit.
  it('rings each tone of the snare as long as the recording does', () => {
    const { rate, samples } = recording('SD');
    const tones = [172.1, 339];
    const beats = BEATS.length - 1;
    const model = toneCurve(tuoniModel.SD(rate), rate, tones);
    const wanted = toneCurve(samples, rate, tones);
    wanted.forEach((level, at) => {
      if (level < -50 && model[at] < -50) return;
      expect(
        Math.abs(model[at] - level),
        `tone ${tones[Math.floor(at / beats)]} Hz, beat ${at % beats}`,
      ).toBeLessThan(4);
    });
    // From 10 ms to 60 ms the upper tone falls by 30 dB and the lower one by less than 10
    expect(model[beats + 6] - model[beats + 2]).toBeLessThan(-30);
    expect(model[6] - model[2]).toBeGreaterThan(-10);
    // The upper tone is where the recording has it: the strongest line between 280 and 420 Hz
    const early = (sound: Float32Array) =>
      dominant(sound.subarray(Math.round(0.015 * rate), Math.round(0.05 * rate)), rate, 280, 420);
    expect(Math.abs(early(tuoniModel.SD(rate)) / early(samples) - 1)).toBeLessThan(0.012);
  });

  it('lets the top of the cymbal die before its middle, as in the recording', () => {
    const { rate, samples } = recording('CY');
    const spans = SPANS.length - 1;
    const fall = (curve: number[], top: number) => curve[top * spans + 6] - curve[top * spans + 2];
    const model = topCurve(tuoniModel.CY(rate), rate);
    const wanted = topCurve(samples, rate);
    // From the first 60 ms to what is left after a second: above 9 kHz it falls by 15 dB more
    // than above 1 kHz in the recording. The first fit had one level for the whole high band.
    expect(fall(wanted, 3)).toBeLessThan(fall(wanted, 0) - 12);
    expect(fall(model, 3)).toBeLessThan(fall(model, 0) - 8);
    expect(Math.abs(fall(model, 3) - fall(wanted, 3))).toBeLessThan(5);
  });

  it.each(ids)('lets %s peak as high above its level as the recording does', (id) => {
    const { rate, samples } = recording(id);
    // The first rim peaked 6 dB above the recorded one at the same level: a harder stroke
    expect(
      Math.abs(peakHeight(tuoniModel[id](rate), rate) - peakHeight(samples, rate)),
    ).toBeLessThan(3);
  });

  it.each(ids)('plays %s as loud as the recording at the level of each', (id) => {
    const { rate, samples } = recording(id);
    const { levels } = voices.find((voice) => voice.id === id)!;
    const model = levels[MODEL]! * loudest(tuoniModel[id](rate), rate);
    const wanted = levels['tr-808']! * loudest(samples, rate);
    expect(Math.abs(20 * Math.log10(model / wanted))).toBeLessThan(0.5);
  });

  it.each(['BD', 'SD', 'LT', 'MT', 'HT', 'LC', 'MC', 'HC', 'CL'])(
    'rings %s at the pitch of its recording',
    (id) => {
      const { rate, samples } = recording(id);
      const wanted = dominant(samples, rate, 30, 4000);
      // A fifth of a semitone. The search hears no pitch, so the fit pins it to the recording.
      expect(Math.abs(dominant(tuoniModel[id](rate), rate, 30, 4000) / wanted - 1)).toBeLessThan(
        0.012,
      );
    },
  );

  it('makes the cowbell from two of its six oscillators', () => {
    expect(OSCILLATORS).toHaveLength(6);
    expect([...OSCILLATORS].sort((a, b) => a - b)).toEqual([...OSCILLATORS]);
    const bell = tuoniModel.CB(48_000);
    expect(dominant(bell, 48_000, 500, 620)).toBeCloseTo(OSCILLATORS[3], 0);
    expect(dominant(bell, 48_000, 780, 838)).toBeCloseTo(OSCILLATORS[4], 0);
  });

  it('renders the same samples again, at any rate, from silence to silence', () => {
    for (const id of ids)
      for (const rate of [44_100, 48_000]) {
        const samples = tuoniModel[id](rate);
        expect(tuoniModel[id](rate), id).toEqual(samples);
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
