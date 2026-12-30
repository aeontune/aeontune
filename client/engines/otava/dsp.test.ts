import { describe, expect, it } from 'vitest';
import { MAX_VOICES } from './dsp.js';
import type { OtavaNote, OtavaValues } from './dsp.js';
import { renderOffline } from './offline.js';
import type { OfflineOptions } from './offline.js';
import {
  cutoffPosition,
  decayPosition,
  attackPosition,
  detuneCents,
  lfoPosition,
} from './params.js';

const RATE = 48_000;
const note = (start: number, end: number, pitch = 69, extra: Partial<OtavaNote> = {}) => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...extra,
});
const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const decibels = (ratio: number) => 10 * Math.log10(ratio);

/** One plain oscillator through an open filter at a steady level, without effects */
const PLAIN: OtavaValues = {
  osc1Wave: 1,
  cutoff: 1,
  resonance: 0,
  envDepth: 0,
  keyFollow: 0,
  velCutoff: 0,
  velLevel: 0,
  aAttack: attackPosition(0.005),
  aSustain: 1,
  aRelease: decayPosition(0.05),
};
/** A triangle through a low-pass, which has no steep edges of its own to hide a click */
const SMOOTH: OtavaValues = { ...PLAIN, osc1Wave: 3, cutoff: cutoffPosition(2000) };

const render = (
  values: OtavaValues,
  notes: readonly OtavaNote[],
  seconds: number,
  options?: OfflineOptions,
) => renderOffline(values, notes, seconds, options);

function fft(re: Float64Array, im: Float64Array) {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    for (let i = 0; i < size; i += length) {
      for (let k = 0; k < length / 2; k++) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = i + k;
        const b = a + length / 2;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/** Power by bin under a Blackman-Harris window, whose side lobes are 92 dB down */
function spectrum(audio: ArrayLike<number>, from: number, size: number) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const t = (2 * Math.PI * i) / (size - 1);
    const window =
      0.35875 - 0.48829 * Math.cos(t) + 0.14128 * Math.cos(2 * t) - 0.01168 * Math.cos(3 * t);
    re[i] = audio[from + i] * window;
  }
  fft(re, im);
  return Float64Array.from({ length: size / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i]);
}

/** The frequency of the strongest partial between two frequencies */
function strongest(power: Float64Array, low: number, high: number, rate = RATE) {
  const width = rate / (2 * power.length);
  let best = Math.max(1, Math.ceil(low / width));
  for (let i = best; i <= Math.min(power.length - 2, high / width); i++) {
    if (power[i] > power[best]) best = i;
  }
  const [a, b, c] = [power[best - 1], power[best], power[best + 1]].map(Math.log);
  return (best + (0.5 * (a - c)) / (a - 2 * b + c)) * width;
}

/** Power between two frequencies */
function band(power: Float64Array, low: number, high: number, rate = RATE) {
  const width = rate / (2 * power.length);
  let sum = 0;
  for (let i = Math.ceil(low / width); i <= Math.min(power.length - 1, high / width); i++) {
    sum += power[i];
  }
  return sum;
}

/** The part of the power under `limit` that is not at a multiple of `fundamental`, in dB */
function inharmonic(audio: ArrayLike<number>, fundamental: number, limit: number, from = 12_000) {
  const size = 32_768;
  const power = spectrum(audio, from, size);
  const width = RATE / size;
  let total = 0;
  let off = 0;
  for (let i = 8; i * width < limit; i++) {
    const frequency = i * width;
    const harmonic = Math.round(frequency / fundamental);
    total += power[i];
    if (harmonic < 1 || Math.abs(frequency - harmonic * fundamental) > 10 * width) off += power[i];
  }
  return decibels(off / total);
}

const peak = (audio: Float32Array, from = 0, to = audio.length / RATE) => {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = Math.round(from * RATE); i < end; i++) max = Math.max(max, Math.abs(audio[i]));
  return max;
};
const rms = (audio: Float32Array, from = 0, to = audio.length / RATE) => {
  let sum = 0;
  const start = Math.round(from * RATE);
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = start; i < end; i++) sum += audio[i] * audio[i];
  return Math.sqrt(sum / (end - start));
};
/** The largest move from one sample to the next, which a click would raise */
const jump = (audio: Float32Array, from = 0, to = audio.length / RATE) => {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = Math.max(1, Math.round(from * RATE)); i < end; i++) {
    max = Math.max(max, Math.abs(audio[i] - audio[i - 1]));
  }
  return max;
};
/** How much of the signal is in its sample-to-sample movement, a measure of brightness */
const brightness = (audio: Float32Array, from: number, to: number) => {
  let moved = 0;
  for (let i = Math.round(from * RATE) + 1; i < Math.round(to * RATE); i++) {
    moved += (audio[i] - audio[i - 1]) ** 2;
  }
  return Math.sqrt(moved / ((to - from) * RATE)) / rms(audio, from, to);
};
const finite = (audio: Float32Array) => audio.every(Number.isFinite);
type Synth = Parameters<NonNullable<OfflineOptions['before']>>[0];
/** Act on the synth once, before the first block at or after the given second. */
const at = (seconds: number, act: (synth: Synth) => void) => {
  let done = false;
  return (synth: Synth, time: number) => {
    if (done || time < seconds - 1e-9) return;
    done = true;
    act(synth);
  };
};

