import { describe, expect, it } from 'vitest';
import { HalfBand, POLYPHONY } from './dsp.js';
import { INITIAL_VALUES, lfoHz, SYNC_NAMES, UKKO_PARAMS } from './params.js';
import {
  createUkko,
  decibels,
  hertz,
  maxStep,
  note,
  peak,
  pitchAt,
  random,
  RATE,
  render,
  rms,
  tone,
} from './test-helpers.js';

/** A sine from oscillator A alone, so that every step in the output is a fault */
const SINE = { aPos: 0, aLevel: 1 };
const sync = (name: (typeof SYNC_NAMES)[number]) => SYNC_NAMES.indexOf(name);
/** Knob position for a decay or release time */
const decay = (seconds: number) => Math.log(seconds / 0.005) / Math.log(2000);
/** Times at which the level passes a threshold upwards */
function onsets(audio: Float32Array, threshold: number, rate = RATE) {
  const found: number[] = [];
  const window = Math.round(0.005 * rate);
  let above = false;
  for (let i = 0; i + window <= audio.length; i += window) {
    const level = peak(audio, i / rate, (i + window) / rate, rate);
    if (level > threshold && !above) found.push(i / rate);
    above = level > threshold;
  }
  return found;
}

describe('Ukko pitch', () => {
  it.each([
    ['A4', {}, 69, 440],
    ['A1', {}, 33, 55],
    ['an octave up', { aOct: 1 }, 69, 880],
    ['two octaves down', { aOct: -2 }, 69, 110],
    ['a fifth and a quarter tone up', { aSemi: 7, aFine: 50 }, 69, 440 * 2 ** (7.5 / 12)],
    ['oscillator B', { aLevel: 0, bLevel: 1, bSemi: -5 }, 69, 440 * 2 ** (-5 / 12)],
    ['the sub an octave down', { aLevel: 0, subLevel: 1 }, 69, 220],
    ['the sub at the note', { aLevel: 0, subLevel: 1, subOct: 0 }, 45, 110],
  ] as const)('tunes %s', (_, values, pitch, expected) => {
    for (const rate of [48_000, 44_100]) {
      const { left } = render(values, [note(0, 1, pitch)], 0.8, { rate });
      const found = pitchAt(left, 0.5, expected * 0.98, expected * 1.02, { rate, span: 0.5 });
      expect(Math.abs(1200 * Math.log2(found / expected))).toBeLessThan(1);
    }
  });

  it('detunes a unison evenly around the note', () => {
    // 100 cents of detune: voices at -100, 0 and +100 cents
    const { left } = render({ ...SINE, aUni: 3, aDetune: 1 }, [note(0, 2)], 1.5);
    const at = (cents: number) => tone(left, 220 * 2 ** (cents / 1200), 0.4, 1.4);
    expect(decibels(at(-100) / at(0))).toBeGreaterThan(-3);
    expect(decibels(at(100) / at(0))).toBeGreaterThan(-3);
    expect(decibels(at(50) / at(0))).toBeLessThan(-25);
  });

  it('spreads a unison over the stereo image and keeps one voice in the middle', () => {
    const mono = render({ ...SINE, aUni: 3, aDetune: 0.5 }, [note(0, 1)], 0.5);
    expect(mono.right).toEqual(mono.left);
    const wide = render({ ...SINE, aUni: 3, aDetune: 0.5, spread: 1 }, [note(0, 1)], 0.5);
    const side = wide.left.map((x, i) => x - wide.right[i]);
    expect(rms(side, 0.1, 0.5)).toBeGreaterThan(0.3 * rms(wide.left, 0.1, 0.5));
    const single = render({ ...SINE, spread: 1 }, [note(0, 1)], 0.5);
    expect(single.right).toEqual(single.left);
  });
});

