import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { triangle } from './dsp.js';
import type { VipunenNote, VipunenValues } from './dsp.js';
import { renderOffline } from './offline.js';
import { compressCurve } from './params.js';
import { PinkNoise } from './pink.js';
import { VIPUNEN_PROGRAMS } from './programs.js';

const RATE = 48_000;
const note = (
  start: number,
  end: number,
  word?: string,
  pitch = 45,
  velocity = 1,
): VipunenNote => ({
  start,
  end,
  pitch,
  velocity,
  ...(word !== undefined && { lyric: { word, part: 0 } }),
});
const decibels = (level: number) => 20 * Math.log10(Math.max(level, 1e-12));
const peak = (side: ArrayLike<number>) =>
  Array.from(side).reduce((top, x) => Math.max(top, Math.abs(x)), 0);
const rms = (side: Float32Array, from = 0, to = side.length / RATE) => {
  const part = side.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
};
/** The power in one bin of a Fourier transform over the whole signal */
function power(signal: ArrayLike<number>, bin: number) {
  let re = 0;
  let im = 0;
  for (let i = 0; i < signal.length; i++) {
    const phase = (2 * Math.PI * bin * i) / signal.length;
    re += signal[i] * Math.cos(phase);
    im -= signal[i] * Math.sin(phase);
  }
  return re * re + im * im;
}
const STEADY: VipunenValues = { detune: 0, vibrato: 0, spread: 0, noise: 0 };
const ALL: VipunenValues = { triangle: 0.8, pink: 0.6, compress: 0.7 };
const PHRASE = ['we', 'see', 'a', 'silver', 'boat', 'turning', 'in', 'the'].map((word, i) =>
  note(i * 0.3, i * 0.3 + 0.29, word, [50, 53, 57, 55][i % 4], [1, 0.6, 0.8, 0.5][i % 4]),
);

/** Checksums of renders in 16 bits, taken from version 0.1.90, before the carrier had a mixer */
const BEFORE: Record<string, string> = {
  'speaking-machine': 'f0800c8e31d2e326',
  'old-computer': '2a33189b16d0e5e7',
  'deep-machine': '3285ae85a0122ce7',
  'small-machine': '21609b8e6cc90833',
  'radio-voice': '501b559549874526',
  'machine-choir': '1a5f75f9d3b87e76',
  'glass-choir': '5749b5b19eea4741',
  whisper: '8497c6a8d03c4952',
  'slow-tongue': '2ffad8be528e44e6',
};

describe('Vipunen with the carrier mixer and the compressor at 0', () => {
  it.each(Object.keys(BEFORE))('renders %s as before they were added', (id) => {
    const { values } = VIPUNEN_PROGRAMS.find((program) => program.id === id)!;
    const notes = [
      note(0.0101, 0.4, 'silver', 50, 0.8),
      note(0.4, 0.8, 'stars', 53),
      note(0.8, 1.1, 'ship', 57),
      note(0.8, 1.1, undefined, 45),
    ];
    const { left, right } = renderOffline(values, notes, 1.5);
    const hash = createHash('sha256');
    for (const side of [left, right]) {
      hash.update(new Uint8Array(Int16Array.from(side, (x) => Math.round(x * 32767)).buffer));
    }
    expect(hash.digest('hex').slice(0, 16)).toBe(BEFORE[id]);
  });
});

