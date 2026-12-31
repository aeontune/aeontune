import { describe, expect, it } from 'vitest';
import type { VipunenNote, VipunenValues } from './dsp.js';
import { LowCut } from './lowcut.js';
import { renderOffline } from './offline.js';
import { lowCutHz, VIPUNEN_INITIAL } from './params.js';
import { VIPUNEN_PROGRAMS } from './programs.js';

const RATE = 48_000;
const note = (start: number, end: number, word?: string, pitch = 45): VipunenNote => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...(word !== undefined && { lyric: { word, part: 0 } }),
});
const decibels = (level: number) => 20 * Math.log10(Math.max(level, 1e-12));
const peak = (side: ArrayLike<number>) =>
  Array.from(side).reduce((top, x) => Math.max(top, Math.abs(x)), 0);
/** The level of one frequency over a part of a signal, which holds whole periods of it */
function level(signal: ArrayLike<number>, hz: number, from: number, to: number) {
  let re = 0;
  let im = 0;
  for (let i = from; i < to; i++) {
    const phase = (2 * Math.PI * hz * i) / RATE;
    re += signal[i] * Math.cos(phase);
    im -= signal[i] * Math.sin(phase);
  }
  return (2 * Math.hypot(re, im)) / (to - from);
}
/** The level of the sound between two frequencies, in steps of 10 Hz over a tenth of a second */
function band(signal: ArrayLike<number>, low: number, high: number, from = 0.4) {
  let power = 0;
  const start = Math.round(from * RATE);
  for (let hz = low; hz <= high; hz += 10) power += level(signal, hz, start, start + 4800) ** 2;
  return Math.sqrt(power);
}
const STEADY: VipunenValues = { detune: 0, vibrato: 0, spread: 0, noise: 0 };

describe('Vipunen low cut filter', () => {
  it('cuts 24 dB for each octave under its frequency and leaves the rest', () => {
    const through = (hz: number, cut: number) => {
      const filter = new LowCut(RATE);
      filter.tune(cut);
      const left = Float64Array.from({ length: RATE }, (_, i) =>
        Math.sin((2 * Math.PI * hz * i) / RATE),
      );
      const right = left.map((x) => -x);
      filter.run(left, right, RATE);
      expect(right.every((x, i) => x === -left[i])).toBe(true);
      return decibels(level(left, hz, RATE / 2, RATE));
    };
    expect(through(250, 250)).toBeCloseTo(-3, 0);
    expect(through(125, 250)).toBeCloseTo(-24, 0);
    expect(through(62.5, 250)).toBeCloseTo(-48, 0);
    expect(through(500, 250)).toBeGreaterThan(-0.1);
    expect(through(4000, 250)).toBeCloseTo(0, 2);
    expect(through(100, 800)).toBeLessThan(-70);
  });

  it('is the same in one run and in pieces, and starts from rest after a reset', () => {
    const noise = Float64Array.from({ length: 4000 }, (_, i) => Math.sin(i * i * 0.001));
    const whole = new LowCut(RATE);
    whole.tune(300);
    const left = noise.slice();
    const right = noise.slice();
    whole.run(left, right, left.length);
    const pieces = new LowCut(RATE);
    pieces.tune(300);
    const other = noise.slice();
    for (let at = 0; at < other.length; at += 37) {
      const part = other.subarray(at, at + 37);
      pieces.run(part, part.slice(), part.length);
    }
    expect(other).toEqual(left);
    pieces.reset();
    const again = noise.slice();
    pieces.run(again, again.slice(), again.length);
    expect(again).toEqual(left);
  });
});

describe('Vipunen Low cut control', () => {
  it('goes from 50 Hz to 800 Hz', () => {
    expect(lowCutHz(0)).toBeCloseTo(50);
    expect(lowCutHz(0.5)).toBeCloseTo(200);
    expect(lowCutHz(1)).toBeCloseTo(800);
    expect(VIPUNEN_INITIAL.lowcut).toBe(0);
  });

  it('takes the fundamental of a low note away and keeps the consonants and the treble', () => {
    // A2 is 110 Hz, and the control at 0.58 cuts under 250 Hz.
    const long = [note(0, 1, 'ah', 45)];
    const full = renderOffline(STEADY, long, 1.2).left;
    const thin = renderOffline({ ...STEADY, lowcut: 0.58 }, long, 1.2).left;
    const low = decibels(band(thin, 100, 120)) - decibels(band(full, 100, 120));
    expect(low).toBeLessThan(-24);
    expect(low).toBeGreaterThan(-34);
    const high = decibels(band(thin, 1000, 3000)) - decibels(band(full, 1000, 3000));
    expect(Math.abs(high)).toBeLessThan(0.5);
  });

  it('cuts the dry voice as well', () => {
    const long = [note(0, 1, 'ah', 45)];
    const values = { ...STEADY, speech: 1 };
    const full = renderOffline(values, long, 1.2).left;
    const thin = renderOffline({ ...values, lowcut: 1 }, long, 1.2).left;
    expect(decibels(band(thin, 100, 120)) - decibels(band(full, 100, 120))).toBeLessThan(-40);
  });

  it('renders the same in blocks of any size and ends in exact silence', () => {
    const notes = [note(0.0101, 0.5, 'seven', 50), note(0.5003, 1, 'robots', 53)];
    const values = { ...STEADY, lowcut: 0.6 };
    const even = renderOffline(values, notes, 2.5);
    const odd = renderOffline(values, notes, 2.5, { block: 37 });
    for (let i = 0; i < even.left.length; i += 97) {
      expect(odd.left[i]).toBeCloseTo(even.left[i], 6);
    }
    expect(peak(even.left.subarray(2.2 * RATE))).toBe(0);
    expect(even.synth.finished).toBe(true);
  });

  it('has no click when it is turned on or off while a note sounds', () => {
    const steps = (before: number, after: number) => {
      const { left } = renderOffline({ ...STEADY, lowcut: before }, [note(0, 1, 'ah')], 1, {
        before: (synth, seconds) => {
          if (seconds >= 0.5) synth.set({ lowcut: after });
        },
      });
      let step = 0;
      for (let i = 0.49 * RATE; i < 0.6 * RATE; i++) {
        step = Math.max(step, Math.abs(left[i + 1] - left[i]));
      }
      return step;
    };
    const steady = Math.max(steps(0, 0), steps(0.6, 0.6));
    expect(steps(0, 0.6)).toBeLessThan(steady * 1.5);
    expect(steps(0.6, 0)).toBeLessThan(steady * 1.5);
  });
});

describe('Vipunen Announcer', () => {
  const { values } = VIPUNEN_PROGRAMS.find(({ id }) => id === 'announcer')!;

  it('is a thin voice: little under 150 Hz and a peak like the other programs', () => {
    // C3 is 130.8 Hz, where the voice of the reference speaks.
    const spoken = [note(0, 1.4, 'maximum velocity', 48)];
    const { left } = renderOffline(values, spoken, 1.8);
    expect(decibels(peak(left))).toBeGreaterThan(-17);
    expect(decibels(peak(left))).toBeLessThan(-8);
    const plain = renderOffline({ ...values, lowcut: 0 }, spoken, 1.8).left;
    const share = (side: Float32Array) =>
      decibels(band(side, 80, 150, 0.3)) - decibels(band(side, 150, 8000, 0.3));
    expect(share(left)).toBeLessThan(-20);
    expect(share(left)).toBeLessThan(share(plain) - 15);
  });
});