describe('Ukko filter', () => {
  const response = (values: Record<string, number>, hz: number) => {
    // Noise through the filter, measured in a third of an octave around a frequency
    const { left } = render({ aLevel: 0, noiseLevel: 1, ampA: 0, ...values }, [note(0, 3, 60)], 2);
    let sum = 0;
    for (let f = hz * 0.89; f < hz * 1.12; f *= 1.01) sum += tone(left, f, 0.2, 2) ** 2;
    return Math.sqrt(sum);
  };
  const cutoff = Math.log(1000 / 20) / Math.log(1000);

  it('offers low-pass slopes of 12 and 24 dB, band-pass, high-pass and notch', () => {
    const open = response({ fType: 0, cutoff: 1 }, 4000);
    const ratio = (fType: number, hz: number) =>
      decibels(response({ fType, cutoff, reso: 0.1 }, hz) / open);
    // Two octaves above a cutoff of 1 kHz
    expect(ratio(0, 4000)).toBeLessThan(-18);
    expect(ratio(0, 4000)).toBeGreaterThan(-30);
    expect(ratio(1, 4000)).toBeLessThan(-40);
    expect(ratio(0, 250)).toBeGreaterThan(-4);
    expect(ratio(1, 250)).toBeGreaterThan(-4);
    // High-pass: two octaves below
    expect(ratio(3, 250)).toBeLessThan(-18);
    expect(ratio(3, 4000)).toBeGreaterThan(-4);
    // Band-pass passes the cutoff and drops on both sides, by 6 dB an octave at this resonance.
    expect(ratio(2, 250)).toBeLessThan(ratio(2, 1000) - 5);
    expect(ratio(2, 4000)).toBeLessThan(ratio(2, 1000) - 5);
    // Notch removes the cutoff and passes both sides.
    expect(ratio(4, 1000)).toBeLessThan(ratio(4, 250) - 6);
    expect(ratio(4, 4000)).toBeGreaterThan(-4);
  });

  it('raises the cutoff with resonance and follows the keys', () => {
    const flat = response({ fType: 1, cutoff, reso: 0 }, 1000);
    const peaked = response({ fType: 1, cutoff, reso: 0.9 }, 1000);
    expect(decibels(peaked / flat)).toBeGreaterThan(10);

    const bright = (keyFollow: number, pitch: number) => {
      const { left } = render({ fType: 1, cutoff: 0.5, keyFollow }, [note(0, 1, pitch)], 0.6);
      return tone(left, hertz(pitch) * 8, 0.2, 0.6) / tone(left, hertz(pitch), 0.2, 0.6);
    };
    // With full key follow the eighth harmonic keeps its place against the cutoff.
    expect(decibels(bright(1, 72) / bright(1, 48))).toBeGreaterThan(-3);
    expect(decibels(bright(0, 72) / bright(0, 48))).toBeLessThan(-20);
  });

  it('opens with the modulation envelope and closes again', () => {
    const { left } = render(
      { fType: 1, cutoff: 0.3, modCut: 0.6, modA: 0, modD: decay(0.3), modS: 0 },
      [note(0, 1, 45)],
      1,
    );
    const harmonic = (at: number) => tone(left, 110 * 10, at, at + 0.05);
    expect(decibels(harmonic(0.01) / harmonic(0.6))).toBeGreaterThan(30);
  });
});