describe('Vipunen triangle', () => {
  it('holds aliasing down on high notes', () => {
    const size = 2048;
    // Notes near C7 and C8, at a whole number of periods so that their harmonics are whole bins
    for (const [cycles, limit] of [
      [89, -50],
      [179, -44],
    ]) {
      const step = cycles / size;
      const alias = (wave: (phase: number) => number) => {
        const signal = Array.from({ length: size }, (_, i) => wave((i * step) % 1));
        let harmonic = 0;
        let other = 0;
        for (let bin = 1; bin < size / 2; bin++) {
          if (bin % cycles === 0) harmonic += power(signal, bin);
          else other += power(signal, bin);
        }
        return 10 * Math.log10(other / harmonic);
      };
      const rounded = alias((phase) => triangle(phase, step));
      expect(rounded).toBeLessThan(limit);
      expect(rounded).toBeLessThan(alias((phase) => 4 * Math.abs(phase - 0.5) - 1) - 10);
    }
  });

  it.each([0, 1])('adds the pitch of the note and does not cancel wave %i', (wave) => {
    const values = { ...STEADY, wave, level: -24 };
    const long = [note(0, 1, 'ah', 57)];
    const plain = renderOffline(values, long, 1).left;
    const mixed = renderOffline({ ...values, triangle: 1 }, long, 1).left;
    // 220 Hz is 11 periods in 2400 samples.
    const from = 24_000;
    const added = mixed.subarray(from, from + 2400).map((x, i) => x - plain[from + i]);
    // A triangle has the odd harmonics of its note. The vowel decides which is the strongest.
    let odd = 0;
    let all = 0;
    for (let bin = 1; bin <= 600; bin++) {
      const strength = power(added, bin);
      all += strength;
      if (bin % 22 === 11) odd += strength;
    }
    expect(odd / all).toBeGreaterThan(0.99);
    expect(rms(mixed, 0.4, 0.9)).toBeGreaterThan(rms(plain, 0.4, 0.9) * 1.2);
  });

  it('leaves room for the bands that carry the words', () => {
    const word = [note(0, 0.8, 'ah', 45)];
    const above = (triangleAt: number) => {
      const { left } = renderOffline({ ...STEADY, triangle: triangleAt }, word, 0.8);
      // Five periods of 100 Hz or so: 2400 samples have a bin for every 20 Hz.
      const part = left.subarray(24_000, 26_400);
      let low = 0;
      let speech = 0;
      for (let bin = 5; bin < 150; bin++) {
        if (bin * 20 < 350) low += power(part, bin);
        else speech += power(part, bin);
      }
      return 10 * Math.log10(speech / (low + speech));
    };
    expect(above(1)).toBeGreaterThan(above(0) - 3);
  });

  it('follows the octave, and is replaced by noise in a whisper as the notes are', () => {
    const long = [note(0, 1, 'ah', 45)];
    const values = { ...STEADY, octave: 1, level: -24 };
    const plain = renderOffline(values, long, 1).left;
    const mixed = renderOffline({ ...values, triangle: 1 }, long, 1).left;
    const added = mixed.subarray(24_000, 26_400).map((x, i) => x - plain[24_000 + i]);
    expect(power(added, 11)).toBeGreaterThan(power(added, 5) * 100);
    const whisper = renderOffline({ ...STEADY, noise: 1 }, long, 1).left;
    expect(renderOffline({ ...STEADY, noise: 1, triangle: 1 }, long, 1).left).toEqual(whisper);
  });
});

describe('Vipunen pink noise', () => {
  it.each([44_100, 48_000, 96_000])('falls by 3 dB for each octave at %i Hz', (rate) => {
    const noise = new PinkNoise(rate);
    const size = 2048;
    const centres = [125, 250, 500, 1000, 2000, 4000, 8000];
    const sums = centres.map(() => 0);
    const rounds = 60;
    for (let round = 0; round < rounds; round++) {
      const signal = Float64Array.from(
        { length: size },
        (_, i) => noise.next() * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)),
      );
      centres.forEach((hz, index) => {
        // Bins over half an octave, each weighed by its frequency: pink noise then is level.
        for (let part = -2; part <= 2; part++) {
          const bin = ((hz * size) / rate) * 2 ** (part / 8);
          sums[index] += power(signal, bin) * bin;
        }
      });
    }
    const levels = sums.map((sum) => 10 * Math.log10(sum));
    const middle = levels.reduce((sum, level) => sum + level, 0) / levels.length;
    const x = centres.map((_, index) => index - 3);
    const slope = x.reduce((sum, at, i) => sum + at * levels[i], 0) / 28;
    expect(Math.abs(slope)).toBeLessThan(0.4);
    for (const level of levels) expect(Math.abs(level - middle)).toBeLessThan(2);
  });

  it('sounds only while a note does, and leaves the notes as they are', () => {
    const { left, synth } = renderOffline({ pink: 1 }, [note(0.1, 0.5, 'ah')], 1.6);
    expect(peak(left.subarray(0, 0.1 * RATE))).toBe(0);
    expect(peak(left.subarray(1.4 * RATE))).toBe(0);
    expect(synth.finished).toBe(true);
    // Where the notes stay as they are, what pink noise adds does not depend on them.
    const long = [note(0, 0.8, 'ah')];
    const added = (values: VipunenValues) => {
      const without = renderOffline({ ...STEADY, level: -24, ...values }, long, 0.8).left;
      const mixed = renderOffline({ ...STEADY, level: -24, ...values, pink: 1 }, long, 0.8).left;
      return mixed.map((x, i) => Math.atanh(x) - Math.atanh(without[i]));
    };
    const overSaw = added({ wave: 0 });
    const overPulse = added({ wave: 1 });
    expect(rms(overSaw)).toBeGreaterThan(1e-3);
    expect(peak(overSaw.map((x, i) => x - overPulse[i]))).toBeLessThan(1e-6);
  });
});

