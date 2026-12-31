import { describe, expect, it } from 'vitest';
import { arpeggiate } from '../../../shared/articulation.js';
import { eachSpectrum } from '../../../tools/spectrum.js';
import { engineValues } from '../engine.js';
import ukko from './engine.js';
import { INITIAL_VALUES } from './params.js';
import { UKKO_PROGRAMS } from './programs.js';
import {
  decibels,
  hertz,
  inharmonic,
  maxStep,
  note,
  peak,
  RATE,
  render,
  rms,
  tone,
} from './test-helpers.js';

const hz = (value: number) => Math.log(value / 20) / Math.log(1000);
/** A saw over a sub at the same note, as the wobble basses have them */
const BASS = {
  aLevel: 0.9,
  subLevel: 0.84,
  subOct: 0,
  fMode: 1,
  volume: -10,
  l1Sync: 12,
};
const CLASSIC = { ...BASS, fMode: 0 };
const NOTES = [28, 33, 40, 45];
const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

/** Levels of the fundamental in dB, three periods at a time */
function fundamentals(audio: Float32Array, pitch: number, from: number, to: number) {
  const span = 3 / hertz(pitch);
  const found: number[] = [];
  for (let at = from; at < to; at += 0.02)
    found.push(decibels(tone(audio, hertz(pitch), at, at + span)));
  return found;
}

/** The cutoff knob from closed to open and back in three seconds, 60 steps in a second */
function turned(values: Record<string, number>, pitch: number) {
  let next = 0;
  return render({ ...values, cutoff: 0 }, [note(0, 3.2, pitch)], 3.2, {
    before: (synth, time) => {
      if (time < next) return;
      synth.set({ cutoff: Math.max(0, 1 - Math.abs(time - 1.6) / 1.5) });
      next += 1 / 60;
    },
  }).left;
}

