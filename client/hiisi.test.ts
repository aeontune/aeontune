import { describe, expect, it } from 'vitest';
import { hiisiValues } from './engines/hiisi/params.js';
import type { Synth } from './engines/wasm-synth.js';
import { DiodeLadder, Hiisi } from './hiisi.js';
import type { HiisiNote } from './hiisi.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';

const RATE = 48_000;
/** `engines/hiisi/wasm.test.ts` runs these tests again with the version in Rust. */
let create = (rate: number): Synth<HiisiNote> => new Hiisi(rate);
export function useEngine(engine: typeof create) {
  create = engine;
}
const note = (start: number, end: number, patch: Partial<HiisiNote> = {}): HiisiNote => ({
  start,
  end,
  pitch: 45,
  accent: false,
  slide: false,
  level: 1,
  ...patch,
});

function render(
  notes: HiisiNote[],
  seconds: number,
  knobs: Partial<Tb303Settings> = {},
  rate = RATE,
) {
  const synth = create(rate);
  synth.set(hiisiValues(knobs));
  synth.add(notes);
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 128) {
    const block = out.subarray(i, i + 128);
    synth.render(block, block, i / rate);
  }
  return out;
}
const peak = (audio: Float32Array, from: number, to: number) => {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * RATE));
  for (let i = Math.floor(from * RATE); i < end; i++) max = Math.max(max, Math.abs(audio[i]));
  return max;
};
/** Level of one frequency in a Hann window */
function level(audio: Float32Array, hz: number, from: number, to: number, rate = RATE) {
  const start = Math.round(from * rate);
  const size = Math.round((to - from) * rate);
  let re = 0;
  let im = 0;
  for (let i = 0; i < size; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    const w = (2 * Math.PI * hz * i) / rate;
    re += audio[start + i] * window * Math.cos(w);
    im += audio[start + i] * window * Math.sin(w);
  }
  return (4 * Math.hypot(re, im)) / size;
}
const decibels = (ratio: number) => 20 * Math.log10(ratio);
/** Energy above a frequency, as the difference of neighbouring samples */
const bright = (audio: Float32Array, from: number, to: number) => {
  let energy = 0;
  let difference = 0;
  for (let i = Math.floor(from * RATE) + 1; i < to * RATE; i++) {
    energy += audio[i] ** 2;
    difference += (audio[i] - audio[i - 1]) ** 2;
  }
  return Math.sqrt(difference / energy);
};
function pitchAt(audio: Float32Array, at: number, low: number, high: number) {
  let best = 0;
  let found = 0;
  for (let hz = low; hz <= high; hz += 0.25) {
    const value = level(audio, hz, at - 0.03, at + 0.03);
    if (value > best) [best, found] = [value, hz];
  }
  return found;
}

describe('diode ladder', () => {
  const response = (cutoff: number, resonance: number, hz: number) => {
    const rate = RATE * 4;
    const filter = new DiodeLadder(rate);
    filter.tune(cutoff, resonance);
    const out = new Float32Array(rate / 2);
    for (let i = 0; i < out.length; i++)
      out[i] = filter.next(Math.sin((2 * Math.PI * hz * i) / rate));
    return level(out, hz, 0.2, 0.5, rate);
  };
  it('falls towards 24 dB per octave and peaks near the cutoff with resonance', () => {
    const slope = decibels(response(500, 0, 8000) / response(500, 0, 4000));
    expect(slope).toBeLessThan(-20);
    expect(slope).toBeGreaterThan(-25);
    const curve = Array.from({ length: 40 }, (_, i) => 400 * 2 ** (i / 16));
    const levels = curve.map((hz) => response(1000, 0.95, hz));
    const top = curve[levels.indexOf(Math.max(...levels))];
    expect(top).toBeGreaterThan(800);
    expect(top).toBeLessThan(1250);
    expect(decibels(Math.max(...levels) / response(1000, 0.95, 250))).toBeGreaterThan(10);
  });
  it('rings but does not oscillate at full resonance', () => {
    const filter = new DiodeLadder(RATE * 4);
    filter.tune(1000, 1);
    let late = 0;
    for (let i = 0; i < RATE * 8; i++) {
      const out = Math.abs(filter.next(i ? 0 : 1));
      if (i > RATE * 7) late = Math.max(late, out);
    }
    expect(late).toBeLessThan(1e-4);
  });
});

