import { describe, expect, it } from 'vitest';
import { engineValues } from '../engine.js';
import { portable } from '../portable.js';
import ukko from './engine.js';
import { P, RAMP_BEATS, SYNC_NAMES, UKKO_PARAMS } from './params.js';
import { UKKO_PROGRAMS } from './programs.js';
import { decibels, peak, render, rms } from './test-helpers.js';
import type { RenderOptions } from './test-helpers.js';

const BPM = 120;
const BEAT = 60 / BPM;
const byCategory = (category: string) => UKKO_PROGRAMS.filter((p) => p.category === category);
const program = (id: string) => UKKO_PROGRAMS.find((p) => p.id === id)!;

/** One note of a program, as long as the program is made for, with what follows it */
function play(
  id: string,
  {
    pitch = program(id).note,
    tail = 1,
    ...options
  }: { pitch?: number; tail?: number } & RenderOptions = {},
) {
  const { beats } = program(id);
  const hold = beats * BEAT;
  const { left, right } = render(
    engineValues(ukko, { program: id, values: {} }),
    [{ start: 0, end: hold, pitch, velocity: 1 }],
    hold + tail,
    { bpm: BPM, ...options },
  );
  return { left, right, hold };
}
/** Brightness: the frequency that the changes from sample to sample point to, in Hz */
function brightness(audio: Float32Array, from: number, to: number, rate = 48_000) {
  let energy = 0;
  let change = 0;
  for (let i = Math.floor(from * rate) + 1; i < to * rate; i++) {
    energy += audio[i] ** 2;
    change += (audio[i] - audio[i - 1]) ** 2;
  }
  return (Math.asin(Math.min(1, Math.sqrt(change / energy) / 2)) * rate) / Math.PI;
}