describe('Ukko steady filter', () => {
  it('keeps the level even over the whole range of the cutoff', () => {
    for (const pitch of NOTES) {
      for (const [reso, fDrive] of [
        [0.3, 0],
        [0.6, 0.5],
        [1, 0],
        [1, 1],
      ]) {
        const levels: number[] = [];
        for (let octave = 0; octave <= 8.25; octave += 0.75) {
          const { left } = render(
            { ...BASS, cutoff: hz(60 * 2 ** octave), reso, fDrive },
            [note(0, 0.6, pitch)],
            0.6,
          );
          levels.push(decibels(rms(left, 0.3, 0.6)));
          expect(decibels(peak(left)), `note ${pitch}`).toBeLessThan(-3);
        }
        expect(spread(levels), `note ${pitch}, resonance ${reso}, drive ${fDrive}`).toBeLessThan(3);
      }
    }
  });

  it('holds the sub while the filter wobbles, also through the distortion', () => {
    const swing = (values: Record<string, number>, pitch: number) => {
      const { left } = render(values, [note(0, 1.2, pitch)], 1.2);
      return spread(fundamentals(left, pitch, 0.3, 1.1));
    };
    for (const pitch of [28, 45]) {
      const wobble = { cutoff: hz(200), reso: 0.8, l1Cut: 0.5, dAmount: 0.3 };
      expect(swing({ ...BASS, ...wobble }, pitch)).toBeLessThan(4);
      // What the steady filter is there for
      expect(swing({ ...CLASSIC, ...wobble }, pitch)).toBeGreaterThan(10);
      // The LFO moves the level of the rest, and velocity the sub half as far.
      expect(swing({ ...BASS, ...wobble, l1Level: 1 }, pitch)).toBeLessThan(4);
    }
  });

  it('takes a turn of the knob from end to end without a jump, a peak or a hole', () => {
    for (const pitch of [28, 45]) {
      for (const [reso, l1Cut] of [
        [0.8, 0],
        [0.8, 0.5],
        [1, 1],
      ]) {
        const left = turned({ ...BASS, reso, l1Cut, fDrive: 0.35 }, pitch);
        const levels: number[] = [];
        for (let at = 0.2; at < 2.9; at += 0.1) levels.push(decibels(rms(left, at, at + 0.2)));
        expect(spread(levels)).toBeLessThan(3);
        expect(spread(fundamentals(left, pitch, 0.2, 3))).toBeLessThan(4);
        expect(decibels(peak(left))).toBeLessThan(-3);
        // No step between samples that an open filter would not make by itself
        const open = render(
          { ...BASS, reso, fDrive: 0.35, cutoff: 1 },
          [note(0, 1, pitch)],
          1,
        ).left;
        expect(maxStep(left, 0.05, 3.1)).toBeLessThan(1.3 * maxStep(open, 0.05, 0.95));
      }
    }
  });

  it('limits what resonance does to the harmonic at the cutoff', () => {
    const open = render({ ...BASS, subLevel: 0, cutoff: 1, reso: 0 }, [note(0, 1, 33)], 1).left;
    const lift = (values: Record<string, number>) => {
      const lifts: number[] = [];
      for (const k of [3, 5, 9, 16, 30, 60]) {
        const { left } = render({ ...values, cutoff: hz(55 * k), reso: 1 }, [note(0, 1, 33)], 1);
        lifts.push(decibels(tone(left, 55 * k, 0.4, 1) / tone(open, 55 * k, 0.4, 1)));
      }
      return Math.max(...lifts);
    };
    expect(lift(BASS)).toBeLessThan(10);
    expect(lift(BASS)).toBeGreaterThan(3);
    expect(lift(CLASSIC)).toBeGreaterThan(18);
  });

  it('still wobbles with the cutoff at its highest and closes at its lowest', () => {
    const bright = (cutoff: number) => {
      const { left } = render(
        { ...BASS, cutoff, reso: 0.3, l1Cut: 0.5, l1Sync: 6 },
        [note(0, 2, 33)],
        2,
      );
      const top = (at: number) => tone(left, 55 * 20, at - 0.04, at + 0.04);
      return decibels(top(1.25) / top(1.46));
    };
    expect(bright(1)).toBeGreaterThan(12);
    const closed = render({ ...BASS, cutoff: 0, l1Cut: 0.2 }, [note(0, 1, 33)], 1).left;
    expect(decibels(tone(closed, 55 * 4, 0.4, 1) / tone(closed, 55, 0.4, 1))).toBeLessThan(-40);
  });

  it('folds less of its drive back into the audible band than the classic filter', () => {
    const folded = (values: Record<string, number>) => {
      const { left } = render(
        { ...values, cutoff: hz(3000), reso: 0.3, fDrive: 1 },
        [note(0, 1, 45)],
        1,
      );
      return decibels(inharmonic(left, 110, 15_000));
    };
    expect(folded(BASS)).toBeLessThan(-64);
    expect(folded(BASS)).toBeLessThan(folded(CLASSIC) - 5);
  });

  it('brings the lows of the oscillators back where there is no sub', () => {
    const low = (subLevel: number) => {
      const { left } = render({ ...BASS, subLevel, cutoff: 1 }, [note(0, 1, 33)], 1);
      return decibels(tone(left, 55, 0.4, 1));
    };
    expect(low(0)).toBeGreaterThan(low(0.84) - 6);
  });

  it('changes between the two behaviors without a click', () => {
    const { left } = render({ ...CLASSIC, cutoff: hz(500), reso: 0.3 }, [note(0, 1, 33)], 1, {
      before: (synth, time) => {
        if (time > 0.4) synth.set({ fMode: 1 });
        if (time > 0.7) synth.set({ fMode: 0 });
      },
    });
    expect(maxStep(left, 0.35, 0.95)).toBeLessThan(1.3 * maxStep(left, 0.1, 0.35));
    expect(decibels(rms(left, 0.5, 0.65))).toBeGreaterThan(-24);
  });

  it('lets harder notes open either filter', () => {
    for (const fMode of [0, 1]) {
      const top = (velocity: number, velCut: number) => {
        const { left } = render(
          { ...BASS, fMode, cutoff: hz(400), velCut },
          [note(0, 1, 33, { velocity })],
          1,
        );
        return decibels(tone(left, 55 * 20, 0.4, 1) / tone(left, 55, 0.4, 1));
      };
      expect(top(1, 0.5) - top(0.5, 0.5)).toBeGreaterThan(top(1, 0) - top(0.5, 0) + 8);
      // The usual velocity of 96 leaves the cutoff where the knob has it.
      expect(top(96 / 127, 0.5)).toBeCloseTo(top(96 / 127, 0), 5);
    }
  });
});

/** Brightness every 5 ms: the middle of the spectrum from 150 Hz to 6 kHz, in octaves */
function brightness(left: Float32Array, right: Float32Array) {
  const found: number[] = [];
  const width = RATE / 1024;
  eachSpectrum(left, right, 1024, 240, (i, a, b) => {
    let sum = 0;
    let weighted = 0;
    for (let k = Math.round(150 / width); k < 6000 / width; k++) {
      const level = Math.sqrt(a[k] + b[k]);
      sum += level;
      weighted += level * Math.log2(k * width);
    }
    found[i] = weighted / (sum || 1);
  });
  return found;
}