describe('Otava oscillators', () => {
  it.each([
    ['a low saw', { osc1Wave: 1 }, 45, RATE],
    ['a saw', { osc1Wave: 1 }, 69, RATE],
    ['a high saw', { osc1Wave: 1 }, 93, RATE],
    ['a saw at 44.1 kHz', { osc1Wave: 1 }, 69, 44_100],
    ['a pulse', { osc1Wave: 2, pulseWidth: 0.3 }, 60, RATE],
    ['a triangle', { osc1Wave: 3 }, 72, RATE],
    ['the centre of the seven saws', { osc1Wave: 0, superMix: 0 }, 57, RATE],
  ] as const)('plays %s in tune', (_, values, pitch, rate) => {
    const { left } = render({ ...PLAIN, ...values }, [note(0, 3, pitch)], 1.6, { rate });
    const power = spectrum(left, Math.round(0.1 * rate), 65_536);
    const expected = hz(pitch);
    expect(
      Math.abs(cents(strongest(power, expected * 0.9, expected * 1.1, rate), expected)),
    ).toBeLessThan(1);
  });

  it('tunes oscillator 2 in semitones and cents and shifts both by octaves', () => {
    const only2 = { ...PLAIN, balance: 1 };
    const measured = (values: OtavaValues, around: number) => {
      const { left } = render(values, [note(0, 3)], 1.6);
      return strongest(spectrum(left, 4800, 65_536), around * 0.97, around * 1.03);
    };
    expect(Math.abs(cents(measured({ ...only2, osc2Semi: 7 }, hz(76)), hz(76)))).toBeLessThan(1);
    // The Semi control moves in whole semitones.
    expect(Math.abs(cents(measured({ ...only2, osc2Semi: -11.6 }, hz(57)), hz(57)))).toBeLessThan(
      1,
    );
    expect(cents(measured({ ...only2, osc2Fine: 30 }, 440), 440)).toBeCloseTo(30, 0);
    expect(Math.abs(cents(measured({ ...PLAIN, octave: -1 }, 220), 220))).toBeLessThan(1);
    expect(Math.abs(cents(measured({ ...PLAIN, octave: 2 }, 1760), 1760))).toBeLessThan(1);
  });

  it('spreads the seven saws further apart as Detune rises', () => {
    // The width of the fundamental in cents, weighted by power
    const width = (detune: number) => {
      const values = { ...PLAIN, osc1Wave: 0, detune, superMix: 1, spread: 0 };
      const { left } = render(values, [note(0, 3)], 1.6);
      const power = spectrum(left, 4800, 65_536);
      const bin = RATE / 65_536;
      let sum = 0;
      let weighted = 0;
      for (let i = Math.ceil(370 / bin); i * bin < 520; i++) {
        sum += power[i];
        weighted += power[i] * cents(i * bin, 440) ** 2;
      }
      return Math.sqrt(weighted / sum);
    };
    const widths = [0.1, 0.4, 0.7, 1].map(width);
    expect(widths[1]).toBeGreaterThan(widths[0] * 2);
    expect(widths[2]).toBeGreaterThan(widths[1] * 2);
    expect(widths[3]).toBeGreaterThan(widths[2] * 2);
    // The width follows the curve that the panel shows.
    expect(widths[2] / widths[1]).toBeCloseTo(detuneCents(0.7) / detuneCents(0.4), 0);
    expect(detuneCents(1)).toBeGreaterThan(4 * detuneCents(0.5));
  });

  it('fades the side saws against the centre with Mix, at one loudness', () => {
    const measure = (superMix: number) => {
      const values = { ...PLAIN, osc1Wave: 0, detune: 0.7, superMix, spread: 0 };
      const { left } = render(values, [note(0, 3)], 1.6);
      const power = spectrum(left, 4800, 65_536);
      return { centre: band(power, 437, 443) / band(power, 400, 480), level: rms(left, 0.1, 1.5) };
    };
    const [none, half, full] = [0, 0.5, 1].map(measure);
    expect(none.centre).toBeGreaterThan(0.99);
    expect(half.centre).toBeLessThan(0.5);
    expect(full.centre).toBeLessThan(half.centre);
    expect(full.centre).toBeGreaterThan(0.05);
    expect(Math.abs(decibels((half.level / none.level) ** 2))).toBeLessThan(1);
    expect(Math.abs(decibels((full.level / none.level) ** 2))).toBeLessThan(1);
  });

  it('places the side saws left and right with Spread', () => {
    const values = { ...PLAIN, osc1Wave: 0, detune: 0.5, superMix: 1 };
    const centred = render({ ...values, spread: 0 }, [note(0, 2)], 1);
    expect(centred.left).toEqual(centred.right);
    const wide = render({ ...values, spread: 1 }, [note(0, 2)], 1);
    let same = 0;
    for (let i = 0; i < wide.left.length; i++) same += wide.left[i] * wide.right[i];
    const correlation = same / (wide.left.length * rms(wide.left) * rms(wide.right));
    expect(correlation).toBeLessThan(0.5);
    expect(Math.abs(decibels((rms(wide.left) / rms(wide.right)) ** 2))).toBeLessThan(1.5);
    expect(Math.abs(decibels((rms(wide.left) / rms(centred.left)) ** 2))).toBeLessThan(1.5);
  });

  it.each([96, 103])('keeps aliasing low on note %i', (pitch) => {
    const fundamental = hz(pitch);
    const naive = new Float64Array(RATE);
    for (let i = 0, phase = 0; i < naive.length; i++) {
      phase = (phase + fundamental / RATE) % 1;
      naive[i] = 2 * phase - 1;
    }
    const reference = inharmonic(naive, fundamental, 12_000);
    const waves: OtavaValues[] = [
      { osc1Wave: 1 },
      { osc1Wave: 2, pulseWidth: 0.3 },
      { osc1Wave: 0, superMix: 0 },
      { osc1Wave: 3 },
    ];
    for (const values of waves) {
      const { left } = render({ ...PLAIN, ...values }, [note(0, 3, pitch)], 1);
      // Where the ear is sharpest, and over the whole band, where the mirror images are
      // strongest just under half the sample rate
      const audible = inharmonic(left, fundamental, 12_000);
      expect(audible).toBeLessThan(-60);
      expect(audible).toBeLessThan(reference - 40);
      expect(inharmonic(left, fundamental, RATE / 2)).toBeLessThan(-35);
    }
  });

  it('keeps a synced oscillator 2 on the harmonics of oscillator 1', () => {
    const values = { ...PLAIN, osc2Mod: 2, balance: 1, osc2Semi: 7 };
    for (const osc2Wave of [0, 1, 2]) {
      const { left } = render({ ...values, osc2Wave }, [note(0, 3, 84)], 1);
      expect(inharmonic(left, hz(84), 12_000)).toBeLessThan(-50);
    }
    // Without sync the fifth above is not a harmonic of the note.
    const free = render({ ...values, osc2Mod: 0 }, [note(0, 3, 84)], 1);
    expect(inharmonic(free.left, hz(84), 12_000)).toBeGreaterThan(-3);
  });

  it('ring modulates the oscillators into sum and difference tones', () => {
    const values = { ...PLAIN, osc1Wave: 3, osc2Wave: 2, osc2Mod: 1, osc2Semi: 14, balance: 1 };
    const { left } = render(values, [note(0, 3, 57)], 1.6);
    const power = spectrum(left, 4800, 65_536);
    const [low, high] = [hz(57), hz(71)];
    const at = (frequency: number) => band(power, frequency - 4, frequency + 4);
    expect(at(high - low)).toBeGreaterThan(100 * at(high));
    expect(at(high + low)).toBeGreaterThan(100 * at(high));
    expect(at(high - low)).toBeGreaterThan(100 * at(low));
  });

  it('adds a square an octave below with Sub and noise without a pitch', () => {
    const sub = render({ ...PLAIN, sub: 1 }, [note(0, 3)], 1.6);
    const power = spectrum(sub.left, 4800, 65_536);
    expect(band(power, 216, 224)).toBeGreaterThan(band(power, 436, 444) * 0.5);
    const noise = render({ ...PLAIN, osc1Wave: 4 }, [note(0, 3)], 1);
    const flat = spectrum(noise.left, 4800, 32_768);
    const [bass, treble] = [band(flat, 500, 1500), band(flat, 5000, 6000)];
    expect(Math.abs(decibels(bass / treble))).toBeLessThan(3);
  });
});