describe('Hiisi voice', () => {
  it('plays in tune at different sample rates', () => {
    for (const rate of [44_100, 48_000, 96_000]) {
      const audio = render([note(0, 1)], 1, {}, rate);
      const at = (hz: number) => level(audio, hz, 0.2, 0.9, rate);
      expect(at(110)).toBeGreaterThan(at(105) * 20);
      expect(at(110)).toBeGreaterThan(at(115) * 20);
    }
  });
  it('stays finite and bounded at every knob extreme', () => {
    const notes = Array.from({ length: 16 }, (_, i) =>
      note(i / 8, i / 8 + 0.125, { pitch: 24 + i * 4, accent: true, slide: i % 3 === 0 }),
    );
    for (let bits = 0; bits < 64; bits++) {
      const knob = (index: number) => (bits >> index) & 1;
      const audio = render(notes, 3, {
        cutoff: knob(0),
        resonance: knob(1),
        envMod: knob(2),
        decay: knob(3),
        accent: knob(4),
        wave: knob(5) ? 'square' : 'saw',
      });
      expect(audio.every(Number.isFinite)).toBe(true);
      expect(peak(audio, 0, 3)).toBeLessThan(4);
      expect(peak(audio, 2.95, 3)).toBe(0);
    }
  }, 30_000);
  it('glides in about 60 ms without a new attack', () => {
    const slid = render([note(0, 0.5), note(0.5, 1, { pitch: 57, slide: true })], 1, { envMod: 1 });
    expect(pitchAt(slid, 0.45, 80, 260)).toBeCloseTo(110, 0);
    expect(pitchAt(slid, 0.62, 80, 260)).toBeCloseTo(220, -1);
    const struck = render([note(0, 0.5), note(0.5, 1, { pitch: 57 })], 1, { envMod: 1 });
    expect(bright(struck, 0.52, 0.6)).toBeGreaterThan(bright(slid, 0.52, 0.6) * 1.5);
  });
  it('strikes a slide note when nothing is held', () => {
    const audio = render([note(0, 0.1), note(0.3, 0.5, { slide: true })], 0.5);
    const plain = render([note(0, 0.1), note(0.3, 0.5)], 0.5);
    expect(audio).toEqual(plain);
  });
  it('makes accents louder and brighter by the accent knob', () => {
    const plain = render([note(0, 0.2)], 0.3);
    const none = render([note(0, 0.2, { accent: true })], 0.3, { accent: 0 });
    const full = render([note(0, 0.2, { accent: true })], 0.3, { accent: 1 });
    const loud = (audio: Float32Array) => decibels(peak(audio, 0, 0.2) / peak(plain, 0, 0.2));
    expect(Math.abs(loud(none))).toBeLessThan(1);
    expect(loud(full)).toBeGreaterThan(6);
    expect(bright(full, 0.03, 0.15)).toBeGreaterThan(bright(none, 0.03, 0.15) * 1.1);
  });
  it('lifts consecutive accents further, mostly at high resonance', () => {
    const step = 0.125;
    const growth = (resonance: number) => {
      const run = Array.from({ length: 4 }, (_, i) =>
        note(i * step, i * step + 0.07, { accent: true }),
      );
      const audio = render(run, 0.6, { resonance, accent: 1, cutoff: 0.2 });
      return bright(audio, 3 * step, 3 * step + 0.06) / bright(audio, 0, 0.06);
    };
    expect(growth(1)).toBeGreaterThan(1.05);
    expect(growth(1)).toBeGreaterThan(growth(0));
  });
  it('holds an unaccented note for 8 ms after the gate and then ends it', () => {
    const audio = render([note(0, 0.2, { pitch: 57 })], 0.3);
    expect(peak(audio, 0.201, 0.208)).toBeGreaterThan(peak(audio, 0.19, 0.2) * 0.8);
    expect(decibels(peak(audio, 0.225, 0.3) / peak(audio, 0.19, 0.2))).toBeLessThan(-40);
  });
  it('drops notes that have not started and can release the held one', () => {
    const synth = create(RATE);
    synth.add([note(0, 5), note(0.1, 0.2)]);
    const out = new Float32Array(4800);
    synth.render(out, out, 0);
    synth.clear();
    synth.render(out, out, 0.1);
    expect(peak(out, 0, 0.1)).toBeGreaterThan(0.01);
    synth.silence();
    synth.render(out, out, 0.2);
    synth.render(out, out, 0.3);
    expect(peak(out, 0, 0.1)).toBeLessThan(1e-5);
  });
  it('keeps aliases of a high square far below the note', () => {
    // C7, whose folded harmonics fall between the wanted ones
    const audio = render([note(0, 1, { pitch: 96 })], 1, { wave: 'square', cutoff: 1, envMod: 1 });
    const hz = 440 * 2 ** (27 / 12);
    let worst = 0;
    for (let f = 150; f < 1950; f += 25) worst = Math.max(worst, level(audio, f, 0.2, 0.9));
    expect(decibels(worst / level(audio, hz, 0.2, 0.9))).toBeLessThan(-60);
  });
});