/** How far the brightness swings to each side at a number of cycles in a bar */
function swing(values: readonly number[], perBar: number, bars: number) {
  let re = 0;
  let im = 0;
  let sum = 0;
  for (let bar = 0; bar < bars; bar++) {
    re = 0;
    im = 0;
    for (let i = 0; i < 400; i++) {
      const x = values[bar * 400 + i];
      re += x * Math.cos((2 * Math.PI * perBar * i) / 400);
      im += x * Math.sin((2 * Math.PI * perBar * i) / 400);
    }
    sum += Math.hypot(re, im) / 200;
  }
  return sum / bars;
}

const NEW = UKKO_PROGRAMS.filter(({ values }) => values.fMode === 1);

/** Two bars at 120 bpm: a held note, or the notes that the arpeggiator makes of a chord */
function play(id: string, startBeat = 0, beats = 8) {
  const values = engineValues(ukko, { program: id, values: {} });
  const arpeggio = ukko.arpeggio?.(values);
  const range = { start: startBeat * 480, end: (startBeat + beats) * 480 };
  const held = [33, 40, 45].map((pitch) => ({ tick: 0, duration: 32 * 480, pitch, velocity: 96 }));
  const notes = arpeggio
    ? [...arpeggiate(held, 480, range, arpeggio)]
    : [{ ...held[0], tick: range.start, duration: range.end - range.start }];
  return render(
    values,
    notes.map(({ tick, duration, pitch, velocity }) => ({
      start: (tick - range.start) / 960,
      end: (tick + duration - range.start) / 960,
      pitch,
      velocity: velocity / 127,
      beat: tick / 480,
    })),
    beats / 2,
  );
}

describe('Ukko steady wobbles', () => {
  it('has wobble basses and arpeggios on the steady filter', () => {
    const count = (category: string) => NEW.filter((p) => p.category === category).length;
    expect(count('Wobble')).toBeGreaterThanOrEqual(5);
    expect(count('Arp')).toBeGreaterThanOrEqual(4);
    // No two move alike and sound alike.
    const kinds = NEW.map(({ values }) => `${values.l1Motion} ${values.aTable} ${values.fType}`);
    expect(new Set(kinds).size).toBe(NEW.length);
  });

  it('opens Steady Wub on each sixteenth as far as real wobble basses do, and never twice alike', () => {
    const { left, right } = play('steady-wub');
    const values = brightness(left, right);
    expect(swing(values, 16, 2)).toBeGreaterThan(0.5);
    expect(swing(values, 16, 2)).toBeLessThan(0.8);
    const sorted = [...values].sort((a, b) => a - b);
    const range = sorted[Math.floor(0.95 * 800)] - sorted[Math.floor(0.05 * 800)];
    expect(range).toBeGreaterThan(2);
    expect(range).toBeLessThan(3);
    const tops = Array.from({ length: 16 }, (_, i) =>
      Math.max(...values.slice(i * 25, (i + 1) * 25)),
    );
    tops.slice(1).forEach((top, i) => expect(Math.abs(top - tops[i])).toBeGreaterThan(0.05));
    expect(spread(tops)).toBeGreaterThan(1);
  });

  it.each(NEW.map(({ id, category }) => [id, category] as const))(
    'moves %s by more than an octave and a half over a sub that stays',
    (id, category) => {
      const { left, right } = play(id);
      const sorted = brightness(left, right).sort((a, b) => a - b);
      const range = sorted[Math.floor(0.95 * 800)] - sorted[Math.floor(0.05 * 800)];
      expect(range).toBeGreaterThan(1.5);
      expect(range).toBeLessThan(3);
      if (category === 'Wobble')
        expect(spread(fundamentals(left, 33, 0.2, 3.8)), id).toBeLessThan(3.5);
    },
  );

  it('keeps the new programs under control over the whole range of the cutoff', () => {
    for (const { id, values, note: pitch } of NEW) {
      const levels: number[] = [];
      for (const cutoff of [0, 0.25, 0.5, 0.75, 1]) {
        const { left } = render(
          { ...INITIAL_VALUES, ...values, cutoff },
          [note(0, 1, pitch, { beat: 0 })],
          1,
        );
        levels.push(decibels(rms(left, 0.1, 1)));
        expect(decibels(peak(left)), id).toBeLessThan(-8);
      }
      expect(spread(levels), id).toBeLessThan(5);
    }
  });

  it('plays a bar the same whether the song starts there or runs into it', () => {
    for (const id of ['steady-wub', 'wub-climb', 'wub-answer']) {
      const all = play(id, 0, 8);
      const through = brightness(all.left, all.right);
      const from = play(id, 3, 5);
      const jumped = brightness(from.left, from.right).slice(20, 460);
      const apart = (beat: number) =>
        jumped.reduce((sum, x, i) => sum + Math.abs(x - through[beat * 100 + 20 + i]), 0) / 440;
      expect(apart(3), id).toBeLessThan(0.25);
      expect(apart(3), id).toBeLessThan(0.6 * apart(2));
    }
  });
});
