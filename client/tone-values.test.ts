import { describe, expect, it } from 'vitest';
import { lowCutAt, lowCutHz } from '../shared/channel-tone.js';
import { formatLowCut, toneDb, toneKnobs, trimKnob } from './tone-values.js';

describe('values of the tone panel', () => {
  it('shows the low cut in Hz and says when it is open', () => {
    expect([0, 1 / 3, 1].map(formatLowCut)).toEqual(['Open', '100 Hz', '10.0 kHz']);
    expect(lowCutHz(lowCutAt(80))).toBeCloseTo(80);
    expect([lowCutAt(5), lowCutAt(20_000)]).toEqual([0, 1]);
  });

  it('gives a saved value back from its place on the knob', () => {
    for (const hz of [20, 300, 3000, 20_000])
      expect(toneKnobs.hz.read(toneKnobs.hz.turn(hz))).toBe(hz);
    for (const gain of [-18, -4.5, 0, 6])
      expect(toneKnobs.gainDb.read(toneKnobs.gainDb.turn(gain))).toBe(gain);
    expect(toneKnobs.gainDb.format(toneKnobs.gainDb.turn(4))).toBe('+4.0 dB');
    expect(toneKnobs.q.read(toneKnobs.q.turn(1.4))).toBe(1.4);
    expect(toneKnobs.width.read(toneKnobs.width.turn(135))).toBe(135);
  });

  it('turns the trim of a channel in half decibels, with 0 in the middle', () => {
    for (const trim of [-24, -0.5, 0, 14.5, 24])
      expect(trimKnob.read(trimKnob.turn(trim))).toBe(trim);
    expect([-24, 0, 12].map((trim) => trimKnob.format(trimKnob.turn(trim)))).toEqual([
      '−24.0 dB',
      '0.0 dB',
      '+12.0 dB',
    ]);
  });

  it('draws the slopes of the low cut and the bands', () => {
    const cut = (slope: 12 | 24 | 48) => ({ lowCut: { cutoff: lowCutAt(400), slope } });
    for (const slope of [12, 24, 48] as const) {
      expect(toneDb(cut(slope), 400)).toBeCloseTo(-3.01, 2);
      expect(toneDb(cut(slope), 50) - toneDb(cut(slope), 100)).toBeCloseTo(-slope, 0);
    }
    const tone = {
      eq: {
        low: { hz: 100, gainDb: 6 },
        lowMid: { hz: 1000, gainDb: -6, q: 2 },
        high: { hz: 8000, gainDb: 4 },
      },
    };
    expect(toneDb(tone, 20)).toBeCloseTo(6, 1);
    expect(toneDb({ eq: { low: tone.eq.low } }, 100)).toBeCloseTo(3, 1);
    expect(toneDb({ eq: { lowMid: tone.eq.lowMid } }, 1000)).toBeCloseTo(-6, 5);
    expect(toneDb({ eq: { high: tone.eq.high } }, 8000)).toBeCloseTo(2, 1);
    expect(toneDb({ ...tone, bypass: true }, 100)).toBe(0);
  });
});