describe('Otava filter', () => {
  const noise = { ...PLAIN, osc1Wave: 4, cutoff: cutoffPosition(1000) };
  const bands = (values: OtavaValues) => {
    const { left } = render({ ...noise, ...values }, [note(0, 3)], 2);
    const power = spectrum(left, 4800, 65_536);
    return {
      low: band(power, 150, 250) / 100,
      pass: band(power, 600, 800) / 200,
      high: band(power, 3800, 4200) / 400,
    };
  };

  it('has two low-pass slopes, a band-pass and a high-pass', () => {
    const steep = bands({ filterType: 0 });
    const gentle = bands({ filterType: 1 });
    const middle = bands({ filterType: 2 });
    const top = bands({ filterType: 3 });
    // Two octaves above the cutoff: 24 and 48 dB down, and the same two octaves below it.
    expect(decibels(gentle.high / gentle.pass)).toBeGreaterThan(-30);
    expect(decibels(gentle.high / gentle.pass)).toBeLessThan(-18);
    expect(decibels(steep.high / steep.pass)).toBeLessThan(-40);
    expect(decibels(top.low / top.high)).toBeLessThan(-18);
    expect(decibels(middle.low / middle.pass)).toBeLessThan(-6);
    expect(decibels(middle.high / middle.pass)).toBeLessThan(-6);
  });

  it('rings at the cutoff as Resonance rises', () => {
    const peakiness = (resonance: number, filterType: number) => {
      const { left } = render({ ...noise, resonance, filterType }, [note(0, 3)], 2);
      const power = spectrum(left, 4800, 65_536);
      return decibels(band(power, 950, 1050) / 100 / (band(power, 200, 400) / 200));
    };
    for (const type of [0, 1]) {
      expect(peakiness(0, type)).toBeLessThan(3);
      expect(peakiness(0.6, type)).toBeGreaterThan(peakiness(0, type) + 8);
      expect(peakiness(1, type)).toBeGreaterThan(peakiness(0.6, type) + 5);
    }
  });

  it('opens with the envelope, the key and the velocity', () => {
    const dark = { ...PLAIN, cutoff: cutoffPosition(300), filterType: 0 };
    const sweep = {
      ...dark,
      envDepth: 0.6,
      fAttack: 0,
      fDecay: decayPosition(0.15),
      fSustain: 0,
    };
    const swept = render(sweep, [note(0, 2, 45)], 1).left;
    // Bright while the envelope is up, and as dark as without it once it has fallen.
    expect(brightness(swept, 0.002, 0.02)).toBeGreaterThan(3 * brightness(swept, 0.6, 0.9));
    const still = render(dark, [note(0, 2, 45)], 1).left;
    expect(brightness(swept, 0.6, 0.9)).toBeCloseTo(brightness(still, 0.6, 0.9), 2);
    const inverted = render({ ...sweep, envDepth: -0.6 }, [note(0, 2, 45)], 1).left;
    expect(rms(inverted, 0.005, 0.04)).toBeLessThan(0.5 * rms(inverted, 0.6, 0.9));

    // Key follow: two octaves up, the harmonics keep their strength only if the cutoff follows.
    const follows = (keyFollow: number) => {
      const { left } = render({ ...dark, keyFollow }, [note(0, 2, 84)], 1);
      return rms(left, 0.2, 0.9);
    };
    expect(follows(1)).toBeGreaterThan(2 * follows(0));

    const soft = { ...sweep, fSustain: 1, velCutoff: 1, velLevel: 0 };
    const hard = render(soft, [note(0, 2, 45)], 1).left;
    const gentle = render(soft, [note(0, 2, 45, { velocity: 0.3 })], 1).left;
    expect(brightness(hard, 0.2, 0.9)).toBeGreaterThan(2 * brightness(gentle, 0.2, 0.9));
    const quiet = render({ ...PLAIN, velLevel: 1 }, [note(0, 2, 45, { velocity: 0.5 })], 1).left;
    const loud = render({ ...PLAIN, velLevel: 1 }, [note(0, 2, 45)], 1).left;
    expect(rms(quiet, 0.2, 0.9) / rms(loud, 0.2, 0.9)).toBeCloseTo(0.25, 1);
    const level = render({ ...PLAIN, velLevel: 0 }, [note(0, 2, 45, { velocity: 0.5 })], 1).left;
    expect(rms(level, 0.2, 0.9)).toBeCloseTo(rms(loud, 0.2, 0.9), 3);
  });

  it('stays finite and under full scale at the extremes', () => {
    const chord = [33, 45, 57, 64, 69, 76, 88, 100].map((pitch) => note(0, 1.4, pitch));
    for (const filterType of [0, 1, 2, 3]) {
      for (const cutoff of [0, 0.5, 1]) {
        const values = {
          filterType,
          cutoff,
          resonance: 1,
          envDepth: 1,
          keyFollow: 1,
          lfoWave: 3,
          lfoRate: 1,
          lfoFilter: 1,
          lfoPitch: 1,
          lfoPw: 1,
          sub: 1,
          balance: 0.5,
          osc2Semi: 24,
          level: 6,
          chorus: 1,
          delayMix: 1,
          delayFeedback: 1,
          delayTime: 0,
        };
        const { left, right } = render(values, chord, 1.5);
        expect(finite(left) && finite(right)).toBe(true);
        expect(Math.max(peak(left), peak(right))).toBeLessThanOrEqual(1);
        expect(peak(left)).toBeGreaterThan(0.01);
      }
    }
  });
});

