import { describe, expect, it } from 'vitest';
import { measureStem, STEM_RATE } from '../tools/voice-stem.js';

const tone = (hz: number, t: number) => 0.1 * Math.sin(2 * Math.PI * hz * t);
function signal(value: (seconds: number) => number) {
  const left = Float32Array.from({ length: STEM_RATE }, (_, i) => value(i / STEM_RATE));
  return { rate: STEM_RATE, channels: [left, left.map((sample) => -sample)] };
}
const interval = [[0, 1]];

describe('isolated rendered syllables', () => {
  it('distinguishes a narrow low vowel, a high partial and a chord on wide stereo signals', () => {
    const check = (frequencies: number[]) =>
      measureStem(
        signal((t) => frequencies.reduce((sum, hz) => sum + tone(hz, t), 0)),
        interval,
      )[0];
    expect(check([375])).toMatchObject({ beep: true, whistle: false, cough: undefined });
    expect(check([1500])).toMatchObject({ beep: true, whistle: true });
    expect(check([375, 750, 1500])).toMatchObject({ beep: false, whistle: true });
    expect(check([375, 750, 1500, 1875, 2250])).toMatchObject({ beep: false, whistle: false });
  });

  it('compares sustain with the same syllable in an aligned reference', () => {
    const reference = signal((t) => tone(375, t));
    const burst = signal((t) => (t < 0.15 ? tone(375, t) : 0));
    const [row] = measureStem(burst, interval, reference);
    expect(row.cough).toBe(true);
    expect(row.sustain).toBeCloseTo(0.15, 1);
    expect(measureStem(burst, interval, burst)[0].cough).toBe(false);
  });

  it('skips spectral checks in silent and short intervals and rejects misleading spans', () => {
    const silence = signal(() => 0);
    expect(measureStem(silence, interval)[0]).toMatchObject({
      sustain: 0,
      beep: undefined,
      whistle: undefined,
    });
    expect(
      measureStem(
        signal((t) => tone(1500, t)),
        [[0, 0.03]],
      )[0].beep,
    ).toBeUndefined();
    for (const spans of [
      [],
      [5],
      [[0, 2]],
      [[0, 0]],
      [
        [0, 0.5],
        [0.2, 0.6],
      ],
    ])
      expect(() => measureStem(silence, spans)).toThrow();
  });
});