describe('Ukko LFOs', () => {
  // The first LFO swings the level from silence to full: one swell for each cycle.
  const tremolo = { ...SINE, l1Level: 1 };

  it.each([
    ['1/4', 150, 0.4],
    ['1/8', 120, 0.25],
    ['1/1', 240, 1],
    ['1/8T', 120, 1 / 6],
    ['1/4D', 120, 0.75],
    ['1/16', 100, 0.15],
    ['1/32', 60, 0.125],
  ] as const)('runs a cycle in %s at %i bpm', (division, bpm, period) => {
    const cycles = 6;
    const { left } = render(
      { ...tremolo, l1Sync: sync(division) },
      [note(0, 10, 69)],
      (cycles + 1 / 12) * period,
      { bpm },
    );
    const found = onsets(left, 0.25 * peak(left));
    expect(found).toHaveLength(cycles);
    found.forEach((time, i) => {
      if (i) expect(time - found[i - 1]).toBeCloseTo(period, 2);
    });
    // The cycle starts at the bottom of the shape and peaks in the middle.
    expect(peak(left, 0, 0.02 * period)).toBeLessThan(0.05 * peak(left));
    expect(peak(left, 0.45 * period, 0.55 * period)).toBeGreaterThan(0.95 * peak(left));
  });

  it('follows the Rate knob in Hz without a sync', () => {
    const l1Rate = 0.6;
    expect(lfoHz(l1Rate)).toBeCloseTo(2.76, 2);
    const { left } = render({ ...tremolo, l1Rate }, [note(0, 10, 69)], 3);
    const found = onsets(left, 0.25 * peak(left));
    expect(found.at(-1)! - found[0]).toBeCloseTo((found.length - 1) / lfoHz(l1Rate), 1);
    expect(found.length).toBeGreaterThanOrEqual(8);
  });

  it('starts the cycle again with each note, or runs on', () => {
    // The second note starts in the middle of a cycle of 0.5 s.
    const notes = [note(0, 0.7, 69), note(0.75, 2, 69)];
    const again = render({ ...tremolo, l1Sync: sync('1/4'), mode: 1 }, notes, 1.5).left;
    expect(peak(again, 0.75, 0.77)).toBeLessThan(0.05 * peak(again));
    expect(peak(again, 0.98, 1.02)).toBeGreaterThan(0.9 * peak(again));
    const free = render({ ...tremolo, l1Sync: sync('1/4'), l1Retrig: 0, mode: 1 }, notes, 1.5).left;
    // The free cycle is at its bottom at 1 s, whatever the notes do.
    expect(peak(free, 0.995, 1.005)).toBeLessThan(0.05 * peak(free));
    expect(peak(free, 1.24, 1.26)).toBeGreaterThan(0.9 * peak(free));
  });

  it('shapes the cycle as a triangle, saws, a square and seeded steps', () => {
    const full = peak(render(SINE, [note(0, 10, 69)], 0.5).left);
    const level = (l1Shape: number, at: number) => {
      const { left } = render({ ...tremolo, l1Shape, l1Sync: sync('1/1') }, [note(0, 10, 69)], 2);
      return peak(left, at * 2 - 0.01, at * 2 + 0.01) / full;
    };
    // Triangle: up to the middle of the cycle and down again
    expect(level(1, 0.25)).toBeCloseTo(0.5, 1);
    expect(level(1, 0.5)).toBeCloseTo(1, 1);
    expect(level(1, 0.75)).toBeCloseTo(0.5, 1);
    // Saw up and saw down
    expect(level(2, 0.25)).toBeCloseTo(0.25, 1);
    expect(level(2, 0.75)).toBeCloseTo(0.75, 1);
    expect(level(3, 0.25)).toBeCloseTo(0.75, 1);
    expect(level(3, 0.75)).toBeCloseTo(0.25, 1);
    // Square: full, then silent
    expect(level(4, 0.25)).toBeCloseTo(1, 1);
    expect(level(4, 0.75)).toBeCloseTo(0, 1);

    // Sample and hold: a new level for each cycle, the same ones on every render and note
    const steps = () =>
      render({ ...tremolo, l1Shape: 5, l1Sync: sync('1/16') }, [note(0, 10, 69)], 2).left;
    const first = steps();
    expect(steps()).toEqual(first);
    const levels = Array.from({ length: 12 }, (_, i) =>
      peak(first, i * 0.125 + 0.05, i * 0.125 + 0.12),
    );
    expect(new Set(levels.map((x) => x.toFixed(2))).size).toBeGreaterThan(8);
    const retriggered = render(
      { ...tremolo, l1Shape: 5, l1Sync: sync('1/16'), mode: 1 },
      [note(0, 0.9, 69), note(1, 2, 69)],
      2,
    ).left;
    for (let i = 0; i < 6; i++) {
      const from = i * 0.125 + 0.05;
      expect(peak(retriggered, 1 + from, 1.07 + from)).toBeCloseTo(
        peak(retriggered, from, from + 0.07),
        3,
      );
    }
  });

  it('bends the pitch and the cutoff with the second LFO', () => {
    // A square of 2 Hz, 2 semitones up and down. It starts on its high half.
    const { left } = render(
      {
        ...SINE,
        l2Shape: 4,
        l2Rate: Math.log(2 / 0.05) / Math.log(800),
        l2Pitch: Math.sqrt(2 / 24),
      },
      [note(0, 2, 69)],
      1,
    );
    const cents = (at: number) =>
      1200 * Math.log2(pitchAt(left, at, 380, 500, { span: 0.15 }) / 440);
    expect(cents(0.125)).toBeCloseTo(200, -1);
    expect(cents(0.375)).toBeCloseTo(-200, -1);
    expect(cents(0.625)).toBeCloseTo(200, -1);

    const swept = render(
      { fType: 1, cutoff: 0.45, l2Shape: 4, l2Sync: sync('1/4'), l2Cut: 0.6 },
      [note(0, 2, 45)],
      1,
    ).left;
    const harmonic = (at: number) => tone(swept, 110 * 12, at, at + 0.2);
    expect(decibels(harmonic(0.025) / harmonic(0.275))).toBeGreaterThan(40);
  });
});