describe('Otava envelopes and voices', () => {
  it('rises in the attack time and reaches silence after the release', () => {
    const values = {
      ...PLAIN,
      aAttack: attackPosition(0.1),
      aDecay: decayPosition(0.1),
      aSustain: 0.5,
      aRelease: decayPosition(0.1),
    };
    const { left, right, synth } = render(values, [note(0.1, 0.6)], 1.5);
    expect(peak(left, 0, 0.1)).toBe(0);
    expect(peak(left, 0.1, 0.12)).toBeLessThan(0.5 * peak(left, 0.19, 0.21));
    // The decay covers 95% of the way to the sustain level in its time.
    expect(peak(left, 0.55, 0.6) / peak(left, 0.19, 0.21)).toBeCloseTo(0.5, 1);
    expect(peak(left, 0.7, 0.72) / peak(left, 0.55, 0.6)).toBeLessThan(0.08);
    // Not almost silent: nothing at all, on both sides, and the voice is free.
    expect(peak(left, 0.95)).toBe(0);
    expect(peak(right, 0.95)).toBe(0);
    expect(synth.finished).toBe(true);
    expect(synth.sounding).toBe(0);
  });

  it('ends a voice without sustain when its decay is over, though the key is down', () => {
    const values = { ...PLAIN, aDecay: decayPosition(0.05), aSustain: 0 };
    const { left, synth } = render(values, [note(0, 5)], 1);
    expect(peak(left, 0, 0.05)).toBeGreaterThan(0.05);
    expect(peak(left, 0.3)).toBe(0);
    expect(synth.sounding).toBe(0);
  });

  it('starts, ends and steals notes without clicks', () => {
    const steady = jump(render(SMOOTH, [note(0, 2, 57)], 1).left, 0.3, 0.9);
    const single = render(SMOOTH, [note(0.1, 0.5, 57)], 1).left;
    expect(jump(single, 0.09, 0.13)).toBeLessThan(1.5 * steady);
    expect(jump(single, 0.49, 0.9)).toBeLessThan(1.5 * steady);

    // Twelve notes of one pitch: every note after the eighth takes the place of the oldest.
    // The loudest move between samples stays what the voices make together while they sound.
    const notes = Array.from({ length: 12 }, (_, i) => note(0.1 + i * 0.05, 3, 57));
    const { left, synth } = render(SMOOTH, notes, 1.5);
    expect(synth.sounding).toBe(MAX_VOICES);
    expect(jump(left, 0.45, 0.75)).toBeLessThan(1.2 * jump(left, 0.9, 1.5));
  });

  it('gives the oldest note away when more than eight sound', () => {
    const pitches = [48, 50, 52, 53, 55, 57, 59, 60, 62, 64];
    const notes = pitches.map((pitch, i) => note(0.05 * i, 3, pitch));
    const { left, synth } = render(PLAIN, notes, 2);
    expect(synth.sounding).toBe(MAX_VOICES);
    const power = spectrum(left, RATE / 2, 65_536);
    const at = (pitch: number) => band(power, hz(pitch) - 2, hz(pitch) + 2);
    expect(at(48)).toBeLessThan(at(52) / 1000);
    expect(at(50)).toBeLessThan(at(52) / 1000);
    expect(at(64)).toBeGreaterThan(at(52) / 4);
  });

  it('glides between overlapping notes and holds the envelopes in Legato', () => {
    const values = {
      ...PLAIN,
      filterType: 0,
      cutoff: cutoffPosition(300),
      envDepth: 0.6,
      fDecay: decayPosition(0.08),
      fSustain: 0,
      glide: 0.75,
    };
    // 0.004 * 300 ** 0.75 seconds: about 0.29
    const notes = [note(0, 0.5, 57), note(0.5, 1.4, 69, { slideFrom: 57 })];
    const pitchAt = (audio: Float32Array, seconds: number) =>
      strongest(spectrum(audio, Math.round(seconds * RATE), 4096), 180, 500);
    const legato = render({ ...values, voiceMode: 2 }, notes, 1.4).left;
    expect(Math.abs(cents(pitchAt(legato, 0.3), 220))).toBeLessThan(15);
    const middle = pitchAt(legato, 0.5 + 0.145 - 2048 / RATE);
    expect(middle).toBeGreaterThan(260);
    expect(middle).toBeLessThan(370);
    expect(Math.abs(cents(pitchAt(legato, 1.2), 440))).toBeLessThan(15);
    // The filter envelope has fallen and stays down through the second note.
    expect(brightness(legato, 0.5, 0.53)).toBeLessThan(1.5 * brightness(legato, 0.4, 0.49));

    // Mono glides the same way and starts the envelopes again.
    const mono = render({ ...values, voiceMode: 1 }, notes, 1.4).left;
    expect(pitchAt(mono, 0.5 + 0.145 - 2048 / RATE)).toBeCloseTo(middle, 0);
    expect(brightness(mono, 0.5, 0.53)).toBeGreaterThan(2 * brightness(mono, 0.4, 0.49));
    // No glide without a note to glide from, and none with Glide at zero.
    const detached = render(
      { ...values, voiceMode: 2 },
      [note(0, 0.5, 57), note(0.5, 1.4)],
      1,
    ).left;
    expect(Math.abs(cents(pitchAt(detached, 0.52), 440))).toBeLessThan(40);
    const instant = render({ ...values, voiceMode: 2, glide: 0 }, notes, 1).left;
    expect(Math.abs(cents(pitchAt(instant, 0.52), 440))).toBeLessThan(40);
    // The second note is an octave up, so it moves twice as fast and no faster.
    for (const audio of [legato, mono]) {
      expect(jump(audio, 0.49, 0.6)).toBeLessThan(2 * jump(audio, 0, 0.4));
    }
  });

  it('moves to the velocity of the next note in Mono without a click', () => {
    const values = { ...SMOOTH, velLevel: 1 };
    const notes = [
      note(0, 0.5, 57, { velocity: 0.3 }),
      note(0.5, 1.2, 57, { velocity: 1, slideFrom: 57 }),
    ];
    const mono = render({ ...values, voiceMode: 1 }, notes, 1.2).left;
    expect(rms(mono, 0.7, 1.1) / rms(mono, 0.2, 0.45)).toBeCloseTo(1 / 0.09, 0);
    expect(jump(mono, 0.49, 0.6)).toBeLessThan(1.2 * jump(mono, 0.7, 1.1));
    // Legato only glides, so the note keeps the level that it has.
    const legato = render({ ...values, voiceMode: 2 }, notes, 1.2).left;
    expect(rms(legato, 0.7, 1.1)).toBeCloseTo(rms(legato, 0.2, 0.45), 3);
  });

  it('plays one note at a time in Mono', () => {
    const notes = [note(0, 2, 57), note(0.3, 2, 64), note(0.6, 2, 72)];
    const { left, synth } = render({ ...PLAIN, voiceMode: 1 }, notes, 1.6);
    expect(synth.sounding).toBe(1);
    const power = spectrum(left, RATE, 16_384);
    const at = (pitch: number) => band(power, hz(pitch) - 6, hz(pitch) + 6);
    expect(at(57)).toBeLessThan(at(72) / 1000);
    expect(at(64)).toBeLessThan(at(72) / 1000);
  });
});

