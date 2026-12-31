import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { VipunenNote, VipunenValues } from './dsp.js';
import { renderOffline } from './offline.js';
import { VIPUNEN_PROGRAMS } from './programs.js';

const RATE = 48_000;
const note = (
  start: number,
  end: number,
  word?: string,
  pitch = 45,
  velocity = 1,
): VipunenNote => ({
  start,
  end,
  pitch,
  velocity,
  ...(word !== undefined && { lyric: { word, part: 0 } }),
});
const decibels = (level: number) => 20 * Math.log10(Math.max(level, 1e-12));
const peak = (side: Float32Array, from: number, to: number) =>
  side
    .subarray(Math.round(from * RATE), Math.round(to * RATE))
    .reduce((top, x) => Math.max(top, Math.abs(x)), 0);
/** The amplitude of one frequency, over half a second from `from` */
function tone(side: Float32Array, hz: number, from = 0.6) {
  const size = RATE / 2;
  let re = 0;
  let im = 0;
  for (let i = 0; i < size; i++) {
    const x = side[Math.round(from * RATE) + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    re += x * Math.cos((2 * Math.PI * hz * i) / RATE);
    im -= x * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return Math.hypot(re, im) / size;
}

/**
 * Checksums of renders in 16 bits, taken from version 0.1.101, before De-ess, Bright and Smooth:
 * a phrase in each program as it is, and with Sibilance turned to 25%
 */
const BEFORE: Record<string, readonly [string, string]> = {
  'speaking-machine': ['f0800c8e31d2e326', 'f5e07aa2f8b35c4d'],
  'old-computer': ['2a33189b16d0e5e7', '206372e0d1948aa0'],
  'deep-machine': ['3285ae85a0122ce7', '28f3c25decb5ba0b'],
  'small-machine': ['21609b8e6cc90833', '32a1e0dca83b0a4d'],
  'radio-voice': ['501b559549874526', '84d80eee940b7bde'],
  announcer: ['83f21e61cfba3742', 'fa87fef893857884'],
  'machine-choir': ['1a5f75f9d3b87e76', '0a9079590b1b68d3'],
  'glass-choir': ['5749b5b19eea4741', '4ded63e597078b26'],
  whisper: ['8497c6a8d03c4952', '8497c6a8d03c4952'],
  'slow-tongue': ['2ffad8be528e44e6', 'd326c18a7d0eb463'],
  'clear-lead': ['3a8050ddd65e376d', 'ba3fab1496975740'],
  'warm-lead': ['b1bf1df1c5dbcd4c', '9185ed3789e88332'],
  'high-lead': ['78e2305c70b51435', '36c797ffb106057c'],
  'silk-voice': ['c4b693e4c0ccda27', '9a34ff9552668ac3'],
  'velvet-voice': ['995aaba6718e914d', 'b333d55ceb0c7d83'],
  'breath-voice': ['bae0e1dcd7484c45', '1f311d61980bd9d9'],
  'night-voice': ['a024e4fd369de576', '31235b7840217da7'],
  'air-choir': ['0ecfc73c67c60575', '45c6d90cc052fb7c'],
  'silk-choir': ['23631503c9a22f62', 'e56032f66e4004bf'],
};

describe('Vipunen with De-ess, Bright and Smooth at 0', () => {
  const notes = [
    note(0.0101, 0.4, 'silver', 50, 0.8),
    note(0.4, 0.8, 'stars', 53),
    note(0.8, 1.1, 'ship', 57),
    note(0.8, 1.1, undefined, 45),
  ];
  const checksum = (values: VipunenValues) => {
    const { left, right } = renderOffline(values, notes, 1.5);
    const hash = createHash('sha256');
    for (const side of [left, right]) {
      hash.update(new Uint8Array(Int16Array.from(side, (x) => Math.round(x * 32767)).buffer));
    }
    return hash.digest('hex').slice(0, 16);
  };

  it.each(Object.keys(BEFORE))('renders %s as before they were added', (id) => {
    const { values } = VIPUNEN_PROGRAMS.find((program) => program.id === id)!;
    expect(checksum(values)).toBe(BEFORE[id][0]);
    expect(checksum({ ...values, sibilance: 0.25 })).toBe(BEFORE[id][1]);
  });
});

describe('Vipunen De-ess', () => {
  const CLEAR = VIPUNEN_PROGRAMS.find(({ id }) => id === 'clear-lead')!.values;
  /** The peak of the S of "see" and that of its vowel */
  const see = (values: VipunenValues, pitches: readonly number[]) => {
    const { left } = renderOffline(
      { ...CLEAR, ...values },
      pitches.map((pitch) => note(0, 0.5, 'see', pitch, 0.8)),
      0.6,
    );
    return { hiss: decibels(peak(left, 0, 0.1)), vowel: decibels(peak(left, 0.25, 0.5)) };
  };

  it.each([[[53]], [[50, 57, 62, 65]]])(
    'keeps the S from getting louder where Sibilance is turned down, on %j',
    (pitches) => {
      const at = (sibilance: number, deess: number) => see({ sibilance, deess }, pitches).hiss;
      // Without it the S of these notes peaks higher at 0 than at full. Old songs keep that.
      expect(at(0, 0) - at(1, 0)).toBeGreaterThan(2);
      for (const sibilance of [0, 0.25, 0.5, 0.75]) {
        expect(at(sibilance, 0.1) - at(1, 0.1)).toBeLessThan(2);
      }
    },
  );

  it('lowers the S and leaves the vowel', () => {
    const [light, full] = [0.1, 1].map((deess) => see({ deess, compress: 0 }, [53]));
    expect(full.hiss).toBeLessThan(light.hiss - 12);
    expect(Math.abs(full.vowel - light.vowel)).toBeLessThan(0.5);
  });
});

describe('Vipunen Smooth', () => {
  it('takes away the undertone of the inner voice under a note, however fast the bands are', () => {
    // The inner voice of A3 is at A2, and its pulses put a tone at 330 Hz between the partials.
    const steady = { vibrato: 0, detune: 0, noise: 0, spread: 0, response: 0.1 };
    const undertone = (smooth: number) => {
      const { left } = renderOffline({ ...steady, smooth }, [note(0, 1.2, 'ah', 57)], 1.2);
      return decibels(tone(left, 330) / tone(left, 440));
    };
    expect(undertone(0)).toBeGreaterThan(-30);
    expect(undertone(1)).toBeLessThan(undertone(0) - 20);
  });

  it('keeps the level of a word', () => {
    const level = (smooth: number) => {
      const { left } = renderOffline({ smooth, vibrato: 0 }, [note(0, 1, 'silver', 50)], 1);
      return decibels(Math.sqrt(left.reduce((sum, x) => sum + x * x, 0) / left.length));
    };
    expect(Math.abs(level(1) - level(0))).toBeLessThan(3);
  });
});

describe('Vipunen Bright', () => {
  it('leans the bands towards the treble or away from it', () => {
    const slope = (bright: number) => {
      const values = { vibrato: 0, detune: 0, noise: 0, spread: 0, bright };
      const { left } = renderOffline(values, [note(0, 1.2, 'ah', 45)], 1.2);
      return decibels(tone(left, 2750) / tone(left, 220));
    };
    expect(slope(1) - slope(0)).toBeGreaterThan(5);
    expect(slope(0) - slope(-1)).toBeGreaterThan(5);
  });
});

describe('Vipunen with De-ess, Bright and Smooth turned up', () => {
  const ON = { deess: 0.5, bright: 0.5, smooth: 1, detune: 0, vibrato: 0, noise: 0 };

  it('renders the same in blocks of any size, and ends in silence', () => {
    const notes = [note(0.0101, 0.5, 'seven', 50), note(0.5003, 1, 'stars', 53)];
    const first = renderOffline(ON, notes, 2);
    const odd = renderOffline(ON, notes, 2, { block: 37 });
    let apart = 0;
    for (let i = 0; i < first.left.length; i++) {
      apart = Math.max(apart, Math.abs(odd.left[i] - first.left[i]));
    }
    expect(apart).toBeLessThan(1e-6);
    expect(peak(first.left, 1.8, 2)).toBe(0);
    expect(first.synth.finished).toBe(true);
  });

  it('has no click when they are turned while a note sounds', () => {
    const steps = (before?: VipunenValues, after?: VipunenValues) => {
      const steady = { ...ON, deess: 0, bright: 0, smooth: 0, ...before };
      const { left } = renderOffline(steady, [note(0, 1, 'ah')], 1, {
        before: (synth, seconds) => {
          if (after && seconds >= 0.5) synth.set(after);
        },
      });
      let step = 0;
      for (let i = 0.49 * RATE; i < 0.52 * RATE; i++) {
        step = Math.max(step, Math.abs(left[i + 1] - left[i]));
      }
      return step;
    };
    const steady = Math.max(steps(), steps(ON));
    expect(steps({}, ON)).toBeLessThan(steady * 1.5);
    expect(steps(ON, { deess: 0, bright: 0, smooth: 0 })).toBeLessThan(steady * 1.5);
  });
});