describe('Ukko ramp', () => {
  const cents = (audio: Float32Array, at: number, low = 400, high = 950) =>
    1200 * Math.log2(pitchAt(audio, at, low, high, { span: 0.04 }) / 440);

  it('reaches its target after its length and stays there', () => {
    // One beat at 120 bpm is half a second.
    const { left } = render({ ...SINE, rLength: 2, rPitch: 12 }, [note(0, 2, 69)], 1.2);
    expect(Math.abs(cents(left, 0.03) - 72)).toBeLessThan(60);
    expect(Math.abs(cents(left, 0.25) - 600)).toBeLessThan(60);
    expect(Math.abs(cents(left, 0.47) - 1128)).toBeLessThan(60);
    for (const at of [0.55, 0.8, 1.1]) {
      expect(pitchAt(left, at, 860, 900, { span: 0.08 })).toBeCloseTo(880, 0);
    }
  });

  it.each([
    [0, 0.125],
    [2, 0.5],
    [3, 1],
    [4, 2],
    [6, 8],
    [8, 32],
  ])('takes its length %i from the tempo', (rLength, seconds) => {
    // At 240 bpm a bar is one second. The level rises in a straight line to the end of the ramp.
    const bpm = seconds > 2 ? 960 : 120;
    const span = (seconds * 120) / bpm;
    const { left } = render(
      { ...SINE, rLength, rLevel: 1, rCurve: -0.5 },
      [note(0, 99, 69)],
      1.25 * span,
      {
        bpm,
      },
    );
    const level = (at: number) => rms(left, (at - 0.02) * span, (at + 0.02) * span);
    const full = level(1.2);
    expect(level(0.25) / full).toBeCloseTo(0.25, 1);
    expect(level(0.5) / full).toBeCloseTo(0.5, 1);
    expect(level(0.98) / full).toBeGreaterThan(0.93);
    expect(level(1.1) / full).toBeCloseTo(1, 2);
  });

  it('falls to the note and bends with the curve', () => {
    const fall = render({ ...SINE, rLength: 2, rDir: 1, rPitch: 12 }, [note(0, 2, 69)], 1).left;
    expect(Math.abs(cents(fall, 0.03) - 1128)).toBeLessThan(60);
    expect(Math.abs(cents(fall, 0.25) - 600)).toBeLessThan(60);
    expect(pitchAt(fall, 0.7, 430, 450, { span: 0.08 })).toBeCloseTo(440, 0);

    // A late curve is still low in the middle, an early one already high.
    const late = render({ ...SINE, rLength: 2, rPitch: 12, rCurve: 1 }, [note(0, 2, 69)], 1).left;
    const early = render({ ...SINE, rLength: 2, rPitch: 12, rCurve: -1 }, [note(0, 2, 69)], 1).left;
    expect(Math.abs(cents(late, 0.25) - 75)).toBeLessThan(60);
    expect(Math.abs(cents(early, 0.25) - 1009)).toBeLessThan(60);
    expect(pitchAt(late, 0.7, 860, 900, { span: 0.08 })).toBeCloseTo(880, 0);
    expect(pitchAt(early, 0.7, 860, 900, { span: 0.08 })).toBeCloseTo(880, 0);
  });

  it('reaches up to four octaves', () => {
    const { left } = render({ ...SINE, rLength: 2, rPitch: 48 }, [note(0, 2, 33)], 1);
    expect(pitchAt(left, 0.8, 860, 900, { span: 0.08 })).toBeCloseTo(880, 0);
    const down = render({ ...SINE, rLength: 2, rPitch: -48 }, [note(0, 2, 93)], 1).left;
    expect(pitchAt(down, 0.8, 108, 112, { span: 0.2 })).toBeCloseTo(110, 0);
  });

  it('speeds the first LFO up', () => {
    // From quarters to sixteenths over one bar, in a straight line in octaves
    const { left } = render(
      { ...SINE, l1Level: 1, l1Sync: sync('1/4'), rLength: 4, rRate: 0.4 },
      [note(0, 9, 69)],
      4,
    );
    const found = onsets(left, 0.25 * peak(left));
    const gaps = found.slice(1).map((time, i) => time - found[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThanOrEqual(gaps[i - 1] + 0.006);
    expect(gaps[0]).toBeGreaterThan(0.35);
    // After the ramp the cycle is a sixteenth: 0.125 s.
    expect(gaps.at(-1)).toBeCloseTo(0.125, 2);
    expect(found.filter((time) => time > 2 && time < 3.99)).toHaveLength(16);
  });

  it('opens the filter, moves the position and brings noise in', () => {
    const swept = render(
      { fType: 1, cutoff: 0.2, rLength: 2, rCut: 0.6 },
      [note(0, 2, 45)],
      1,
    ).left;
    const harmonic = (at: number) => tone(swept, 110 * 16, at, at + 0.1);
    expect(decibels(harmonic(0.7) / harmonic(0.0))).toBeGreaterThan(40);

    // The Basic table from sine to saw: harmonics appear.
    const morphed = render({ aPos: 0, rLength: 2, rPos: 2 / 3 }, [note(0, 2, 45)], 1).left;
    const second = (at: number) =>
      tone(morphed, 220, at, at + 0.1) / tone(morphed, 110, at, at + 0.1);
    expect(second(0)).toBeLessThan(0.05);
    expect(second(0.7)).toBeCloseTo(0.5, 1);

    const noisy = render({ aLevel: 0, rLength: 2, rNoise: 1 }, [note(0, 2, 45)], 1).left;
    expect(rms(noisy, 0, 0.05)).toBeLessThan(0.02 * rms(noisy, 0.6, 1));
    expect(rms(noisy, 0.6, 1)).toBeGreaterThan(0.1);
  });

  it('starts again with each note but not with a legato note', () => {
    const values = { ...SINE, rLength: 2, rPitch: 12 };
    const notes = [note(0, 1, 69), note(1, 2, 69, { slideFrom: 69 })];
    const legato = render(values, notes, 1.5).left;
    expect(pitchAt(legato, 1.1, 860, 900, { span: 0.08 })).toBeCloseTo(880, 0);
    const mono = render({ ...values, mode: 1 }, notes, 1.5).left;
    expect(Math.abs(cents(mono, 1.25) - 600)).toBeLessThan(60);
  });
});

describe('Ukko envelopes', () => {
  it('starts and ends a note without a click', () => {
    const { left } = render(SINE, [note(0.01, 0.3)], 0.6);
    // A sine of 220 Hz at this level moves by 0.011 from sample to sample at most.
    const natural = 2 * Math.PI * (220 / RATE) * peak(left);
    expect(peak(left)).toBeGreaterThan(0.3);
    expect(maxStep(left)).toBeLessThan(1.3 * natural);
    expect(Math.abs(left[Math.round(0.01 * RATE) + 2])).toBeLessThan(0.01);
  });

  it('places an onset on the sample', () => {
    for (const start of [0.01, 0.010_03, 0.123_456]) {
      const { left } = render({ ...SINE, ampA: 0 }, [note(start, 1)], 0.2, { block: 128 });
      const first = left.findIndex((x) => x !== 0);
      const expected = Math.ceil(start * RATE - 0.5);
      expect(first).toBeGreaterThanOrEqual(expected);
      expect(first).toBeLessThanOrEqual(expected + 2);
    }
  });

  it('gives the same sound in blocks of any size', () => {
    const values = { ...SINE, l1Sync: sync('1/16'), l1Level: 0.5 };
    const whole = render(values, [note(0.0101, 0.2)], 0.4, { block: 128 }).left;
    for (const block of [16, 100, 4096]) {
      const parts = render(values, [note(0.0101, 0.2)], 0.4, { block }).left;
      // Modulation is computed at other moments, which moves the level by a few percent at most.
      let difference = 0;
      for (let i = 0; i < 19_200; i++)
        difference = Math.max(difference, Math.abs(parts[i] - whole[i]));
      expect(difference).toBeLessThan(0.04 * peak(whole));
      expect(rms(parts, 0, 0.4)).toBeCloseTo(rms(whole, 0, 0.4), 3);
    }
  });

  it('reaches silence after the release and then rests', () => {
    const release = 0.2;
    const { left, right, synth } = render({ ...SINE, ampR: decay(release) }, [note(0, 0.5)], 1.2);
    expect(rms(left, 0.4, 0.5)).toBeGreaterThan(0.2);
    // The release falls by 60 dB over its time.
    expect(decibels(rms(left, 0.59, 0.61) / rms(left, 0.4, 0.5))).toBeCloseTo(-30, -1);
    expect(peak(left, 0.5 + release + 0.03)).toBe(0);
    expect(peak(right, 0.5 + release + 0.03)).toBe(0);
    expect(synth.finished).toBe(true);
  });

  it('rises over the attack, falls to the sustain over the decay', () => {
    const attack = Math.log(0.2 / 0.001) / Math.log(8000);
    const { left } = render(
      { ...SINE, ampA: attack, ampD: decay(0.6), ampS: 0.25 },
      [note(0, 3)],
      2,
    );
    const full = peak(left);
    expect(peak(left, 0.09, 0.11) / full).toBeCloseTo(0.5, 1);
    expect(peak(left, 0.19, 0.22) / full).toBeCloseTo(1, 1);
    // 60 dB of the way from 1 to the sustain in 0.6 s
    expect(peak(left, 1.2, 1.25) / full).toBeCloseTo(0.25, 2);
    expect(peak(left, 1.9, 2) / full).toBeCloseTo(0.25, 2);
  });

  it('scales the level with velocity', () => {
    const level = (velocity: number) =>
      peak(render(SINE, [note(0, 1, 57, { velocity })], 0.5).left, 0.2);
    expect(level(1) / level(0.5)).toBeCloseTo(1 / 0.6, 1);
    expect(level(0)).toBeGreaterThan(0);
  });

  it('has no DC and never passes full scale', () => {
    for (const dCurve of [0, 1, 2, 3, 4]) {
      // A narrow pulse, which a distortion pushes to one side
      const values = {
        aTable: 3,
        aPos: 0.9,
        dCurve,
        dAmount: 0.8,
        fDrive: 0.5,
        subLevel: 1,
        subOct: 0,
      };
      const { left } = render(values, [note(0, 3, 33)], 2);
      let sum = 0;
      for (const x of left.subarray(RATE)) sum += x;
      expect(Math.abs(sum / RATE), `curve ${dCurve}`).toBeLessThan(1e-3);
      expect(rms(left, 1, 2)).toBeGreaterThan(0.05);
      const loud = render({ ...values, volume: 12, reso: 1, cutoff: 0.4 }, [note(0, 3, 33)], 1);
      expect(peak(loud.left)).toBeGreaterThan(0.9);
      expect(peak(loud.left)).toBeLessThanOrEqual(1);
    }
  });
});

describe('Ukko voices', () => {
  it('glides to an overlapping note without a new attack in the Legato mode', () => {
    // A glide of 0.18 s
    const values = { ...SINE, glide: 0.3, ampD: decay(0.3), ampS: 0.3 };
    const notes = [note(0, 1, 57), note(1, 2, 69, { slideFrom: 57 })];
    const { left } = render(values, notes, 2);
    expect(pitchAt(left, 0.8, 200, 240, { span: 0.1 })).toBeCloseTo(220, 0);
    const during = pitchAt(left, 1.05, 200, 460, { span: 0.03 });
    expect(during).toBeGreaterThan(250);
    expect(during).toBeLessThan(420);
    expect(pitchAt(left, 1.6, 420, 460, { span: 0.2 })).toBeCloseTo(440, 0);
    // The level stays at the sustain: no new attack.
    expect(peak(left, 1, 1.3)).toBeLessThan(1.1 * peak(left, 0.8, 1));
    expect(maxStep(left, 0.9, 1.3)).toBeLessThan(2 * Math.PI * (440 / RATE) * peak(left) * 1.3);
  });

  it('strikes each note again in the Mono mode and still glides', () => {
    const values = { ...SINE, mode: 1, glide: 0.3, ampD: decay(0.3), ampS: 0.3 };
    const notes = [note(0, 1, 57), note(1, 2, 69, { slideFrom: 57 })];
    const { left, synth } = render(values, notes, 1.5);
    expect(peak(left, 1, 1.1)).toBeGreaterThan(2.5 * peak(left, 0.8, 1));
    const during = pitchAt(left, 1.05, 200, 460, { span: 0.03 });
    expect(during).toBeGreaterThan(250);
    expect(during).toBeLessThan(420);
    expect(synth.sounding).toBe(1);
  });

  it('jumps to a note that does not overlap, and glides at once without a glide time', () => {
    const jump = render({ ...SINE, glide: 0.5 }, [note(0, 0.5, 57), note(0.6, 1.2, 69)], 1).left;
    expect(pitchAt(jump, 0.64, 400, 460, { span: 0.04 })).toBeCloseTo(440, -1);
    const instant = render(
      { ...SINE, glide: 0 },
      [note(0, 0.5, 57), note(0.5, 1.2, 69, { slideFrom: 57 })],
      1,
    ).left;
    expect(pitchAt(instant, 0.54, 400, 460, { span: 0.04 })).toBeCloseTo(440, -1);
  });

  it('replaces a note in the mono modes without a click', () => {
    for (const mode of [0, 1]) {
      const notes = Array.from({ length: 8 }, (_, i) => note(i * 0.1, i * 0.1 + 0.15, 57 + i));
      const { left, synth } = render({ ...SINE, mode, ampR: decay(0.4) }, notes, 1.4);
      const natural = 2 * Math.PI * (hertz(64) / RATE) * peak(left);
      expect(maxStep(left)).toBeLessThan(1.3 * natural);
      expect(synth.sounding).toBeLessThanOrEqual(1);
    }
  });

  it('plays chords in the Poly mode and replaces the oldest voice at the cap', () => {
    const chord = [57, 61, 64].map((pitch) => note(0, 1, pitch));
    const { left } = render({ ...SINE, mode: 2 }, chord, 0.6);
    for (const pitch of [57, 61, 64]) {
      expect(tone(left, hertz(pitch), 0.2, 0.6)).toBeGreaterThan(0.2);
    }
    // In a mono mode the last of the three is the only one.
    const one = render({ ...SINE, mode: 0 }, chord, 0.6).left;
    expect(tone(one, hertz(57), 0.2, 0.6)).toBeLessThan(0.01);

    const notes = Array.from({ length: 14 }, (_, i) => note(i * 0.02, 2, 45 + 2 * i));
    let most = 0;
    const many = render({ ...SINE, mode: 2, volume: -24 }, notes, 1, {
      before: (synth) => (most = Math.max(most, synth.sounding)),
    });
    expect(most).toBe(POLYPHONY);
    // The first notes made room for the last ones.
    expect(tone(many.left, hertz(45), 0.5, 1)).toBeLessThan(0.001);
    expect(tone(many.left, hertz(71), 0.5, 1)).toBeGreaterThan(0.01);
    // Eight sines: the steepest they get together
    const natural = 2 * Math.PI * (hertz(71) / RATE) * peak(many.left);
    expect(maxStep(many.left)).toBeLessThan(1.3 * natural);
  });

  it('forgets waiting notes on clear and lets the sounding one end', () => {
    const { left, synth } = render(SINE, [note(0, 0.3), note(0.5, 0.8), note(0.9, 1.2)], 1.4, {
      before: (ukko, time) => time > 0.1 && time < 0.11 && ukko.clear(),
    });
    expect(rms(left, 0.2, 0.3)).toBeGreaterThan(0.2);
    expect(peak(left, 0.45)).toBe(0);
    expect(synth.finished).toBe(true);
  });

  it('cuts all sound within a few milliseconds on silence', () => {
    for (const values of [SINE, { ...SINE, mode: 2, spaceMix: 0.6, spaceSize: 1, dAmount: 0.3 }]) {
      const { left, right, synth } = render(
        values,
        [note(0, 2), note(0.05, 2, 64), note(0.5, 2)],
        0.4,
        { before: (ukko, time) => time >= 0.2 && time < 0.2 + 128 / RATE && ukko.silence() },
      );
      expect(peak(left, 0.15, 0.2)).toBeGreaterThan(0.2);
      // The block at 0.2 s is the first to hear of it.
      expect(peak(left, 0.2 + 0.005)).toBe(0);
      expect(peak(right, 0.2 + 0.005)).toBe(0);
      expect(maxStep(left, 0.19, 0.21)).toBeLessThan(0.05);
      expect(synth.finished).toBe(true);
    }
  });

  it('plays a note that follows a silence at once', () => {
    const { left } = render(SINE, [note(0, 2)], 0.6, {
      before: (ukko, time) => {
        if (time < 0.2 || time >= 0.2 + 128 / RATE) return;
        ukko.silence();
        ukko.add([note(0.2, 0.5, 69)]);
      },
    });
    expect(tone(left, 440, 0.25, 0.45)).toBeGreaterThan(0.3);
    expect(tone(left, 220, 0.25, 0.45)).toBeLessThan(0.01);
    expect(maxStep(left, 0.19, 0.23)).toBeLessThan(0.06);
  });

  it('is finished only when the notes, the release and the reverb have ended', () => {
    const synth = createUkko(RATE, 120);
    synth.set({ ...INITIAL_VALUES, ...SINE, spaceMix: 0.5, spaceSize: 0.3 });
    expect(synth.finished).toBe(true);
    synth.add([note(0.1, 0.3)]);
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    let ended = -1;
    let last = 0;
    for (let i = 0; i < 12 * RATE; i += 128) {
      const time = i / RATE;
      if (synth.finished) {
        ended = time;
        break;
      }
      synth.render(left, right, time);
      if (peak(left) > 1e-4) last = time;
    }
    // The tail of the reverb sounds long after the note, and the synth waits for it.
    expect(last).toBeGreaterThan(0.8);
    expect(ended).toBeGreaterThan(last);
    expect(ended).toBeLessThan(8);
    synth.render(left, right, ended);
    expect(peak(left)).toBe(0);
  });

  it('takes notes in any order and starts a late one at once', () => {
    const synth = createUkko(RATE, 120);
    synth.set({ ...INITIAL_VALUES, ...SINE, mode: 2 });
    synth.add([note(0.3, 0.5, 69), note(0.1, 0.2, 57), note(-1, 0.05, 81)]);
    const left = new Float32Array(RATE);
    synth.render(left, new Float32Array(RATE), 0);
    expect(tone(left, 880, 0, 0.05)).toBeGreaterThan(0.1);
    expect(tone(left, 220, 0.1, 0.2)).toBeGreaterThan(0.2);
    expect(tone(left, 440, 0.3, 0.5)).toBeGreaterThan(0.2);
    expect(tone(left, 440, 0.1, 0.2)).toBeLessThan(0.01);
  });
});

describe('Ukko controls', () => {
  it('moves to new values without a click while a note sounds', () => {
    const changes: Record<string, number>[] = [
      { volume: -30 },
      { volume: 0, aLevel: 0.3 },
      { aLevel: 1, cutoff: 0.4 },
      { cutoff: 1, aTable: 8 },
      { aTable: 5 },
      { aTable: 9, fType: 3 },
      { fType: 2 },
      { fType: 4 },
      { fType: 0, aUni: 4, aDetune: 0.2 },
      { aUni: 1, subLevel: 1 },
      { subLevel: 0, spread: 1 },
      { spread: 0, spaceMix: 0.5 },
      { spaceMix: 0, dAmount: 0.2 },
      { dCurve: 1 },
      { dCurve: 3 },
      { dAmount: 0, aOct: 1 },
    ];
    let state: Record<string, number> = SINE;
    for (const change of changes) {
      const before = state;
      state = { ...state, ...change };
      // What the sound moves by from sample to sample before and after the change
      const natural = Math.max(
        maxStep(render(before, [note(0, 9, 45)], 0.3).left, 0.1),
        maxStep(render(state, [note(0, 9, 45)], 0.3).left, 0.1),
      );
      const { left } = render(before, [note(0, 9, 45)], 0.3, {
        before: (synth, time) => time >= 0.15 && time < 0.15 + 128 / RATE && synth.set(change),
      });
      expect(maxStep(left, 0.1), JSON.stringify(change)).toBeLessThan(1.5 * natural + 0.002);
    }
    // A change arrives within a few hundredths of a second.
    const { left } = render(SINE, [note(0, 9, 45)], 0.3, {
      before: (synth, time) =>
        time >= 0.15 && time < 0.15 + 128 / RATE && synth.set({ volume: -30 }),
    });
    expect(decibels(peak(left, 0.2) / peak(left, 0, 0.15))).toBeCloseTo(-24, 0);
  });

  it('keeps values inside their ranges and ignores unknown ones', () => {
    const synth = createUkko(RATE, 120);
    synth.set({ volume: 999, cutoff: -5, aTable: 99, nothing: 1, reso: Number.NaN });
    synth.add([note(0, 0.2)]);
    const left = new Float32Array(RATE / 2);
    synth.render(left, new Float32Array(RATE / 2), 0);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(peak(left)).toBeLessThanOrEqual(1);
  });

  it('stays finite and inside full scale with any controls', () => {
    const next = random(20261229);
    const patch = () =>
      Object.fromEntries(
        UKKO_PARAMS.map(({ id, min, max, options }) => {
          const value = min + next() * (max - min);
          return [id, options ? Math.round(value) : value];
        }),
      );
    for (let round = 0; round < 40; round++) {
      const notes = Array.from({ length: 6 }, () => {
        const start = next() * 0.5;
        return note(start, start + next() * 0.5, 24 + Math.floor(next() * 84), {
          velocity: next(),
          ...(next() < 0.3 && { slideFrom: 24 + Math.floor(next() * 84) }),
        });
      });
      const later = patch();
      const { left, right } = render(patch(), notes, 1, {
        bpm: 60 + next() * 140,
        rate: next() < 0.5 ? 48_000 : 44_100,
        before: (synth, time) => time > 0.4 && time < 0.41 && synth.set(later),
      });
      for (const channel of [left, right]) {
        expect(channel.every(Number.isFinite), `round ${round}`).toBe(true);
        expect(peak(channel)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('half-band filter', () => {
  it('passes the audible band and removes what would fold back', () => {
    const response = (hz: number) => {
      // A sine at twice the sample rate, down to the sample rate
      const filter = new HalfBand(8, 5.65);
      const out = new Float32Array(RATE / 4);
      for (let i = 0; i < out.length; i++) {
        const w = (2 * Math.PI * hz) / (2 * RATE);
        out[i] = filter.down(Math.sin(w * 2 * i), Math.sin(w * (2 * i + 1)));
      }
      const folded = hz > RATE / 2 ? RATE - hz : hz;
      return decibels(tone(out, folded, 0.05, 0.25));
    };
    expect(response(1000)).toBeCloseTo(0, 1);
    expect(response(16_000)).toBeGreaterThan(-1);
    for (const hz of [30_000, 34_000, 40_000, 47_000]) expect(response(hz)).toBeLessThan(-55);
  });

  it('doubles the rate without changing a tone', () => {
    const filter = new HalfBand(8, 5.65);
    const out = new Float32Array(RATE / 2);
    for (let i = 0; i < out.length / 2; i++) {
      filter.up(Math.sin((2 * Math.PI * 5000 * i) / RATE));
      out[2 * i] = filter.even;
      out[2 * i + 1] = filter.odd;
    }
    // Read at twice the rate, 5 kHz is where it was and its image at 43 kHz is gone.
    expect(decibels(tone(out, 5000 / 2, 0.05, 0.45))).toBeCloseTo(0, 1);
    expect(decibels(tone(out, 43_000 / 2, 0.05, 0.45))).toBeLessThan(-55);
  });
});