describe('Ukko programs', () => {
  it('offers a library of at least 40 programs in categories', () => {
    expect(ukko.programs).toBe(UKKO_PROGRAMS);
    expect(UKKO_PROGRAMS.length).toBeGreaterThanOrEqual(40);
    expect(byCategory('Wobble').length).toBeGreaterThanOrEqual(14);
    expect(byCategory('Riser').length).toBeGreaterThanOrEqual(12);
    for (const category of ['Bass', 'Lead', 'Pluck', 'Pad']) {
      expect(byCategory(category).length, category).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(UKKO_PROGRAMS.map(({ category }) => category))).toEqual(
      new Set(['Wobble', 'Arp', 'Riser', 'Bass', 'Lead', 'Pluck', 'Pad']),
    );
    expect(new Set(UKKO_PROGRAMS.map(({ id }) => id)).size).toBe(UKKO_PROGRAMS.length);
    expect(new Set(UKKO_PROGRAMS.map(({ name }) => name)).size).toBe(UKKO_PROGRAMS.length);
    // Programs of a category are listed together.
    const order = UKKO_PROGRAMS.map(({ category }) => category);
    expect(order.filter((category, i) => category !== order[i - 1])).toHaveLength(7);
    for (const { id, name, use } of UKKO_PROGRAMS) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(name.length).toBeGreaterThan(2);
      expect(use.length).toBeGreaterThan(10);
    }
  });

  it.each(UKKO_PROGRAMS.map((p) => [p.id, p] as const))(
    'keeps %s inside the ranges of the controls',
    (id, { values }) => {
      for (const [key, value] of Object.entries(values)) {
        const param = UKKO_PARAMS[P[key]];
        expect(param, `${id} sets the unknown control ${key}`).toBeDefined();
        expect(Number.isFinite(value), key).toBe(true);
        expect(value, key).toBeGreaterThanOrEqual(param.min);
        expect(value, key).toBeLessThanOrEqual(param.max);
        if (param.options) expect(Number.isInteger(value), key).toBe(true);
      }
      const all = engineValues(ukko, { program: id, values: {} });
      expect(Object.keys(all)).toHaveLength(UKKO_PARAMS.length);
      for (const param of UKKO_PARAMS) {
        // Nothing was limited on the way.
        expect(all[param.id]).toBe(portable(values[param.id] ?? param.initial));
      }
      // A turned control stays inside its range too.
      const turned = engineValues(ukko, { program: id, values: { cutoff: 9, aTable: -3.4 } });
      expect(turned.cutoff).toBe(1);
      expect(turned.aTable).toBe(0);
    },
  );

  it.each(UKKO_PROGRAMS.map((p) => [p.id, p] as const))(
    'renders %s finite, audible and at a level that sits in a mix',
    (id, { beats, note, category }) => {
      const { left, right, hold } = play(id);
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
      const loudest = decibels(Math.max(peak(left), peak(right)));
      // One note peaks near -12 dBFS, and nowhere near full scale.
      expect(loudest).toBeGreaterThan(-13.5);
      expect(loudest).toBeLessThan(-10.5);
      const span = category === 'Pluck' || beats <= 1 ? Math.min(hold, 0.25) : hold;
      expect(decibels(rms(left, 0, span))).toBeGreaterThan(-36);
      // An octave up or down stays under -3 dBFS too.
      if (beats <= 8) {
        for (const pitch of [note - 12, note + 12]) {
          const other = play(id, { pitch, tail: 0.2 });
          expect(decibels(peak(other.left)), `note ${pitch}`).toBeLessThan(-3);
          expect(decibels(peak(other.left)), `note ${pitch}`).toBeGreaterThan(-24);
        }
      }
    },
  );

  it('ends every program in silence after its note', () => {
    for (const { id, values } of UKKO_PROGRAMS) {
      const { left, hold } = play(id, { tail: 14 });
      // Even the longest release and reverb tail is over.
      expect(peak(left, hold + 13), id).toBe(0);
      expect(values.spaceSize ?? 0.4, id).toBeLessThanOrEqual(0.8);
    }
    // Every program renders its whole tail, which takes a slow runner longer than the default.
  }, 30_000);

  it('makes the first program a quarter-note wobble bass at -12 dBFS', () => {
    const [first] = UKKO_PROGRAMS;
    expect(first.category).toBe('Wobble');
    expect(SYNC_NAMES[first.values.l1Sync]).toBe('1/4');
    expect(ukko.monophonic?.(engineValues(ukko))).toBe(true);
    const { left } = play(first.id);
    expect(decibels(peak(left))).toBeGreaterThan(-13);
    expect(decibels(peak(left))).toBeLessThan(-11);
    // The filter opens and closes once in each beat: dark, bright, dark.
    for (let beat = 0; beat < 4; beat++) {
      const at = (part: number) =>
        brightness(left, (beat + part - 0.06) * BEAT, (beat + part + 0.06) * BEAT);
      expect(at(0.5)).toBeGreaterThan(3 * at(0.08));
      expect(at(0.5)).toBeGreaterThan(3 * at(0.92));
    }
    // The fundamental of A1 is there throughout.
    expect(decibels(rms(left, 0, 2))).toBeGreaterThan(-24);
  });

  it.each([
    ['thunder-wobble', 1],
    ['eighth-wub', 2],
    ['triplet-roll', 3],
    ['sixteenth-chop', 4],
    ['dotted-lurch', 4 / 3],
    ['half-time-sweep', 0.5],
    ['bear-growl', 2],
    ['yoi', 1],
    ['reese-wobble', 0.5],
    ['neuro-notch', 4 / 3],
    ['sub-wobble', 1],
    ['metal-jaw', 1.5],
  ])('wobbles %s %f times in a beat', (id, perBeat) => {
    const { left } = play(id);
    // Brightness and level in 64 steps of each cycle, added up over the cycles of two bars
    const cycle = BEAT / perBeat;
    const steps = 16;
    const sums = new Float64Array(steps);
    const levels = new Float64Array(steps);
    const cycles = Math.floor((4 * BEAT) / cycle);
    for (let c = 0; c < cycles; c++) {
      for (let step = 0; step < steps; step++) {
        const from = (c + step / steps) * cycle;
        sums[step] += brightness(left, from, from + cycle / steps);
        levels[step] += rms(left, from, from + cycle / steps);
      }
    }
    // The movement repeats with the cycle: it is far larger than what is left when the cycles are
    // laid over each other half a cycle apart.
    const swing = (values: Float64Array) =>
      (Math.max(...values) - Math.min(...values)) / Math.max(...values);
    expect(Math.max(swing(sums), swing(levels)), id).toBeGreaterThan(0.25);
  });

  it('gives the wobble basses a mono voice, a sub at the note and a synced LFO', () => {
    for (const { id, values } of byCategory('Wobble')) {
      expect(values.mode, id).toBe(0);
      expect(values.l1Sync, id).toBeGreaterThan(0);
      expect(values.l1Retrig, id).toBe(1);
      expect(values.subLevel, id).toBeGreaterThan(0);
      expect(values.subOct, id).toBe(0);
      const moves =
        Math.abs(values.l1Cut ?? 0) + Math.abs(values.l1Pos ?? 0) + Math.abs(values.l1Level ?? 0);
      expect(moves, id).toBeGreaterThan(0.2);
    }
  });

  it('speeds the accelerating wobble up from quarters to 32nds over two bars', () => {
    expect(program('accelerator').beats).toBe(8);
    const { left } = play('accelerator', { tail: 0.1 });
    // Times the sound turns from dark to bright, in steps of one cycle of the note, A1
    const step = 1 / 55;
    const values = Array.from({ length: Math.floor((8 * BEAT) / step) }, (_, i) =>
      Math.log(brightness(left, i * step, (i + 1) * step)),
    );
    const low = Math.min(...values);
    const range = Math.max(...values) - low;
    const openings: number[] = [];
    let dark = true;
    values.forEach((value, i) => {
      if (dark && value > low + 0.6 * range) openings.push(i * step);
      if (value > low + 0.6 * range) dark = false;
      else if (value < low + 0.4 * range) dark = true;
    });
    const within = (from: number, to: number) =>
      openings.filter((time) => time >= from * BEAT && time < to * BEAT).length;
    expect(within(0, 1)).toBe(1);
    expect(within(0, 4)).toBeLessThan(within(4, 8));
    expect(within(7, 8)).toBeGreaterThanOrEqual(5);
    expect(within(7, 8)).toBeLessThanOrEqual(8);
  });

  it('builds the risers on the ramp, over the note length they name', () => {
    for (const { id, values, beats } of byCategory('Riser')) {
      const ramped = ['rPitch', 'rCut', 'rPos', 'rNoise', 'rRate', 'rLevel'].some(
        (key) => values[key],
      );
      expect(ramped, id).toBe(true);
      // The ramp is as long as the note, or shorter for a hit.
      expect(RAMP_BEATS[values.rLength], id).toBeLessThanOrEqual(beats);
      if (beats >= 4 && id !== 'sub-drop') expect(RAMP_BEATS[values.rLength], id).toBe(beats);
    }
  });

  it.each([
    'uplifter-2',
    'uplifter-4',
    'uplifter-8',
    'pitch-riser-4',
    'pitch-riser-8',
    'reverse-swell',
    'tension-rise',
    'wobble-riser',
  ])('lets %s grow louder to the end of its note', (id) => {
    const { left, hold } = play(id, { tail: 0.5 });
    const level = (part: number) => rms(left, (part - 0.1) * hold, part * hold);
    expect(level(1)).toBeGreaterThan(1.25 * level(0.5));
    expect(level(0.5)).toBeGreaterThan(1.1 * level(0.15));
    // The loudest moment is at the end.
    expect(peak(left, 0.9 * hold, hold + 0.05)).toBeGreaterThan(0.9 * peak(left));
  });

  it.each([
    'uplifter-2',
    'uplifter-8',
    'pitch-riser-4',
    'pitch-riser-8',
    'tension-rise',
    'reverse-swell',
  ])('lets %s grow brighter to the end of its note', (id) => {
    const { left, hold } = play(id, { tail: 0.1 });
    const at = (part: number) => brightness(left, (part - 0.1) * hold, part * hold);
    expect(at(1)).toBeGreaterThan(1.5 * at(0.55));
    expect(at(0.55)).toBeGreaterThan(1.1 * at(0.15));
  });

  it.each(['downlifter-2', 'downlifter-4', 'sub-drop', 'laser-zap'])(
    'lets %s fall and fade',
    (id) => {
      const { left, hold } = play(id, { tail: 0.1 });
      const at = (part: number) => brightness(left, (part - 0.1) * hold, part * hold);
      expect(at(0.12)).toBeGreaterThan(1.5 * at(0.5));
      expect(at(0.5)).toBeGreaterThan(1.1 * at(1));
      expect(rms(left, 0, 0.1 * hold)).toBeGreaterThan(1.5 * rms(left, 0.9 * hold, hold));
    },
  );

  it('ends the sub drop on its note and leaves the impact a long tail', () => {
    const drop = play('sub-drop', { tail: 0.1 });
    let crossings = 0;
    const from = Math.round(1.5 * 48_000);
    const to = Math.round(2 * 48_000);
    for (let i = from + 1; i < to; i++) if (drop.left[i - 1] < 0 && drop.left[i] >= 0) crossings++;
    // G1 is 49 Hz.
    expect(crossings / 0.5).toBeCloseTo(49, -1);

    const impact = play('impact', { tail: 4 });
    expect(decibels(peak(impact.left, 0, 0.1))).toBeGreaterThan(-13.5);
    expect(decibels(peak(impact.left, 1, 1.5))).toBeGreaterThan(-45);
    expect(decibels(peak(impact.left, 1, 1.5))).toBeLessThan(-18);
  });

  it('moves the siren up and down around its note', () => {
    const { left } = play('siren', { tail: 0.1 });
    let high = 0;
    let low = Infinity;
    for (let at = 0.1; at < 3.9; at += 0.1) {
      const value = brightness(left, at, at + 0.1);
      high = Math.max(high, value);
      low = Math.min(low, value);
    }
    expect(high / low).toBeGreaterThan(1.4);
  });

  it('plays chords with the polyphonic programs', () => {
    for (const { id, values, category } of UKKO_PROGRAMS) {
      if (category === 'Pad' || category === 'Pluck') expect(values.mode, id).toBe(2);
      if (category === 'Bass' || category === 'Lead') expect(values.mode, id).not.toBe(2);
    }
    // A triad of a pad stays under full scale.
    const pad = engineValues(ukko, { program: 'northern-pad', values: {} });
    const { left } = render(
      pad,
      [60, 64, 67].map((pitch) => ({ start: 0, end: 3, pitch, velocity: 1 })),
      4,
    );
    expect(decibels(peak(left))).toBeLessThan(-3);
    expect(decibels(peak(left))).toBeGreaterThan(-18);
  });

  it('renders the heaviest program with four held voices many times faster than real time', () => {
    // The slowest of all programs with four voices, as measured for the README
    const heavy = { ...engineValues(ukko, { program: 'reese-wobble', values: {} }), mode: 2 };
    const notes = [48, 55, 60, 64].map((pitch) => ({ start: 0, end: 9, pitch, velocity: 1 }));
    render(heavy, notes, 1);
    const started = performance.now();
    const seconds = 4;
    render(heavy, notes, seconds);
    const speed = (seconds * 1000) / (performance.now() - started);
    // 57 times on the machine it was measured on. The limit leaves room for a slow test machine.
    expect(speed).toBeGreaterThan(8);
  });
});
