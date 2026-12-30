import { describe, expect, it } from 'vitest';
import {
  DRIFT_CUTOFF_OCTAVES,
  DRIFT_TRIM_CENTS,
  DRIFT_WANDER_CENTS,
  MAX_UNISON,
  MAX_VOICES,
} from './dsp.js';
import type { KullervoValues } from './dsp.js';
import {
  attackPosition,
  cutoffPosition,
  decayPosition,
  fadePosition,
  glidePosition,
  highPassPosition,
  lfoPosition,
  reverbPosition,
  unisonCents,
} from './params.js';
import {
  at,
  band,
  brightness,
  cents,
  correlation,
  decibels,
  finite,
  hz,
  inharmonic,
  jump,
  level,
  note,
  peak,
  PLAIN,
  RATE,
  render,
  rms,
  SMOOTH,
  spectrum,
  strongest,
} from './test-helpers.js';

/** One sine, whose pitch can be read from its zero crossings */
const SINE: KullervoValues = { ...PLAIN, osc1Wave: 3 };
/** Noise through the ladder at 1 kHz. The sine of the note sits far under the bands measured. */
const NOISE: KullervoValues = { ...SINE, noise: 1, cutoff: cutoffPosition(1000) };
/** The ladder whistling at its cutoff, which shows where the cutoff is */
const WHISTLE: KullervoValues = { ...SINE, resonance: 1 };
const LOW = 24;

/**
 * The pitch of a single sine in cents from `reference`, cycle by cycle: the lowest, the highest
 * and the mean between two times
 */