describe('Otava LFO and effects', () => {
  it('bends the pitch by the depth that the panel shows', () => {
    const values = { ...PLAIN, lfoWave: 3, lfoRate: lfoPosition(1), lfoPitch: Math.sqrt(1 / 12) };
    const { left } = render(values, [note(0, 3)], 1);
    // A square LFO of one hertz: a semitone up for half a second, then a semitone down.
    const up = strongest(spectrum(left, 4800, 16_384), 380, 520);
    const down = strongest(spectrum(left, 26_400, 16_384), 380, 520);
    expect(cents(up, 440)).toBeCloseTo(100, -1);
    expect(cents(down, 440)).toBeCloseTo(-100, -1);
  });

  it('runs in time with the tempo and starts with the phrase', () => {
    // Eighth notes at 120 BPM: the square LFO opens the level for 125 ms and closes it for 125.
    const values = { ...PLAIN, lfoWave: 3, lfoSync: 4, lfoAmp: 1 };
    const { left } = render(values, [note(0.37, 3)], 1.5, { bpm: 120 });
    for (const cycle of [0, 1, 2, 3]) {
      const start = 0.37 + cycle * 0.25;
      expect(rms(left, start + 0.02, start + 0.115)).toBeGreaterThan(0.05);
      expect(rms(left, start + 0.145, start + 0.24)).toBeLessThan(0.002);
    }
    // The gate of the LFO opens and closes without a click.
    const smooth = render({ ...values, ...SMOOTH }, [note(0.37, 3)], 1.5, { bpm: 120 }).left;
    const plain = render(SMOOTH, [note(0.37, 3)], 1.5).left;
    expect(jump(smooth, 0.45, 1.4)).toBeLessThan(2 * jump(plain, 0.45, 1.4));
    // At 90 BPM the same setting is slower.
    const slow = render(values, [note(0, 3)], 1, { bpm: 90 }).left;
    expect(rms(slow, 0.145, 0.16)).toBeGreaterThan(0.05);
    expect(rms(slow, 0.19, 0.32)).toBeLessThan(0.002);
  });

  it('moves the pulse width and the filter', () => {
    const still = render({ ...PLAIN, osc1Wave: 2 }, [note(0, 3)], 1).left;
    const moving = render(
      { ...PLAIN, osc1Wave: 2, lfoRate: lfoPosition(2), lfoPw: 1 },
      [note(0, 3)],
      1,
    ).left;
    // A square has no second harmonic. A pulse of another width does.
    const second = (audio: Float32Array) => band(spectrum(audio, 4800, 32_768), 870, 890);
    expect(second(moving)).toBeGreaterThan(1000 * second(still));
    const swept = render(
      {
        ...PLAIN,
        filterType: 0,
        cutoff: cutoffPosition(400),
        lfoRate: lfoPosition(1),
        lfoFilter: 0.5,
      },
      [note(0, 3, 45)],
      1,
    ).left;
    // A triangle LFO of one hertz is at its top after a quarter of a second and its bottom
    // after three quarters.
    expect(brightness(swept, 0.2, 0.3)).toBeGreaterThan(2 * brightness(swept, 0.7, 0.8));
  });

  it('echoes left and right in dotted eighths of the tempo', () => {
    const values = {
      ...PLAIN,
      aRelease: decayPosition(0.01),
      delayTime: 3,
      delayMix: 0.5,
      delayFeedback: 0.6,
    };
    const { left, right, synth } = render(values, [note(0, 0.05)], 2.5, { bpm: 120 });
    // 375 ms at 120 BPM. The first echo is on the left, the second on the right, and so on.
    const dry = rms(left, 0, 0.06);
    expect(rms(left, 0.2, 0.37)).toBeLessThan(dry / 1000);
    expect(rms(left, 0.375, 0.435)).toBeGreaterThan(dry * 0.2);
    expect(rms(right, 0.375, 0.435)).toBeLessThan(dry / 1000);
    expect(rms(right, 0.75, 0.81)).toBeGreaterThan(rms(left, 0.75, 0.81) * 100);
    expect(rms(left, 1.125, 1.185)).toBeGreaterThan(rms(right, 1.125, 1.185) * 100);
    // Each echo is weaker than the one before, by the feedback.
    expect(rms(right, 0.75, 0.81)).toBeLessThan(0.6 * rms(left, 0.375, 0.435));
    expect(rms(left, 1.125, 1.185)).toBeLessThan(0.6 * rms(right, 0.75, 0.81));
    expect(synth.finished).toBe(false);
    // At another tempo the echo comes at another time.
    const fast = render(values, [note(0, 0.05)], 1, { bpm: 150 }).left;
    expect(rms(fast, 0.3, 0.36)).toBeGreaterThan(dry * 0.2);
  });

  it('widens a centred sound with the chorus and keeps its level', () => {
    const dry = render(PLAIN, [note(0, 3)], 1.5);
    expect(dry.left).toEqual(dry.right);
    const wet = render({ ...PLAIN, chorus: 1 }, [note(0, 3)], 1.5);
    let difference = 0;
    for (let i = 0; i < wet.left.length; i++) difference += (wet.left[i] - wet.right[i]) ** 2;
    expect(Math.sqrt(difference / wet.left.length)).toBeGreaterThan(0.3 * rms(wet.left));
    expect(Math.abs(decibels((rms(wet.left, 0.2) / rms(dry.left, 0.2)) ** 2))).toBeLessThan(2);
  });
});

