import { describe, expect, it } from 'vitest';
import { seeded } from '../client/drum-synth/dsp.js';
import {
  apart,
  BEATS,
  BODIES,
  bodyCurve,
  levelCurve,
  levelsApart,
  loudest,
  peakHeight,
  QUIET,
  search,
  SPANS,
  toneCurve,
  topCurve,
  TOPS,
  wantedOf,
} from '../tools/drum-fit.js';

const RATE = 44_100;

/** A tone that dies away by 60 dB in `t60` seconds */
const tone = (frequency: number, t60: number, seconds = 1) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => {
    const t = i / RATE;
    return Math.sin(2 * Math.PI * frequency * t) * 10 ** ((-3 * t) / t60);
  });

/** Noise of a level that stops after some seconds */
const burst = (level: number, seconds: number, length = 1) => {
  const random = seeded(5);
  return Float32Array.from({ length: RATE * length }, (_, i) =>
    i < seconds * RATE ? level * (2 * random() - 1) : 0,
  );
};
const mixed = (a: Float32Array, b: Float32Array) => a.map((value, i) => value + b[i]);

describe('fit of a drum to a recording', () => {
  it('reads the level of a sound over time against its loudest place', () => {
    const levels = levelCurve(tone(1000, 0.5), RATE);
    expect(Math.max(...levels)).toBe(0);
    // 60 dB in half a second is 12 dB in 100 ms: the curve reads 96 ms after the start
    expect(levels[9] - levels[0]).toBeCloseTo(-11.5, 0);
    expect(levels.at(-1)).toBe(-60);
  });

  it('counts the difference of two levels up to a limit, and not where both are silent', () => {
    const levels = levelCurve(tone(200, 0.5), RATE);
    expect(levelsApart(levels, levels)).toBe(0);
    expect(levelsApart([0, -60, -60], [0, -60, -60])).toBe(0);
    expect(levelsApart([0, -10], [0, -16])).toBeCloseTo(Math.sqrt(18), 6);
    expect(levelsApart([0, 0], [0, -59])).toBeCloseTo(Math.sqrt(288), 6);
  });

  it('reads what a sound has at the top over time against its loudest 50 ms', () => {
    expect(loudest(new Float32Array(RATE).fill(0.5), RATE)).toBeCloseTo(0.5, 6);
    // A sound that is over before 50 ms is read as a whole
    expect(loudest(new Float32Array(100).fill(0.5), RATE)).toBeCloseTo(0.5, 6);
    const cells = TOPS.length * (SPANS.length - 1);
    // A low tone has nothing up there, however loud it is. Its sudden start is a click, though.
    const low = topCurve(tone(100, 0.5), RATE);
    expect(low).toHaveLength(cells);
    expect(
      low.filter((_, at) => at % (SPANS.length - 1) > 0).every((level) => level === QUIET),
    ).toBe(true);
    expect(low[0]).toBeGreaterThan(QUIET);
    // Noise for 100 ms is up there while it lasts, with less of it above a higher place
    const noise = topCurve(burst(0.5, 0.1), RATE);
    const at = (top: number, span: number) => noise[top * (SPANS.length - 1) + span];
    expect(at(0, 2)).toBeGreaterThan(-3);
    expect(at(0, 2)).toBeLessThan(1);
    expect(at(4, 2)).toBeLessThan(at(0, 2) - 3);
    expect(at(0, 4)).toBe(QUIET);
    expect(at(0, 6)).toBe(QUIET);
  });

  it('hears a hiss behind a tone that the measure of the match is deaf to', () => {
    const wanted = wantedOf(tone(100, 0.5), RATE);
    // 46 dB below the tone, for 150 ms: plain to an ear between the hits of a tom
    const hissing = apart(mixed(tone(100, 0.5), burst(0.005, 0.15)), wanted);
    expect(hissing.distance).toBeLessThan(0.5);
    expect(hissing.top).toBeGreaterThan(8);
    expect(hissing.total).toBeGreaterThan(hissing.distance + 2);
    expect(apart(tone(100, 0.5), wanted).top).toBe(0);
  });

  it('reads the body of a sound in the octaves below the top', () => {
    const spans = SPANS.length - 1;
    const body = bodyCurve(tone(180, 0.5), RATE);
    expect(body).toHaveLength(BODIES.length * spans);
    // A tone of 180 Hz is in the octave from 125 to 250 Hz. The filters fall by 24 dB an octave,
    // so the octave from 500 Hz has it 30 dB lower and not at nothing.
    const at = (band: number, span: number) => body[band * spans + span];
    expect(at(1, 2)).toBeGreaterThan(-6);
    expect(at(3, 2)).toBeLessThan(at(1, 2) - 30);
    // 60 dB in half a second is 120 dB a second. A span is as loud as its mean power, which is
    // near its start: from the span that starts at 20 ms to the one at 150 ms it is some 22 dB.
    expect(at(1, 4) - at(1, 2)).toBeLessThan(-18);
    expect(at(1, 4) - at(1, 2)).toBeGreaterThan(-26);
  });

  it('hears a second tone that rings on where the recording has it over', () => {
    const spans = BEATS.length - 1;
    const struck = mixed(tone(170, 0.2), tone(340, 0.06));
    const ringing = mixed(tone(170, 0.2), tone(340, 0.2));
    const curve = toneCurve(struck, RATE, [170, 340]);
    expect(curve).toHaveLength(2 * spans);
    // The upper tone of the struck sound is 60 dB down after 60 ms, the lower one is not
    expect(curve[spans + 8]).toBe(QUIET);
    expect(curve[8]).toBeGreaterThan(-35);
    expect(toneCurve(struck, RATE, [])).toEqual([]);
    const named = apart(ringing, wantedOf(struck, RATE, [170, 340]));
    expect(named.tone).toBeGreaterThan(8);
    expect(named.total).toBeGreaterThan(named.distance + 2.4);
    // Without the names of the tones, the search does not listen for them
    expect(apart(ringing, wantedOf(struck, RATE)).tone).toBe(0);
    expect(apart(struck, wantedOf(struck, RATE, [170, 340])).tone).toBe(0);
  });

  it('tells a hard stroke from a soft one of the same level and spectrum', () => {
    const soft = burst(0.3, 0.2);
    const hard = Float32Array.from(soft);
    hard[100] = 1;
    expect(peakHeight(hard, RATE) - peakHeight(soft, RATE)).toBeGreaterThan(6);
    const judged = apart(hard, wantedOf(soft, RATE));
    expect(judged.peak).toBeGreaterThan(6);
    expect(judged.distance).toBeLessThan(0.5);
    expect(judged.total).toBeGreaterThan(judged.distance + 1.5);
  });

  it('puts a sound at no distance from itself and a shorter one further away', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    expect(apart(tone(200, 0.5), wanted).total).toBeCloseTo(0, 6);
    const shorter = apart(tone(200, 0.1), wanted);
    expect(shorter.level).toBeGreaterThan(5);
    expect(shorter.total).toBeGreaterThan(shorter.distance);
  });

  it('finds the number that a sound was made with', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    const found = search({ t60: [0.05, 2] }, ({ t60 }) => tone(200, t60), wanted, {
      tries: 80,
      seed: 1,
    });
    expect(found.numbers.t60).toBeGreaterThan(0.45);
    expect(found.numbers.t60).toBeLessThan(0.55);
    expect(found.apart.total).toBeLessThan(0.5);
    // The search takes about 4 seconds, and a slow machine needs more than the usual 5.
  }, 30_000);

  it('gives the same numbers for the same seed, and is never worse than where it starts', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    const run = (seed: number, start?: { t60: number }) =>
      search({ t60: [0.05, 2] }, ({ t60 }) => tone(200, t60), wanted, { tries: 20, seed, start });
    expect(run(7)).toEqual(run(7));
    const start = { t60: 0.5 };
    expect(run(3, start).apart.total).toBeLessThanOrEqual(apart(tone(200, 0.5), wanted).total);
  });

  it('takes a render that is not a number as the furthest of all', () => {
    const wanted = wantedOf(tone(200, 0.5), RATE);
    const found = search(
      { t60: [0.05, 2] },
      ({ t60 }) => (t60 < 0.3 ? new Float32Array(RATE).fill(NaN) : tone(200, t60)),
      wanted,
      { tries: 30, seed: 2, start: { t60: 0.1 } },
    );
    expect(found.numbers.t60).toBeGreaterThanOrEqual(0.3);
  });
});
