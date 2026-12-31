import { describe, expect, it } from 'vitest';
import { frameTimes, isVoiced, phoneKind, unitFrames, vowelUnit } from './phones.js';

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

describe('the mouth of Vipunen', () => {
  it('holds the last vowel of a piece, and the first one of a closing diphthong', () => {
    const bots = unitFrames(['B', 'AA', 'T', 'S']);
    expect(bots.vowel).toBe('AA');
    expect(bots.frames[bots.hold]).toMatchObject({ f1: 730, f2: 1090, voice: 1 });
    // B closes and bursts before the vowel; T closes, bursts and breathes after it; then S.
    expect(bots.hold).toBe(2);
    expect(bots.frames).toHaveLength(7);
    expect(unitFrames(['T', 'a', 'i']).vowel).toBe('a');
    expect(unitFrames(['T', 'i', 'e']).vowel).toBe('e');
    expect(unitFrames(['y', 'ö']).vowel).toBe('ö');
    // The two targets of an English diphthong are frames of one sound: the first is held.
    const night = unitFrames(['N', 'AY', 'T']);
    expect(night.frames[night.hold]).toMatchObject({ f1: 730 });
    expect(night.frames[night.hold + 1]).toMatchObject({ f1: 400 });
  });

  it('names the sound of every frame, for a mouth that is not its own', () => {
    const { frames } = unitFrames(['T', 'i', 'i', 'S']);
    expect(frames.map(({ phone, step }) => `${phone}${step}`)).toEqual([
      'T0',
      'T1',
      'T2',
      'i0',
      'S0',
    ]);
    expect(vowelUnit('AA').frames[0]).toMatchObject({ phone: 'AA', step: 0 });
    expect([phoneKind('M'), phoneKind('S'), phoneKind('toString')]).toEqual([
      'nasal',
      'fricative',
      undefined,
    ]);
    expect([isVoiced('Z'), isVoiced('S'), isVoiced('toString')]).toEqual([true, false, false]);
  });

  it('holds a sound that can last where a piece has no vowel', () => {
    const hiss = unitFrames(['S']);
    expect(hiss.frames[hiss.hold]).toMatchObject({ hiss: 0.9, hissHz: 6200, voice: 0 });
    expect(hiss.vowel).toBeUndefined();
    expect(unitFrames(['T']).hold).toBe(-1);
    expect(unitFrames([])).toEqual({ frames: [], hold: -1 });
    expect(unitFrames(['nonsense', 'toString'])).toEqual({ frames: [], hold: -1 });
  });

  it('makes a doubled sound long and holds a stop before the same stop', () => {
    const short = unitFrames(['M', 'a']);
    const long = unitFrames(['M', 'a', 'a']);
    expect(long.frames).toHaveLength(short.frames.length);
    expect(long.frames[1].ms).toBeCloseTo(short.frames[1].ms * 1.9);
    // "kuk-ka": the K that ends the first note closes and is let go by the next note.
    expect(unitFrames(['K', 'u', 'K'], 'K').frames).toHaveLength(5);
    expect(unitFrames(['K', 'u', 'K']).frames).toHaveLength(7);
    expect(unitFrames(['K', 'u', 'K'], 'K').frames.at(-1)).toMatchObject({ voice: 0, hiss: 0 });
  });

  it('gives H the shape of the vowel after it', () => {
    const [breath, vowel] = unitFrames(['HH', 'IY']).frames;
    expect(breath).toMatchObject({ f1: vowel.f1, f2: vowel.f2, voice: 0, breath: 0.7 });
  });

  it('raises the voice of a close vowel', () => {
    expect(vowelUnit('IY').frames[0].voice).toBeGreaterThan(vowelUnit('AA').frames[0].voice);
    expect(vowelUnit('unknown')).toMatchObject({ hold: 0, frames: [{ f1: 730 }] });
  });

  it('stretches the held frame to the end of the note and hurries a short note', () => {
    const unit = unitFrames(['B', 'AA', 'T', 'S']);
    const natural = sum(unit.frames.map(({ ms }) => ms));
    const long = frameTimes(unit, 2000, 1);
    expect(sum(long)).toBeCloseTo(2000);
    expect(long[unit.hold]).toBeCloseTo(2000 - (natural - unit.frames[unit.hold].ms));
    // Twice the speed halves everything but the held frame.
    const fast = frameTimes(unit, 2000, 2);
    expect(fast[0]).toBeCloseTo(long[0] / 2);
    expect(sum(fast)).toBeCloseTo(2000);
    // A note that is shorter than its sounds hurries them, but not below a limit.
    const short = frameTimes(unit, 150, 1);
    expect(sum(short)).toBeCloseTo(150);
    const least = frameTimes(unit, 10, 1);
    expect(least[0]).toBeCloseTo(unit.frames[0].ms * 0.4);
    // Sounds that cannot be held keep their own time.
    expect(frameTimes(unitFrames(['T']), 5000, 1)).toEqual(
      unitFrames(['T']).frames.map((f) => f.ms),
    );
  });
});