describe('Otava controls', () => {
  it.each([
    ['the level', { level: -18 }],
    ['the cutoff', { cutoff: 0.3 }],
    ['the resonance', { resonance: 1 }],
    ['the balance and the sub', { balance: 1, sub: 1, osc2Wave: 2 }],
    ['the octave', { octave: 1 }],
    ['the delay and the chorus', { delayMix: 1, chorus: 1, delayFeedback: 1 }],
  ])('turns %s without a click', (_, change) => {
    const steady = jump(render(SMOOTH, [note(0, 3, 57)], 1).left, 0.2, 0.9);
    const before = at(0.6, (synth) => synth.set(change));
    const turned = render(SMOOTH, [note(0, 3, 57)], 1.4, { before }).left;
    const settled = jump(render({ ...SMOOTH, ...change }, [note(0, 3, 57)], 1.4).left, 0.9, 1.4);
    // A click would be a move of about the level of the signal, ten times these or more.
    expect(jump(turned, 0.59, 0.75)).toBeLessThan(2 * Math.max(steady, settled));
    // The control has arrived.
    expect(jump(turned, 0.9, 1.4)).toBeCloseTo(settled, 2);
  });

  it('bends the echoes to a new delay time like a tape, without a cut', () => {
    const values = { ...SMOOTH, delayMix: 1, delayFeedback: 0.5, delayTime: 3 };
    const before = at(0.6, (synth) => synth.set({ delayTime: 0 }));
    const { left, right } = render(values, [note(0, 0.5, 57)], 1.6, { before });
    // The line runs up to six times faster for a moment, so the echo moves that much faster.
    expect(jump(left, 0.59, 1)).toBeLessThan(8 * jump(left, 0.1, 0.5));
    expect(finite(left) && finite(right)).toBe(true);
    // The echoes now come every sixteenth: 125 ms at 120 BPM.
    const short = { ...values, delayTime: 0, aRelease: decayPosition(0.01) };
    const settled = render(short, [note(0, 0.05, 57)], 0.5).left;
    expect(rms(settled, 0.09, 0.12)).toBeLessThan(rms(settled, 0, 0.05) / 100);
    expect(rms(settled, 0.125, 0.175)).toBeGreaterThan(rms(settled, 0, 0.05) / 5);
  });

  it.each<[string, OtavaValues]>([
    ['the wave of oscillator 1', { osc1Wave: 0 }],
    ['the filter type', { filterType: 3 }],
    ['the wave and the modulation of oscillator 2', { osc2Wave: 2, osc2Mod: 1, balance: 0.5 }],
  ])('switches %s under a short dip, not with a click', (_, change) => {
    const base = { ...SMOOTH, balance: change.balance ?? 0 };
    const before = at(0.6, (synth) => synth.set(change));
    const switched = render(base, [note(0, 3, 57)], 1.2, { before }).left;
    const settled = render({ ...base, ...change }, [note(0, 3, 57)], 1.2).left;
    const old = render(base, [note(0, 3, 57)], 1.2).left;
    const limit = 1.3 * Math.max(jump(old, 0.2, 1.2), jump(settled, 0.2, 1.2));
    expect(jump(switched, 0.59, 0.7)).toBeLessThan(limit);
    // The old sound until the switch, the new one a few milliseconds later
    expect(rms(switched, 0.5, 0.59)).toBeCloseTo(rms(old, 0.5, 0.59), 5);
    // The seven saws meet at other phases on every start, so their level is only about the same.
    const ratio = rms(switched, 0.7, 1.2) / rms(settled, 0.7, 1.2);
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(1.4);
    expect(peak(switched, 0.6015, 0.6025)).toBeLessThan(0.1 * peak(old, 0.5, 0.59));
  });

  it('ignores controls that it does not have and values that are not numbers', () => {
    const before = at(0.2, (synth) =>
      synth.set({ nothing: 3, cutoff: Number.NaN, level: Infinity }),
    );
    const turned = render(PLAIN, [note(0, 3)], 0.6, { before });
    expect(turned.left).toEqual(render(PLAIN, [note(0, 3)], 0.6).left);
  });
});