function bend(audio: Float32Array, from: number, to: number, reference: number) {
  const crossings: number[] = [];
  for (let i = Math.round(from * RATE) + 1; i < Math.round(to * RATE); i++) {
    if (audio[i - 1] < 0 && audio[i] >= 0) {
      crossings.push(i - 1 + audio[i - 1] / (audio[i - 1] - audio[i]));
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (let i = 1; i < crossings.length; i++) {
    const offset = cents(RATE / (crossings[i] - crossings[i - 1]), reference);
    low = Math.min(low, offset);
    high = Math.max(high, offset);
  }
  const mean = cents(
    (RATE * (crossings.length - 1)) / (crossings.at(-1)! - crossings[0]),
    reference,
  );
  return { low, high, mean };
}

/** The frequency at which the ladder whistles */
function whistle(values: KullervoValues, pitch = LOW, velocity = 1, from = 0.5) {
  const { left } = render({ ...WHISTLE, ...values }, [note(0, 3, pitch, { velocity })], 2);
  const power = spectrum(left, Math.round(from * RATE), 65_536);
  return strongest(power, 120, 9000);
}

describe('Kullervo oscillators', () => {
  it.each([
    ['a low saw', { osc1Wave: 0 }, 45, RATE],
    ['a saw', { osc1Wave: 0 }, 69, RATE],
    ['a high saw', { osc1Wave: 0 }, 93, RATE],
    ['a saw at 44.1 kHz', { osc1Wave: 0 }, 69, 44_100],
    ['a pulse', { osc1Wave: 1, pulseWidth: 0.3 }, 60, RATE],
    ['a triangle', { osc1Wave: 2 }, 72, RATE],
    ['a sine', { osc1Wave: 3 }, 81, RATE],
  ] as const)('plays %s in tune', (_, values, pitch, rate) => {
    const { left } = render({ ...PLAIN, ...values }, [note(0, 3, pitch)], 1.6, { rate });
    const power = spectrum(left, Math.round(0.1 * rate), 65_536);
    const expected = hz(pitch);
    expect(
      Math.abs(cents(strongest(power, expected * 0.9, expected * 1.1, rate), expected)),
    ).toBeLessThan(0.5);
  });

  it('tunes oscillator 2 in semitones and cents and shifts both by octaves', () => {
    const only2 = { ...PLAIN, balance: 1 };
    const measured = (values: KullervoValues, around: number) => {
      const { left } = render(values, [note(0, 3)], 1.6);
      return strongest(spectrum(left, 4800, 65_536), around * 0.97, around * 1.03);
    };
    expect(Math.abs(cents(measured({ ...only2, osc2Semi: 7 }, hz(76)), hz(76)))).toBeLessThan(1);
    // The Semi control moves in whole semitones.
    expect(Math.abs(cents(measured({ ...only2, osc2Semi: -11.6 }, hz(57)), hz(57)))).toBeLessThan(
      1,
    );
    expect(cents(measured({ ...only2, osc2Fine: 30 }, 440), 440)).toBeCloseTo(30, 0);
    expect(cents(measured({ ...only2, osc2Fine: -50 }, 440), 440)).toBeCloseTo(-50, 0);
    expect(Math.abs(cents(measured({ ...PLAIN, octave: -1 }, 220), 220))).toBeLessThan(1);
    expect(Math.abs(cents(measured({ ...PLAIN, octave: 2 }, 1760), 1760))).toBeLessThan(1);
  });

  it('gives each wave its harmonics', () => {
    const harmonics = (values: KullervoValues) => {
      const { left } = render({ ...PLAIN, ...values }, [note(0, 3, 57)], 1.6);
      const power = spectrum(left, 4800, 65_536);
      const first = band(power, 215, 225);
      return [2, 3, 4, 5].map((n) => decibels(band(power, 220 * n - 5, 220 * n + 5) / first));
    };
    // A saw has every harmonic, each at one over its number: -6, -9.5, -12 and -14 dB.
    const saw = harmonics({ osc1Wave: 0 });
    [-6, -9.5, -12, -14].forEach((expected, i) => expect(saw[i]).toBeCloseTo(expected, 0));
    // A square has the odd ones only, and a pulse of a quarter lacks every fourth.
    const square = harmonics({ osc1Wave: 1, pulseWidth: 0.5 });
    expect(square[0]).toBeLessThan(-60);
    expect(square[1]).toBeCloseTo(-9.5, 0);
    expect(square[2]).toBeLessThan(-60);
    const quarter = harmonics({ osc1Wave: 1, pulseWidth: 0.25 });
    expect(quarter[0]).toBeGreaterThan(-6);
    expect(quarter[2]).toBeLessThan(-60);
    // A triangle has the odd ones at one over the square of their number, and a sine has none.
    const triangle = harmonics({ osc1Wave: 2 });
    expect(triangle[0]).toBeLessThan(-60);
    expect(triangle[1]).toBeCloseTo(-19, 0);
    expect(triangle[3]).toBeCloseTo(-28, 0);
    for (const harmonic of harmonics({ osc1Wave: 3 })) expect(harmonic).toBeLessThan(-90);
  });

  it('stacks unison layers apart by the cents that Detune shows, at one loudness', () => {
    // The width of the fundamental in cents, weighted by power
    const measure = (unison: number, detune: number) => {
      const values = { ...PLAIN, unison, detune };
      const { left } = render(values, [note(0, 4, 81)], 3);
      const power = spectrum(left, 4800, 131_072);
      const bin = RATE / 131_072;
      let sum = 0;
      let weighted = 0;
      for (let i = Math.ceil(820 / bin); i * bin < 945; i++) {
        sum += power[i];
        weighted += power[i] * cents(i * bin, 880) ** 2;
      }
      return { width: Math.sqrt(weighted / sum), level: rms(left, 0.1, 2.9) };
    };
    const one = measure(1, 1);
    expect(one.width).toBeLessThan(1);
    // Two layers sit at the full detune, one each way.
    for (const detune of [0.3, 0.6, 1]) {
      expect(measure(2, detune).width / unisonCents(detune)).toBeCloseTo(1, 1);
    }
    // Three and four layers fill the space between them.
    const three = measure(3, 1);
    const four = measure(MAX_UNISON, 1);
    expect(three.width / unisonCents(1)).toBeCloseTo(Math.sqrt(2 / 3), 1);
    expect(four.width / unisonCents(1)).toBeCloseTo(0.76, 1);
    expect(unisonCents(1)).toBe(60);
    // The stack is about as loud as one layer.
    for (const stacked of [measure(2, 0.6), three, four]) {
      expect(Math.abs(level(stacked.level / one.level))).toBeLessThan(1.5);
    }
    // Without a stack the Detune knob does nothing.
    const still = render({ ...PLAIN, detune: 0 }, [note(0, 1)], 0.5).left;
    expect(render({ ...PLAIN, detune: 1 }, [note(0, 1)], 0.5).left).toEqual(still);
  });

  it('places the oscillators and the layers left and right with Spread', () => {
    // One oscillator alone stays in the middle.
    const alone = render({ ...PLAIN, spread: 1 }, [note(0, 2)], 1);
    expect(alone.left).toEqual(alone.right);
    const pair = { ...PLAIN, balance: 0.5, osc2Semi: 7 };
    const centred = render({ ...pair, spread: 0 }, [note(0, 2)], 1);
    expect(centred.left).toEqual(centred.right);
    // Two oscillators go to a side each: the note on the left, its fifth on the right.
    const wide = render({ ...pair, spread: 1 }, [note(0, 3)], 1.6);
    const [left, right] = [wide.left, wide.right].map((side) => spectrum(side, 4800, 65_536));
    const fifth = hz(76);
    expect(band(left, 430, 450)).toBeGreaterThan(1e6 * band(left, fifth - 10, fifth + 10));
    expect(band(right, fifth - 10, fifth + 10)).toBeGreaterThan(1e6 * band(right, 430, 450));
    // Halfway they lean to their sides.
    const half = render({ ...pair, spread: 0.5 }, [note(0, 3)], 1.6);
    const leaning = spectrum(half.left, 4800, 65_536);
    const lean = decibels(band(leaning, 430, 450) / band(leaning, fifth - 10, fifth + 10));
    expect(lean).toBeGreaterThan(3);
    expect(lean).toBeLessThan(12);
    // A stack alternates between the sides, so the two sides are different and equally loud.
    const stack = { ...PLAIN, balance: 0.5, unison: 4, detune: 0.6 };
    const stacked = render({ ...stack, spread: 1 }, [note(0, 3)], 2);
    expect(correlation(stacked.left, stacked.right, 0.1)).toBeLessThan(0.5);
    expect(Math.abs(level(rms(stacked.left, 0.1) / rms(stacked.right, 0.1)))).toBeLessThan(1.5);
    const narrow = render({ ...stack, spread: 0 }, [note(0, 3)], 2);
    expect(narrow.left).toEqual(narrow.right);
    expect(Math.abs(level(rms(stacked.left, 0.1) / rms(narrow.left, 0.1)))).toBeLessThan(2);
  });

  it.each([96, 103])('keeps aliasing low on note %i', (pitch) => {
    const fundamental = hz(pitch);
    const naive = new Float64Array(RATE);
    for (let i = 0, phase = 0; i < naive.length; i++) {
      phase = (phase + fundamental / RATE) % 1;
      naive[i] = 2 * phase - 1;
    }
    const reference = inharmonic(naive, fundamental, 12_000);
    const waves: KullervoValues[] = [
      { osc1Wave: 0 },
      { osc1Wave: 1, pulseWidth: 0.3 },
      { osc1Wave: 2 },
      { osc1Wave: 3 },
    ];
    for (const values of waves) {
      const { left } = render({ ...PLAIN, ...values }, [note(0, 3, pitch)], 1);
      // Where the ear is sharpest, and over the whole band, where the mirror images are
      // strongest just under half the sample rate
      const audible = inharmonic(left, fundamental, 12_000);
      expect(audible).toBeLessThan(-60);
      expect(audible).toBeLessThan(reference - 40);
      expect(inharmonic(left, fundamental, RATE / 2)).toBeLessThan(-40);
    }
  });

  it('adds a square an octave below with Sub and noise without a pitch', () => {
    const sub = render({ ...PLAIN, sub: 1 }, [note(0, 3)], 1.6);
    const power = spectrum(sub.left, 4800, 65_536);
    expect(band(power, 216, 224)).toBeGreaterThan(band(power, 436, 444) * 0.5);
    // A square: no power at twice its pitch but what the saw has there
    const plain = spectrum(render(PLAIN, [note(0, 3)], 1.6).left, 4800, 65_536);
    expect(band(power, 655, 665)).toBeGreaterThan(100 * band(plain, 655, 665));
    const noise = render({ ...SINE, noise: 1 }, [note(0, 3, LOW)], 1);
    const flat = spectrum(noise.left, 4800, 32_768);
    const [bass, treble] = [band(flat, 500, 1500), band(flat, 5000, 6000)];
    expect(Math.abs(decibels(bass / treble))).toBeLessThan(3);
    // Each note has noise of its own: two notes are 3 dB more in every band, where two copies
    // of one noise a moment apart would cancel in some bands and double in others.
    const two = render({ ...SINE, noise: 1 }, [note(0, 3, LOW), note(0, 3, LOW + 1)], 1);
    const doubled = spectrum(two.left, 4800, 32_768);
    for (const centre of [1000, 2667, 5333, 8000, 10_667]) {
      const gain = decibels(
        band(doubled, centre - 150, centre + 150) / band(flat, centre - 150, centre + 150),
      );
      expect(gain).toBeGreaterThan(1.5);
      expect(gain).toBeLessThan(4.5);
    }
  });
});

describe('Kullervo filter', () => {
  const bands = (values: KullervoValues) => {
    const { left } = render({ ...NOISE, ...values }, [note(0, 4, LOW)], 3);
    const power = spectrum(left, 4800, 131_072);
    return {
      pass: band(power, 100, 200) / 100,
      corner: band(power, 950, 1050) / 100,
      two: band(power, 3800, 4200) / 400,
      three: band(power, 7600, 8400) / 800,
    };
  };

  it('falls by 24 dB an octave above the cutoff', () => {
    const open = bands({ cutoff: 1 });
    expect(Math.abs(decibels(open.two / open.pass))).toBeLessThan(3);
    const closed = bands({});
    // Two octaves above the cutoff the four stages have taken 48 dB, and 24 more an octave on.
    expect(decibels(closed.two / closed.pass)).toBeLessThan(-46);
    expect(decibels(closed.two / closed.pass)).toBeGreaterThan(-52);
    expect(decibels(closed.three / closed.two)).toBeLessThan(-21);
    expect(decibels(closed.three / closed.two)).toBeGreaterThan(-27);
    // Without resonance the corner is the four stages at -3 dB each.
    expect(decibels(closed.corner / closed.pass)).toBeGreaterThan(-13.5);
    expect(decibels(closed.corner / closed.pass)).toBeLessThan(-10.5);
  });

  it('rings at the cutoff as Resonance rises and whistles there at the top', () => {
    const [none, some, much] = [0, 0.6, 0.9].map((resonance) => {
      const { corner, pass } = bands({ resonance });
      return decibels(corner / pass);
    });
    expect(some).toBeGreaterThan(none + 8);
    expect(much).toBeGreaterThan(some + 8);
    expect(much).toBeGreaterThan(none + 20);
    // At the top it oscillates by itself, in tune with the cutoff, and stays bounded.
    for (const frequency of [250, 1000, 4000]) {
      const found = whistle({ cutoff: cutoffPosition(frequency) });
      expect(Math.abs(cents(found, frequency))).toBeLessThan(5);
    }
    const { left } = render({ ...WHISTLE, cutoff: cutoffPosition(1000) }, [note(0, 3, LOW)], 2);
    expect(peak(left, 1)).toBeGreaterThan(0.1);
    expect(peak(left)).toBeLessThan(0.9);
    // Just under the top it rings and dies away.
    const ringing = render(
      { ...WHISTLE, resonance: 0.85, cutoff: cutoffPosition(1000), osc1Wave: 0 },
      [note(0, 3, LOW)],
      2,
    ).left;
    const ring = spectrum(ringing, RATE, 32_768);
    expect(band(ring, 950, 1050)).toBeLessThan(100 * band(ring, 400, 600));
  });

  it('moves the cutoff with the key, the envelope and the velocity by what the panel shows', () => {
    const base = { cutoff: cutoffPosition(500) };
    // Key follow: the cutoff is as set at middle C and follows the keys from there.
    expect(Math.abs(cents(whistle({ ...base, keyFollow: 1 }, 60), 500))).toBeLessThan(5);
    expect(Math.abs(cents(whistle({ ...base, keyFollow: 1 }, 72), 1000))).toBeLessThan(5);
    expect(Math.abs(cents(whistle({ ...base, keyFollow: 0.5 }, 36), 250))).toBeLessThan(5);
    expect(Math.abs(cents(whistle({ ...base, keyFollow: 0 }, 36), 500))).toBeLessThan(5);
    // The envelope: a quarter of the depth is two octaves at the top of the envelope.
    const held = { ...base, fAttack: 0, fSustain: 1 };
    expect(Math.abs(cents(whistle({ ...held, envDepth: 0.25 }), 2000))).toBeLessThan(5);
    expect(Math.abs(cents(whistle({ ...held, envDepth: -0.125 }), 250))).toBeLessThan(5);
    // At half sustain it holds half of that.
    expect(
      Math.abs(
        cents(
          whistle({ ...held, envDepth: 0.25, fDecay: decayPosition(0.05), fSustain: 0.5 }),
          1000,
        ),
      ),
    ).toBeLessThan(5);
    // Velocity: half the depth closes the filter by an octave at half velocity.
    expect(Math.abs(cents(whistle({ ...base, velCutoff: 0.5 }, LOW, 0.5), 250))).toBeLessThan(5);
    expect(Math.abs(cents(whistle({ ...base, velCutoff: 0.5 }, LOW, 1), 500))).toBeLessThan(5);
    expect(Math.abs(cents(whistle({ ...base, velCutoff: 0 }, LOW, 0.2), 500))).toBeLessThan(5);
  });

  it('sweeps with its own envelope, slowly where the pad wants it', () => {
    const dark = { ...PLAIN, cutoff: cutoffPosition(300) };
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
    // An attack of four seconds: the cutoff is still rising after two and has arrived after four.
    const slow = { ...held(250), envDepth: 0.25, fAttack: attackPosition(4) };
    const rising = render(slow, [note(0, 8, LOW)], 6).left;
    const found = (seconds: number) =>
      strongest(spectrum(rising, Math.round(seconds * RATE), 8192), 120, 4000);
    expect(found(1)).toBeGreaterThan(300);
    expect(found(1)).toBeLessThan(found(2));
    expect(found(2)).toBeLessThan(900);
    expect(Math.abs(cents(found(4.5), 1000))).toBeLessThan(10);
  });

  it('overdrives with Drive and stays clean without it', () => {
    const measure = (drive: number) => {
      const { left } = render({ ...SINE, drive }, [note(0, 3, 57)], 1.6);
      const power = spectrum(left, 4800, 65_536);
      return {
        third: decibels(band(power, 650, 670) / band(power, 210, 230)),
        level: rms(left, 0.1, 1.5),
      };
    };
    const [clean, warm, hot] = [0, 0.5, 1].map(measure);
    expect(clean.third).toBeLessThan(-100);
    expect(warm.third).toBeGreaterThan(-35);
    expect(hot.third).toBeGreaterThan(warm.third + 6);
    // The level is made up, so the knob changes the tone more than the loudness.
    expect(Math.abs(level(warm.level / clean.level))).toBeLessThan(6);
    expect(Math.abs(level(hot.level / clean.level))).toBeLessThan(6);
    // A full mix leans into the ladder without any Drive: a stack of pulses with the sub.
    const full = { ...PLAIN, osc1Wave: 1, osc2Wave: 1, balance: 0.5, sub: 1, osc2Fine: 0 };
    const { left } = render(full, [note(0, 3, 57)], 1);
    expect(finite(left)).toBe(true);
    expect(peak(left)).toBeLessThan(0.7);
  });

  it('takes the lows away with the high-pass, by 12 dB an octave', () => {
    const measure = (highPass: number, pitch: number) =>
      rms(render({ ...SINE, highPass }, [note(0, 2, pitch)], 1).left, 0.3, 0.9);
    const corner = highPassPosition(880);
    // At the corner it is 3 dB down, an octave under it 12 and two octaves under it 24.
    expect(level(measure(corner, 81) / measure(0, 81))).toBeCloseTo(-3, 0);
    expect(level(measure(corner, 69) / measure(0, 69))).toBeCloseTo(-12.3, 0);
    expect(level(measure(corner, 57) / measure(0, 57))).toBeCloseTo(-24, 0);
    expect(Math.abs(level(measure(corner, 105) / measure(0, 105)))).toBeLessThan(0.5);
    // At the bottom of its travel it is out of the path.
    const off = render(SINE, [note(0, 2, 33)], 0.5).left;
    expect(render({ ...SINE, highPass: 0 }, [note(0, 2, 33)], 0.5).left).toEqual(off);
    expect(level(measure(1, 45) / measure(0, 45))).toBeLessThan(-45);
  });

  it('stays finite and under full scale at the extremes', () => {
    const chord = [33, 45, 57, 64, 69, 76, 88, 100].map((pitch) => note(0, 1.4, pitch));
    for (const osc1Wave of [0, 1, 2, 3]) {
      for (const cutoff of [0, 0.5, 1]) {
        const values = {
          osc1Wave,
          osc2Wave: 1,
          cutoff,
          resonance: 1,
          drive: osc1Wave === 3 ? 0 : 1,
          highPass: cutoff,
          envDepth: 1,
          keyFollow: 1,
          lfoWave: 3,
          lfoRate: 1,
          lfoFilter: 1,
          lfoPitch: 1,
          lfoPw: 1,
          sub: 1,
          noise: 1,
          balance: 0.5,
          osc2Semi: 24,
          unison: 4,
          detune: 1,
          drift: 1,
          level: 6,
          ensembleType: 2,
          ensemble: 1,
          delayMix: 1,
          delayFeedback: 1,
          delayTime: 0,
          reverb: 1,
          reverbTime: 1,
        };
        const { left, right } = render(values, chord, 1.5);
        expect(finite(left) && finite(right)).toBe(true);
        expect(Math.max(peak(left), peak(right))).toBeLessThanOrEqual(1);
        expect(peak(left)).toBeGreaterThan(0.01);
      }
    }
  });
});

/** The ladder whistling at a cutoff that the envelope holds up */
function held(frequency: number): KullervoValues {
  return { ...WHISTLE, cutoff: cutoffPosition(frequency), fSustain: 1 };
}

describe('Kullervo envelopes and voices', () => {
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

  it('swells over many seconds where the attack is long', () => {
    const { left } = render({ ...SINE, aAttack: attackPosition(4) }, [note(0, 9)], 6);
    const full = rms(left, 4.5, 5.5);
    // The rise bends over towards the top: a quarter of the time is 40% and half is 67%.
    expect(rms(left, 0.95, 1.05) / full).toBeCloseTo(0.4, 1);
    expect(rms(left, 1.95, 2.05) / full).toBeCloseTo(0.67, 1);
    expect(rms(left, 3.9, 4) / full).toBeGreaterThan(0.97);
    expect(rms(left, 4.1, 4.3) / full).toBeCloseTo(1, 2);
    // A release of four seconds is 95% down after them.
    const tail = render({ ...SINE, aRelease: decayPosition(4) }, [note(0, 0.5)], 5).left;
    expect(rms(tail, 2.45, 2.55) / rms(tail, 0.3, 0.5)).toBeCloseTo(0.2, 1);
    expect(rms(tail, 4.45, 4.55) / rms(tail, 0.3, 0.5)).toBeCloseTo(0.05, 2);
  });

  it('ends a voice without sustain when its decay is over, though the key is down', () => {
    const values = { ...PLAIN, aDecay: decayPosition(0.05), aSustain: 0 };
    const { left, synth } = render(values, [note(0, 5)], 1);
    expect(peak(left, 0, 0.05)).toBeGreaterThan(0.05);
    expect(peak(left, 0.3)).toBe(0);
    expect(synth.sounding).toBe(0);
  });

  it('plays softer notes at the level that Velocity leaves them', () => {
    const quiet = render({ ...PLAIN, velLevel: 1 }, [note(0, 2, 45, { velocity: 0.5 })], 1).left;
    const loud = render({ ...PLAIN, velLevel: 1 }, [note(0, 2, 45)], 1).left;
    expect(rms(quiet, 0.2, 0.9) / rms(loud, 0.2, 0.9)).toBeCloseTo(0.25, 2);
    const half = render({ ...PLAIN, velLevel: 0.5 }, [note(0, 2, 45, { velocity: 0 })], 1).left;
    expect(rms(half, 0.2, 0.9) / rms(loud, 0.2, 0.9)).toBeCloseTo(0.5, 2);
    const same = render({ ...PLAIN, velLevel: 0 }, [note(0, 2, 45, { velocity: 0.5 })], 1).left;
    expect(rms(same, 0.2, 0.9)).toBeCloseTo(rms(loud, 0.2, 0.9), 3);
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
    const found = (pitch: number) => band(power, hz(pitch) - 2, hz(pitch) + 2);
    expect(found(48)).toBeLessThan(found(52) / 1000);
    expect(found(50)).toBeLessThan(found(52) / 1000);
    expect(found(64)).toBeGreaterThan(found(52) / 4);
  });

  it('glides between overlapping notes in the Glide time and holds the envelopes in Legato', () => {
    const values = {
      ...SINE,
      aDecay: decayPosition(0.08),
      aSustain: 0.3,
      glide: glidePosition(0.3),
    };
    const notes = [note(0, 0.5, 57), note(0.5, 1.4, 69, { slideFrom: 57 })];
    const legato = render({ ...values, voiceMode: 2 }, notes, 1.4).left;
    expect(Math.abs(bend(legato, 0.3, 0.49, 220).mean)).toBeLessThan(1);
    // The pitch moves in a straight line of semitones: half of the octave after half the time.
    expect(bend(legato, 0.645, 0.655, 220).mean).toBeCloseTo(600, -1.5);
    expect(bend(legato, 0.72, 0.73, 220).mean).toBeCloseTo(900, -1.5);
    const arrived = bend(legato, 0.81, 1.3, 440);
    expect(Math.abs(arrived.low)).toBeLessThan(1);
    expect(Math.abs(arrived.high)).toBeLessThan(1);
    // The envelope has fallen to its sustain and stays there through the second note.
    expect(peak(legato, 0.5, 0.56)).toBeLessThan(1.1 * peak(legato, 0.4, 0.49));

    // Mono glides the same way and starts the envelopes again.
    const mono = render({ ...values, voiceMode: 1 }, notes, 1.4).left;
    expect(bend(mono, 0.645, 0.655, 220).mean).toBeCloseTo(600, -1.5);
    expect(peak(mono, 0.5, 0.56)).toBeGreaterThan(2 * peak(mono, 0.4, 0.49));
    // No glide without a note to glide from, and none with Glide at zero.
    const detached = render(
      { ...values, voiceMode: 2 },
      [note(0, 0.5, 57), note(0.5, 1.4)],
      1,
    ).left;
    expect(Math.abs(bend(detached, 0.52, 0.9, 440).mean)).toBeLessThan(2);
    const instant = render({ ...values, voiceMode: 2, glide: 0 }, notes, 1).left;
    expect(Math.abs(bend(instant, 0.52, 0.9, 440).mean)).toBeLessThan(2);
    // A glide of two seconds is half way after one.
    const long = [note(0, 0.5, 57), note(0.5, 3, 69, { slideFrom: 57 })];
    const slow = render({ ...values, voiceMode: 2, glide: 1 }, long, 3).left;
    expect(bend(slow, 1.49, 1.51, 220).mean).toBeCloseTo(600, -1.5);
    for (const audio of [legato, mono]) {
      expect(jump(audio, 0.49, 0.6)).toBeLessThan(2.2 * jump(audio, 0, 0.4));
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
    const found = (pitch: number) => band(power, hz(pitch) - 6, hz(pitch) + 6);
    expect(found(57)).toBeLessThan(found(72) / 1000);
    expect(found(64)).toBeLessThan(found(72) / 1000);
  });
});

describe('Kullervo drift', () => {
  it('holds the pitch exactly without Drift and lets it wander within bounds with it', () => {
    const exact = bend(render(SINE, [note(0, 5, 81)], 4).left, 0.1, 3.9, 880);
    expect(Math.abs(exact.low)).toBeLessThan(0.2);
    expect(Math.abs(exact.high)).toBeLessThan(0.2);
    const limit = DRIFT_TRIM_CENTS + DRIFT_WANDER_CENTS;
    const full = bend(render({ ...SINE, drift: 1 }, [note(0, 5, 81)], 4).left, 0.1, 3.9, 880);
    expect(full.low).toBeGreaterThan(-limit - 0.2);
    expect(full.high).toBeLessThan(limit + 0.2);
    // It moves: by more than a cent over four seconds, and by less at half the knob.
    expect(full.high - full.low).toBeGreaterThan(1);
    const half = bend(render({ ...SINE, drift: 0.5 }, [note(0, 5, 81)], 4).left, 0.1, 3.9, 880);
    expect(half.high - half.low).toBeCloseTo((full.high - full.low) / 2, 0);
    expect(half.high - half.low).toBeLessThan(full.high - full.low);
  });

  it('gives every voice a tuning and a filter of its own', () => {
    // Eight notes in turn take the eight voices, each off by its own fixed amount.
    const notes = Array.from({ length: MAX_VOICES }, (_, i) => note(i, i + 0.4, 81));
    const { left } = render({ ...SINE, drift: 1 }, notes, MAX_VOICES);
    const offsets = notes.map(({ start }) => bend(left, start + 0.05, start + 0.39, 880).mean);
    const limit = DRIFT_TRIM_CENTS + DRIFT_WANDER_CENTS;
    for (const offset of offsets) expect(Math.abs(offset)).toBeLessThan(limit);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(2);
    // The cutoffs differ too, by up to a tenth of an octave or so each way.
    const whistles = { ...WHISTLE, cutoff: cutoffPosition(1000), drift: 1 };
    const low = notes.map(({ start, end }) => note(start, end, LOW));
    const whistled = render(whistles, low, MAX_VOICES).left;
    const cutoffs = low.map(({ start }) =>
      cents(strongest(spectrum(whistled, Math.round((start + 0.1) * RATE), 8192), 500, 2000), 1000),
    );
    for (const offset of cutoffs) {
      expect(Math.abs(offset)).toBeLessThan(1200 * DRIFT_CUTOFF_OCTAVES + 10);
    }
    expect(Math.max(...cutoffs) - Math.min(...cutoffs)).toBeGreaterThan(40);
  });

  it('drifts the same way in every render', () => {
    const values = { drift: 1, unison: 4, detune: 0.5, balance: 0.5, noise: 0.2, lfoWave: 4 };
    const notes = [note(0.1, 1, 57), note(0.3, 1.2, 64), note(0.5, 1.4, 72)];
    const first = render(values, notes, 2);
    const second = render(values, notes, 2);
    expect(second.left).toEqual(first.left);
    expect(second.right).toEqual(first.right);
    // And another Drift is another sound.
    const other = render({ ...values, drift: 0.9 }, notes, 2);
    expect(other.left).not.toEqual(first.left);
  });
});

describe('Kullervo LFO', () => {
  /** A square LFO of one hertz and a semitone: up for half a second, then down */
  const square = { ...SINE, lfoWave: 3, lfoRate: lfoPosition(1), lfoPitch: Math.sqrt(1 / 12) };
  /** A vibrato of six hertz and a semitone */
  const vibrato = { ...SINE, lfoWave: 1, lfoRate: lfoPosition(6), lfoPitch: Math.sqrt(1 / 12) };
  /** How far the pitch swings each way, in cents */
  const swing = (audio: Float32Array, from: number, to: number, reference = 880) => {
    const { low, high } = bend(audio, from, to, reference);
    return (high - low) / 2;
  };

  it('bends the pitch by the depth that the panel shows', () => {
    const { left } = render(square, [note(0, 3)], 1);
    expect(bend(left, 0.05, 0.45, 440).mean).toBeCloseTo(100, 0);
    expect(bend(left, 0.55, 0.95, 440).mean).toBeCloseTo(-100, 0);
    const deep = render({ ...square, lfoPitch: 1 }, [note(0, 3)], 1).left;
    expect(bend(deep, 0.05, 0.45, 440).mean).toBeCloseTo(1200, 0);
    // A sine swings both ways around the note.
    const round = render(vibrato, [note(0, 3, 81)], 1).left;
    expect(swing(round, 0.1, 0.9)).toBeCloseTo(100, -0.5);
    expect(Math.abs(bend(round, 1 / 6, 5 / 6, 880).mean)).toBeLessThan(3);
  });

  it('fades the vibrato in over the Fade in time of each note', () => {
    const values = { ...vibrato, lfoFade: fadePosition(1.2) };
    const notes = [note(0, 2, 81), note(2.5, 4.5, 81)];
    const { left } = render(values, notes, 4.5);
    for (const { start } of notes) {
      // Hardly any at first, half of it after half the time and all of it at the end.
      expect(swing(left, start + 0.02, start + 0.19)).toBeLessThan(8);
      const middle = swing(left, start + 0.51, start + 0.69);
      expect(middle).toBeGreaterThan(35);
      expect(middle).toBeLessThan(65);
      expect(swing(left, start + 1.25, start + 1.9)).toBeCloseTo(100, -0.5);
    }
    // Without a fade it is all there from the start.
    const immediate = render(vibrato, notes, 1).left;
    expect(swing(immediate, 0.02, 0.19)).toBeCloseTo(100, -0.5);
    // The fade works on the cutoff as well: the whistle of the ladder stays put at first.
    const sweep = {
      ...WHISTLE,
      cutoff: cutoffPosition(1000),
      lfoWave: 3,
      lfoRate: lfoPosition(4),
      lfoFilter: 0.25,
      lfoFade: fadePosition(2),
    };
    const whistled = render(sweep, [note(0, 4, LOW)], 3).left;
    const found = (seconds: number) =>
      strongest(spectrum(whistled, Math.round(seconds * RATE), 4096), 300, 3000);
    expect(Math.abs(cents(found(0.02), 1000))).toBeLessThan(40);
    // After the fade the square moves it an octave each way: up in the first eighth of a second.
    expect(cents(found(2.26), 1000)).toBeCloseTo(1200, -1.5);
    expect(cents(found(2.385), 1000)).toBeCloseTo(-1200, -1.5);
  });

  it('runs in time with the tempo and starts with the phrase', () => {
    // Eighth notes at 120 BPM: the square LFO is up for 125 ms and down for 125.
    const values = { ...square, lfoSync: 4 };
    const { left } = render(values, [note(0.37, 3)], 1.5, { bpm: 120 });
    for (const cycle of [0, 1, 2, 3]) {
      const start = 0.37 + cycle * 0.25;
      expect(bend(left, start + 0.01, start + 0.115, 440).mean).toBeCloseTo(100, -0.5);
      expect(bend(left, start + 0.135, start + 0.24, 440).mean).toBeCloseTo(-100, -0.5);
    }
    // At 90 BPM the same setting is slower.
    const slow = render(values, [note(0, 3)], 1, { bpm: 90 }).left;
    expect(bend(slow, 0.01, 0.155, 440).mean).toBeCloseTo(100, -0.5);
    expect(bend(slow, 0.18, 0.32, 440).mean).toBeCloseTo(-100, -0.5);
    // A whole note takes two seconds at 120 BPM.
    const bar = render({ ...values, lfoSync: 1 }, [note(0, 3)], 2.2).left;
    expect(bend(bar, 0.1, 0.9, 440).mean).toBeCloseTo(100, -0.5);
    expect(bend(bar, 1.1, 1.9, 440).mean).toBeCloseTo(-100, -0.5);
  });

  it('moves the pulse width and the filter', () => {
    const pulse = { ...PLAIN, osc1Wave: 1 };
    const still = render(pulse, [note(0, 3)], 1).left;
    const moving = render({ ...pulse, lfoRate: lfoPosition(2), lfoPw: 1 }, [note(0, 3)], 1).left;
    // A square has no second harmonic. A pulse of another width does.
    const second = (audio: Float32Array) => band(spectrum(audio, 4800, 32_768), 870, 890);
    expect(second(moving)).toBeGreaterThan(1000 * second(still));
    // The pulse of oscillator 2 moves a quarter of a cycle later, so the two never line up.
    // With a triangle LFO of one hertz, oscillator 1 on the left is widest after a quarter of a
    // second, when oscillator 2 on the right is a square, and the other way round a quarter on.
    const both = {
      ...pulse,
      osc2Wave: 1,
      balance: 0.5,
      spread: 1,
      lfoRate: lfoPosition(1),
      lfoPw: 0.5,
    };
    const pair = render(both, [note(0, 3)], 1);
    const even = (side: Float32Array, seconds: number) =>
      band(spectrum(side, Math.round(seconds * RATE) - 2048, 4096), 840, 920);
    expect(even(pair.left, 0.25)).toBeGreaterThan(10 * even(pair.right, 0.25));
    expect(even(pair.right, 0.5)).toBeGreaterThan(10 * even(pair.left, 0.5));
    const swept = {
      ...WHISTLE,
      cutoff: cutoffPosition(1000),
      lfoWave: 3,
      lfoRate: lfoPosition(1),
      lfoFilter: 0.25,
    };
    // A square LFO of one hertz and an octave: the cutoff is up for half a second, then down.
    const whistled = render(swept, [note(0, 3, LOW)], 1).left;
    const found = (seconds: number) =>
      strongest(spectrum(whistled, Math.round(seconds * RATE), 8192), 300, 3000);
    expect(Math.abs(cents(found(0.2), 2000))).toBeLessThan(10);
    expect(Math.abs(cents(found(0.7), 500))).toBeLessThan(10);
  });
});

describe('Kullervo effects', () => {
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
    // At another tempo and at another setting the echo comes at another time.
    const fast = render(values, [note(0, 0.05)], 1, { bpm: 150 }).left;
    expect(rms(fast, 0.2, 0.295)).toBeLessThan(dry / 1000);
    expect(rms(fast, 0.3, 0.36)).toBeGreaterThan(dry * 0.2);
    const quarter = render({ ...values, delayTime: 4 }, [note(0, 0.05)], 1, { bpm: 120 }).left;
    expect(rms(quarter, 0.2, 0.495)).toBeLessThan(dry / 1000);
    expect(rms(quarter, 0.5, 0.56)).toBeGreaterThan(dry * 0.2);
    // Turned down, the echoes are out of the sound altogether.
    const none = render({ ...values, delayMix: 0 }, [note(0, 0.05)], 1);
    expect(peak(none.left, 0.3)).toBe(0);
    expect(none.synth.finished).toBe(true);
  });

  it.each([
    ['chorus I', 0],
    ['chorus II', 1],
    ['the string ensemble', 2],
  ])('widens a centred sound with %s and keeps its level', (_, ensembleType) => {
    const dry = render(PLAIN, [note(0, 3)], 1.5);
    expect(dry.left).toEqual(dry.right);
    const wet = render({ ...PLAIN, ensembleType, ensemble: 1 }, [note(0, 3)], 1.5);
    let difference = 0;
    for (let i = 0; i < wet.left.length; i++) difference += (wet.left[i] - wet.right[i]) ** 2;
    expect(Math.sqrt(difference / wet.left.length)).toBeGreaterThan(0.3 * rms(wet.left));
    expect(Math.abs(level(rms(wet.left, 0.2) / rms(dry.left, 0.2)))).toBeLessThan(2.5);
    expect(Math.abs(level(rms(wet.left, 0.2) / rms(wet.right, 0.2)))).toBeLessThan(1.5);
    // Turned down it is out of the sound.
    const off = render({ ...PLAIN, ensembleType, ensemble: 0 }, [note(0, 3)], 0.5);
    expect(off.left).toEqual(dry.left.subarray(0, off.left.length));
  });

  it('has three kinds of chorus that differ, the ensemble the busiest', () => {
    // How fast the difference between the sides changes: the sweeps of the lines
    const movement = (ensembleType: number) => {
      const { left, right } = render({ ...SINE, ensembleType, ensemble: 1 }, [note(0, 5)], 4);
      const size = 2400;
      const sides: number[] = [];
      for (let from = RATE / 2; from + size <= left.length; from += size) {
        const [a, b] = [left, right].map((side) => rms(side, from / RATE, (from + size) / RATE));
        sides.push(level(a / b));
      }
      let turns = 0;
      for (let i = 2; i < sides.length; i++) {
        if ((sides[i] - sides[i - 1]) * (sides[i - 1] - sides[i - 2]) < 0) turns++;
      }
      return turns;
    };
    const [one, two, ensemble] = [0, 1, 2].map(movement);
    expect(one).toBeGreaterThan(1);
    expect(two).toBeGreaterThan(one);
    expect(ensemble).toBeGreaterThan(two);
  });

  it('rings on in a reverb that takes the Rev time to fall by 60 dB', () => {
    const tail = (seconds: number) => {
      const values = {
        ...PLAIN,
        aRelease: decayPosition(0.01),
        reverb: 0.5,
        reverbTime: reverbPosition(seconds),
      };
      return render(values, [note(0, 0.1, 69)], seconds + 1);
    };
    for (const seconds of [2, 4, 8]) {
      const { left, right } = tail(seconds);
      // From a quarter of the time to three quarters of it the tail falls by 30 dB.
      const a = seconds / 4;
      const b = (3 * seconds) / 4;
      const fall = (side: Float32Array) => level(rms(side, a, a + 0.2) / rms(side, b, b + 0.2));
      expect(fall(left)).toBeGreaterThan(24);
      expect(fall(left)).toBeLessThan(33);
      expect(fall(right)).toBeGreaterThan(24);
      expect(fall(right)).toBeLessThan(33);
    }
    const { left, right } = tail(4);
    // The two sides are different signals, and equally loud.
    expect(Math.abs(correlation(left, right, 0.3, 3))).toBeLessThan(0.3);
    expect(Math.abs(level(rms(left, 0.3, 3) / rms(right, 0.3, 3)))).toBeLessThan(2);
    // It is dense: no gap of 20 ms in the first second of the tail.
    for (let from = 0.25; from < 1.2; from += 0.02) {
      expect(rms(left, from, from + 0.02)).toBeGreaterThan(1e-4);
    }
    // The dry note is not touched: the first milliseconds are the same with and without.
    const dry = render({ ...PLAIN, aRelease: decayPosition(0.01) }, [note(0, 0.1, 69)], 0.2);
    expect(left.subarray(0, 480)).toEqual(dry.left.subarray(0, 480));
  });

  it('ends the tail of the reverb in silence, and sooner where it is short', () => {
    const run = (seconds: number) => {
      const values = {
        ...PLAIN,
        aRelease: decayPosition(0.01),
        reverb: 1,
        reverbTime: reverbPosition(seconds),
      };
      const { left, synth } = render(values, [note(0, 0.1)], 20);
      expect(synth.finished).toBe(true);
      let last = left.length - 1;
      while (last > 0 && left[last] === 0) last--;
      return last / RATE;
    };
    const short = run(1);
    const long = run(6);
    expect(short).toBeGreaterThan(1);
    expect(short).toBeLessThan(4.5);
    expect(long).toBeGreaterThan(2 * short);
    expect(long).toBeLessThan(15);
  });
});

describe('Kullervo controls', () => {
  it.each<[string, KullervoValues]>([
    ['the level', { level: -18 }],
    ['the cutoff', { cutoff: 0.3 }],
    ['the resonance', { resonance: 1 }],
    ['the drive', { drive: 1 }],
    ['the high-pass', { highPass: 0.6 }],
    ['the balance and the sub', { balance: 1, sub: 1, osc2Wave: 2 }],
    ['the spread', { balance: 0.5, spread: 1 }],
    ['the octave', { octave: 1 }],
    ['the detune and the drift', { detune: 1, drift: 1 }],
    ['the echo and the chorus', { delayMix: 1, ensemble: 1, delayFeedback: 1 }],
    ['the reverb', { reverb: 1, reverbTime: 1 }],
    ['the kind of chorus', { ensembleType: 2 }],
  ])('turns %s without a click', (_, change) => {
    const base = { ...SMOOTH, osc2Wave: 2, ensemble: 0.5 };
    const steady = jump(render(base, [note(0, 3, 57)], 1).left, 0.2, 0.9);
    const before = at(0.6, (synth) => synth.set(change));
    const turned = render(base, [note(0, 3, 57)], 1.4, { before }).left;
    const settled = jump(render({ ...base, ...change }, [note(0, 3, 57)], 1.4).left, 0.9, 1.4);
    // A click would be a move of about the level of the signal, ten times these or more.
    // The echo of a note comes in on top of it, which is no click either.
    expect(jump(turned, 0.59, 0.75)).toBeLessThan(2.5 * Math.max(steady, settled));
    // The control has arrived.
    expect(jump(turned, 0.9, 1.4)).toBeLessThan(1.5 * Math.max(steady, settled));
    expect(finite(turned)).toBe(true);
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

  it.each<[string, KullervoValues]>([
    ['the wave of oscillator 1', { osc1Wave: 0 }],
    ['the wave of oscillator 2', { osc2Wave: 1, balance: 0.5 }],
    ['the unison', { unison: 4, balance: 0.5 }],
  ])('switches %s under a short dip, not with a click', (_, change) => {
    // Oscillator 2 an octave up, so that the two do not cancel where their phases meet
    const base = { ...SMOOTH, osc2Wave: 2, osc2Semi: 12, balance: change.balance ?? 0 };
    const before = at(0.6, (synth) => synth.set(change));
    const switched = render(base, [note(0, 3, 57)], 1.2, { before }).left;
    const settled = render({ ...base, ...change }, [note(0, 3, 57)], 1.2).left;
    const old = render(base, [note(0, 3, 57)], 1.2).left;
    const limit = 1.3 * Math.max(jump(old, 0.2, 1.2), jump(settled, 0.2, 1.2));
    expect(jump(switched, 0.59, 0.7)).toBeLessThan(limit);
    // The old sound until the switch, the new one a few milliseconds later
    expect(rms(switched, 0.5, 0.59)).toBeCloseTo(rms(old, 0.5, 0.59), 5);
    // The oscillators meet at other phases on every start, so the level is only about the same.
    const ratio = rms(switched, 0.7, 1.2) / rms(settled, 0.7, 1.2);
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(1.4);
    // Two milliseconds after the switch the dip is at its bottom.
    expect(peak(switched, 0.6019, 0.6021)).toBeLessThan(0.15 * peak(old, 0.5, 0.59));
  });

  it('ignores controls that it does not have and values that are not numbers', () => {
    const before = at(0.2, (synth) =>
      synth.set({ nothing: 3, cutoff: Number.NaN, level: Infinity }),
    );
    const turned = render(PLAIN, [note(0, 3)], 0.6, { before });
    expect(turned.left).toEqual(render(PLAIN, [note(0, 3)], 0.6).left);
  });
});

describe('Kullervo note queue', () => {
  it('starts notes on the sample, whatever the block size, and repeats exactly', () => {
    const values = {
      unison: 2,
      drift: 0.5,
      ensemble: 0.4,
      delayMix: 0.3,
      reverb: 0.3,
      lfoWave: 4,
      lfoFilter: 0.3,
      aAttack: 0,
    };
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
    expect(first).toBeLessThan(0.25 * RATE + 4);
  });

  it('takes notes in any order and up to 1.5 seconds ahead', () => {
    const notes = [note(1.5, 1.7, 72), note(0.1, 0.3, 60), note(0.8, 1, 67)];
    const { left } = render(PLAIN, notes, 2);
    expect(peak(left, 0, 0.1)).toBe(0);
    expect(peak(left, 0.1, 0.3)).toBeGreaterThan(0.05);
    expect(peak(left, 0.6, 0.8)).toBe(0);
    expect(peak(left, 0.8, 1)).toBeGreaterThan(0.05);
    expect(peak(left, 1.3, 1.5)).toBe(0);
    expect(peak(left, 1.5, 1.7)).toBeGreaterThan(0.05);
  });

  it('forgets the notes that have not started on clear and lets the others end', () => {
    const notes = [note(0.1, 0.6, 60), note(0.9, 1.2, 67)];
    const before = at(0.3, (synth) => synth.clear());
    const { left, synth } = render(PLAIN, notes, 1.5, { before });
    expect(peak(left, 0.5, 0.6)).toBeGreaterThan(0.05);
    expect(peak(left, 0.85)).toBe(0);
    expect(synth.finished).toBe(true);
  });

  it('cuts everything within a few milliseconds on silence, the echoes and the reverb too', () => {
    const values = {
      ...SMOOTH,
      delayMix: 0.6,
      delayFeedback: 0.8,
      ensemble: 0.5,
      delayTime: 0,
      reverb: 0.8,
      reverbTime: 1,
    };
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

    // Notes that are added after the cut play, and nothing of the old tail comes back.
    const again = render(values, notes, 1.2, {
      before: at(0.6, (synth) => {
        synth.silence();
        synth.add([note(0.7, 0.9, 72)]);
      }),
    });
    expect(peak(again.left, 0.604, 0.7)).toBe(0);
    expect(peak(again.left, 0.71, 0.9)).toBeGreaterThan(0.02);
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
    expect(peak(left, 0.25, 0.3)).toBeGreaterThan(0.05);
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

describe('Kullervo cost', () => {
  it('renders eight voices of four layers with every effect many times faster than real time', () => {
    const values = {
      osc1Wave: 1,
      osc2Wave: 0,
      balance: 0.5,
      osc2Semi: 7,
      sub: 0.5,
      noise: 0.2,
      highPass: 0.2,
      unison: 4,
      detune: 0.5,
      drift: 0.5,
      lfoPw: 0.5,
      lfoPitch: 0.1,
      ensembleType: 2,
      ensemble: 0.5,
      delayMix: 0.3,
      reverb: 0.4,
    };
    const chord = [45, 52, 57, 60, 64, 67, 72, 76].map((pitch) => note(0, 10, pitch));
    const started = performance.now();
    const { synth, left } = render(values, chord, 4);
    const speed = 4000 / (performance.now() - started);
    expect(synth.sounding).toBe(8);
    expect(finite(left)).toBe(true);
    // About 30 on the machine it was written on, with other work running beside it. The bound
    // only catches a model that has become far slower, and leaves room for a slow test runner.
    expect(speed).toBeGreaterThan(4);
  });
});