describe('Vipunen compressor', () => {
  it('has a curve that is flat at 0 and four to one at full', () => {
    for (const level of [-60, -30, -12, 0]) expect(compressCurve(0, level)).toBeCloseTo(0);
    expect(compressCurve(1, -20) - compressCurve(1, -16)).toBeCloseTo(3);
    // The reference keeps its level, and everything quieter comes up.
    expect(compressCurve(0.6, -12)).toBeCloseTo(0);
    expect(compressCurve(0.6, -30)).toBeGreaterThan(0);
    expect(compressCurve(1, -100)).toBeCloseTo(18);
  });

  it('lowers the ratio of peak to RMS on a sung phrase and evens out its syllables', () => {
    const measure = (compress: number) => {
      const { left } = renderOffline({ compress }, PHRASE, 2.6);
      const syllables = PHRASE.map(({ start }) => decibels(rms(left, start + 0.08, start + 0.25)));
      return {
        crest: decibels(peak(left) / rms(left, 0, 2.4)),
        range: Math.max(...syllables) - Math.min(...syllables),
        peak: peak(left),
      };
    };
    const [off, half, full] = [0, 0.5, 1].map(measure);
    expect(half.crest).toBeLessThan(off.crest - 1);
    expect(full.crest).toBeLessThan(off.crest - 3);
    expect(full.range).toBeLessThan(off.range - 5);
    expect(full.peak).toBeLessThan(0.5);
  });

  it('keeps the closure of a stop between two syllables', () => {
    const word = [note(0, 0.5, 'at', 50), note(0.5, 1, 'ta', 50)];
    const { left } = renderOffline({ compress: 1 }, word, 1.1);
    let closure = Infinity;
    for (let from = 0.3; from < 0.6; from += 0.005) {
      closure = Math.min(closure, rms(left, from, from + 0.01));
    }
    expect(decibels(rms(left, 0.15, 0.3) / closure)).toBeGreaterThan(18);
  });
});

describe('Vipunen with every new control turned up', () => {
  it('renders the same every time, in blocks of any size, and ends in silence', () => {
    const values = { ...STEADY, ...ALL };
    const notes = [note(0.0101, 0.5, 'seven', 50), note(0.5003, 1, 'stars', 53)];
    const first = renderOffline(values, notes, 2);
    expect(renderOffline(values, notes, 2).left).toEqual(first.left);
    const odd = renderOffline(values, notes, 2, { block: 37 });
    let apart = 0;
    for (let i = 0; i < first.left.length; i++) {
      apart = Math.max(apart, Math.abs(odd.left[i] - first.left[i]));
    }
    expect(apart).toBeLessThan(1e-6);
    expect(peak(first.left.subarray(1.8 * RATE))).toBe(0);
    expect(first.synth.finished).toBe(true);
  });

  it('stays below full scale with a chord, in the new programs too', () => {
    const chord = [45, 52, 57, 60].map((pitch) => note(0, 1.2, 'silver stars', pitch));
    const added = VIPUNEN_PROGRAMS.filter(({ id }) => !(id in BEFORE));
    expect(added.map(({ id }) => id)).toEqual([
      'announcer',
      'clear-lead',
      'warm-lead',
      'high-lead',
      'silk-voice',
      'velvet-voice',
      'breath-voice',
      'night-voice',
      'air-choir',
      'silk-choir',
      'house-lead',
      'house-chord',
      'chrome-voice',
      'satin-voice',
    ]);
    for (const values of [{ triangle: 1, pink: 1, compress: 1 }, ...added.map((p) => p.values)]) {
      const { left, right } = renderOffline(values, chord, 1.6);
      expect(peak(left)).toBeLessThan(1);
      expect(peak(right)).toBeLessThan(1);
      expect(peak(left)).toBeGreaterThan(0.1);
    }
  });

  it('has no click when a control is turned while a note sounds', () => {
    const steps = (turn: boolean) => {
      const { left } = renderOffline(STEADY, [note(0, 1, 'ah')], 1, {
        before: (synth, seconds) => {
          if (turn && seconds >= 0.5) synth.set(ALL);
        },
      });
      let step = 0;
      for (let i = 0.49 * RATE; i < 0.52 * RATE; i++) {
        step = Math.max(step, Math.abs(left[i + 1] - left[i]));
      }
      return step;
    };
    expect(steps(true)).toBeLessThan(steps(false) * 2.5);
  });
});