describe('Otava note queue', () => {
  it('starts notes on the sample, whatever the block size, and repeats exactly', () => {
    const values = { osc1Wave: 0, chorus: 0.4, delayMix: 0.3, lfoWave: 4, lfoFilter: 0.3 };
    const notes = [
      note(0.25, 0.6, 60),
      note(0.2501, 0.7, 64),
      note(0.4, 0.9, 67, { velocity: 0.6 }),
    ];
    const small = render(values, notes, 1.5, { block: 128 });
    const large = render(values, notes, 1.5, { block: 1024 });
    expect(small.left).toEqual(large.left);
    expect(small.right).toEqual(large.right);
    // The same notes give the same samples: the free phases come from a seeded generator.
    expect(render(values, notes, 1.5).left).toEqual(small.left);
    const first = small.left.findIndex((sample) => sample !== 0);
    expect(first).toBeGreaterThanOrEqual(0.25 * RATE);
    expect(first).toBeLessThan(0.25 * RATE + 3);
  });

  it('takes notes in any order and up to 1.5 seconds ahead', () => {
    const notes = [note(1.5, 1.7, 72), note(0.1, 0.3, 60), note(0.8, 1, 67)];
    const { left } = render(PLAIN, notes, 2);
    expect(peak(left, 0, 0.1)).toBe(0);
    expect(peak(left, 0.1, 0.3)).toBeGreaterThan(0.1);
    expect(peak(left, 0.6, 0.8)).toBe(0);
    expect(peak(left, 0.8, 1)).toBeGreaterThan(0.1);
    expect(peak(left, 1.3, 1.5)).toBe(0);
    expect(peak(left, 1.5, 1.7)).toBeGreaterThan(0.1);
  });

  it('forgets the notes that have not started on clear and lets the others end', () => {
    const notes = [note(0.1, 0.6, 60), note(0.9, 1.2, 67)];
    const before = at(0.3, (synth) => synth.clear());
    const { left, synth } = render(PLAIN, notes, 1.5, { before });
    expect(peak(left, 0.5, 0.6)).toBeGreaterThan(0.1);
    expect(peak(left, 0.85)).toBe(0);
    expect(synth.finished).toBe(true);
  });

  it('cuts everything within a few milliseconds on silence, the echoes too', () => {
    const values = { ...SMOOTH, delayMix: 0.6, delayFeedback: 0.8, chorus: 0.5, delayTime: 0 };
    const notes = [note(0.1, 3, 57), note(0.1, 3, 64), note(1.5, 2, 69)];
    const { left, right, synth } = render(values, notes, 1.2, {
      before: at(0.6, (synth) => synth.silence()),
    });
    expect(peak(left, 0.5, 0.6)).toBeGreaterThan(0.05);
    expect(peak(left, 0.604)).toBe(0);
    expect(peak(right, 0.604)).toBe(0);
    // A fade, not a cut
    expect(jump(left, 0.599, 0.61)).toBeLessThan(1.2 * jump(left, 0.3, 0.6));
    expect(synth.finished).toBe(true);

    // Notes that are added after the cut play.
    const again = render(values, notes, 1.2, {
      before: at(0.6, (synth) => {
        synth.silence();
        synth.add([note(0.6, 0.9, 72)]);
      }),
    });
    expect(peak(again.left, 0.61, 0.9)).toBeGreaterThan(0.05);
    expect(again.synth.finished).toBe(false);
  });

  it('is finished only when the notes, the release and the echoes have ended', () => {
    const values = { ...PLAIN, delayTime: 0, delayMix: 0.5, delayFeedback: 0.5 };
    const states: boolean[] = [];
    const { synth, left } = render(values, [note(0.5, 0.7)], 8, {
      block: 4800,
      before: (synth) => states.push(synth.finished),
    });
    // Waiting for the note, sounding and echoing: not finished
    expect(states.slice(0, 12)).toEqual(Array(12).fill(false));
    expect(synth.finished).toBe(true);
    const end = states.indexOf(true) / 10;
    expect(end).toBeGreaterThan(1.5);
    // Nothing is cut off: the output was already below -90 dBFS when it ended.
    expect(peak(left, end - 0.2)).toBeLessThan(4e-5);
    expect(peak(left, end)).toBe(0);
    // A synth that never played has nothing to wait for.
    expect(render(values, [], 0.1).synth.finished).toBe(true);
  });

  it('gives a note that already sounds its new end', () => {
    const before = at(0.2, (synth) => synth.add([note(0.1, 0.3)]));
    const { left, synth } = render(PLAIN, [note(0.1, 2)], 1, { before });
    expect(peak(left, 0.25, 0.3)).toBeGreaterThan(0.1);
    expect(peak(left, 0.6)).toBe(0);
    expect(synth.sounding).toBe(0);
  });

  it('skips notes that are not numbers', () => {
    const broken = [
      note(Number.NaN, 1),
      note(0.1, Infinity),
      { ...note(0.1, 1), pitch: Number.NaN },
    ];
    const { left, synth } = render(PLAIN, broken, 0.5);
    expect(peak(left)).toBe(0);
    expect(synth.finished).toBe(true);
  });
});

describe('Otava cost', () => {
  it('renders eight voices of a heavy sound many times faster than real time', () => {
    const values = {
      osc1Wave: 0,
      balance: 0.5,
      osc2Mod: 2,
      osc2Semi: 7,
      sub: 0.5,
      chorus: 0.5,
      delayMix: 0.3,
      lfoPw: 0.5,
    };
    const chord = [45, 52, 57, 60, 64, 67, 72, 76].map((pitch) => note(0, 10, pitch));
    const started = performance.now();
    const { synth, left } = render(values, chord, 4);
    const speed = 4000 / (performance.now() - started);
    expect(synth.sounding).toBe(8);
    expect(finite(left)).toBe(true);
    // About 40 on the machine it was written on. The bound only catches a model that has
    // become far slower, and leaves room for a slow test runner.
    expect(speed).toBeGreaterThan(5);
  });
});
