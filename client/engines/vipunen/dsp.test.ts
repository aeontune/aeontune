import { describe, expect, it } from 'vitest';
import { MAX_VOICES } from './dsp.js';
import type { VipunenNote, VipunenValues } from './dsp.js';
import { renderOffline } from './offline.js';

const RATE = 48_000;
const note = (
  start: number,
  end: number,
  word?: string,
  pitch = 45,
  extra: Partial<VipunenNote> = {},
): VipunenNote => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...(word !== undefined && { lyric: { word, part: 0 } }),
  ...extra,
});
const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const decibels = (level: number) => 20 * Math.log10(Math.max(level, 1e-12));
const at = (seconds: number) => Math.round(seconds * RATE);
const peak = (side: Float32Array, from = 0, to = side.length / RATE) =>
  side.subarray(at(from), at(to)).reduce((top, x) => Math.max(top, Math.abs(x)), 0);
const rms = (side: Float32Array, from: number, to: number) => {
  const part = side.subarray(at(from), at(to));
  return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
};
/** The level between two frequencies, from 4096 samples at `from` seconds */
function band(side: Float32Array, from: number, low: number, high: number) {
  const size = 4096;
  const start = at(from);
  let power = 0;
  for (let f = low; f < high; f += RATE / size) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < size; i++) {
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
      const phase = (2 * Math.PI * f * i) / RATE;
      re += side[start + i] * window * Math.cos(phase);
      im -= side[start + i] * window * Math.sin(phase);
    }
    power += re * re + im * im;
  }
  return Math.sqrt(power) / size;
}
/** How alike the sound is to itself one period of a pitch later: near 1 for a tone at that pitch */
function periodic(side: Float32Array, from: number, pitch: number) {
  const lag = Math.round(RATE / hz(pitch));
  const start = at(from);
  let same = 0;
  let power = 0;
  for (let i = 0; i < 8192; i++) {
    same += side[start + i] * side[start + i + lag];
    power += side[start + i] ** 2;
  }
  return same / power;
}
/** A steady carrier in the middle, so that two renders differ only in what is asked */
const STEADY: VipunenValues = { detune: 0, vibrato: 0, spread: 0, noise: 0 };
const render = (values: VipunenValues, notes: readonly VipunenNote[], seconds = 1.5) =>
  renderOffline({ ...STEADY, ...values }, notes, seconds);

describe('Vipunen signal model', () => {
  it('is silent before a note, sings it near -12 dBFS and ends in exact silence', () => {
    const { left, right, synth } = renderOffline({}, [note(0.1, 1)], 2);
    expect(peak(left, 0, 0.1)).toBe(0);
    expect(decibels(peak(left, 0.3, 1))).toBeGreaterThan(-18);
    expect(decibels(peak(left, 0.3, 1))).toBeLessThan(-6);
    expect(decibels(rms(left, 0.3, 1))).toBeGreaterThan(-32);
    expect(peak(right, 0.3, 1)).toBeGreaterThan(0);
    expect(peak(left, 1.7, 2)).toBe(0);
    expect(peak(right, 1.7, 2)).toBe(0);
    expect(synth.finished).toBe(true);
    expect(left.every(Number.isFinite)).toBe(true);
  });

  it('plays the notes at their pitch, and a whisper at none', () => {
    const sung = render({}, [note(0, 1.2, 'ah', 57)]).left;
    expect(periodic(sung, 0.4, 57)).toBeGreaterThan(0.8);
    expect(periodic(sung, 0.4, 62)).toBeLessThan(0.5);
    const whisper = render({ noise: 1 }, [note(0, 1.2, 'ah', 57)]).left;
    expect(Math.abs(periodic(whisper, 0.4, 57))).toBeLessThan(0.3);
    expect(decibels(rms(whisper, 0.4, 1))).toBeGreaterThan(-45);
  });

  it('shapes the vowels with their formants', () => {
    const open = render({}, [note(0, 1.2)]).left;
    const close = render({}, [note(0, 1.2, 'ee')]).left;
    // AA has its formants at 730 and 1090 Hz; IY at 270 and 2290 Hz with little between.
    const middle = (side: Float32Array) => band(side, 0.5, 600, 1300);
    const bright = (side: Float32Array) => band(side, 0.5, 1900, 3200);
    const low = (side: Float32Array) => band(side, 0.5, 180, 380);
    expect(decibels(middle(open) / bright(open))).toBeGreaterThan(8);
    expect(decibels(bright(close) / middle(close))).toBeGreaterThan(3);
    expect(decibels(low(close) / middle(close))).toBeGreaterThan(15);
    // The vowels of a word are about as loud as each other.
    expect(Math.abs(decibels(rms(open, 0.5, 1) / rms(close, 0.5, 1)))).toBeLessThan(6);
  });

  it('says the consonants of a word around the vowel that the note holds', () => {
    const { left } = render({}, [note(0, 1, 'seat', 57)], 1.4);
    const treble = (from: number) => band(left, from, 4500, 8000);
    const body = (from: number) => band(left, from, 200, 3000);
    // S hisses in the treble at the start, then the vowel takes over until the note ends.
    expect(decibels(treble(0.01) / body(0.01))).toBeGreaterThan(6);
    expect(decibels(body(0.5) / treble(0.5))).toBeGreaterThan(15);
    // The T closes the mouth so that it ends with the note: the last 89 ms are its closure,
    // its burst and its breath.
    expect(decibels(rms(left, 0.6, 0.8) / rms(left, 0.945, 0.965))).toBeGreaterThan(8);
  });

  it('carries the vowel of the note before on a note without words', () => {
    const shape = (side: Float32Array, from: number) =>
      decibels(band(side, from, 1900, 3200) / band(side, from, 600, 1300));
    const carried = render({}, [note(0, 0.5, 'ee'), note(0.5, 1.2)]).left;
    const fresh = render({}, [note(0.5, 1.2)]).left;
    expect(shape(carried, 0.8)).toBeGreaterThan(3);
    expect(shape(fresh, 0.8)).toBeLessThan(-8);
  });

  it('says one piece for the notes of a chord', () => {
    const chord = (word: string) =>
      render({}, [note(0, 1, 'ee', 45), note(0.0005, 1, word, 52)]).left;
    expect(chord('oo')).toEqual(chord('ee'));
    const { synth } = render({}, [note(0, 1, 'ee', 45), note(0, 1, 'ee', 52)], 0.5);
    expect(synth.sounding).toBe(2);
  });

  it('says a piece in the language of the panel', () => {
    const english = render({ language: 0 }, [note(0, 1, 'me')]).left;
    const finnish = render({ language: 1 }, [note(0, 1, 'me')]).left;
    // English "me" ends in IY and the Finnish word in E, whose first formant is higher.
    const first = (side: Float32Array) =>
      decibels(band(side, 0.5, 400, 600) / band(side, 0.5, 180, 340));
    expect(first(finnish) - first(english)).toBeGreaterThan(6);
    expect(finnish.every(Number.isFinite)).toBe(true);
  });

  it('moves the formants with the Formant control and the pitch with Octave', () => {
    const centre = (side: Float32Array) => {
      let weighted = 0;
      let total = 0;
      for (let f = 150; f < 9000; f *= 1.25) {
        const level = band(side, 0.5, f, f * 1.25) ** 2;
        weighted += level * Math.log2(f);
        total += level;
      }
      return weighted / total;
    };
    const down = render({ formant: -12 }, [note(0, 1.2)]).left;
    const up = render({ formant: 12 }, [note(0, 1.2)]).left;
    expect(centre(up) - centre(down)).toBeGreaterThan(1);
    const high = render({ octave: 1 }, [note(0, 1.2, 'ah', 45)]).left;
    expect(periodic(high, 0.4, 57)).toBeGreaterThan(0.8);
  });

  it('sounds with every number of bands and at the ends of every control', () => {
    for (const bands of [0, 1, 2, 3]) {
      const { left } = render({ bands }, [note(0, 0.6, 'robot')], 1);
      expect(decibels(rms(left, 0.1, 0.5)), `bands ${bands}`).toBeGreaterThan(-45);
      expect(decibels(peak(left)), `bands ${bands}`).toBeLessThan(-3);
    }
    const lyric = 'hello world, this is the machine speaking';
    const chord = [45, 52, 57, 60].map((pitch) => note(0, 1.5, lyric, pitch));
    for (const end of [0, 1]) {
      const values = {
        language: end,
        speed: end ? 2 : 0.5,
        sibilance: end,
        speech: end,
        wave: end,
        triangle: end,
        octave: end ? 2 : -2,
        detune: end,
        vibrato: end,
        noise: end ? 0.5 : 0,
        pink: end,
        bands: end ? 3 : 0,
        formant: end ? 12 : -12,
        response: end,
        spread: end,
        attack: end ? 0.6 : 0,
        release: end,
        lowcut: end,
        compress: end,
        level: end ? 6 : -24,
      };
      const { left, right } = renderOffline(values, chord, 2);
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
      expect(peak(left)).toBeLessThanOrEqual(1);
      expect(peak(left, 0.2, 1.5)).toBeGreaterThan(0);
    }
    // Values that are not numbers or not controls change nothing.
    const { left } = renderOffline({ level: NaN, unknown: 3, speed: Infinity }, [note(0, 0.5)], 1);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(peak(left)).toBeGreaterThan(0.01);
  });

  it('spreads the bands to the sides and adds the dry voice in the middle', () => {
    const narrow = renderOffline({ spread: 0 }, [note(0, 1, 'ah')], 1.2);
    expect(narrow.left).toEqual(narrow.right);
    const wide = renderOffline({ spread: 1 }, [note(0, 1, 'ah')], 1.2);
    expect(wide.left).not.toEqual(wide.right);
    const vocoded = render({ speech: 0 }, [note(0, 1, 'ah')]).left;
    const dry = render({ speech: 1 }, [note(0, 1, 'ah')]).left;
    expect(rms(dry, 0.4, 0.9)).toBeGreaterThan(rms(vocoded, 0.4, 0.9) * 1.05);
  });

  it('renders the same sound every time and in blocks of any size', () => {
    const notes = [note(0.0101, 0.5, 'seven', 50), note(0.5003, 1, 'robots', 53)];
    const first = renderOffline({}, notes, 1.3);
    expect(renderOffline({}, notes, 1.3).left).toEqual(first.left);
    // The mouth moves on a grid of the clock, so the size of the blocks changes nothing.
    const even = render({}, notes, 1.3);
    const odd = renderOffline(STEADY, notes, 1.3, { block: 37 });
    for (let i = 0; i < even.left.length; i += 97) {
      expect(odd.left[i]).toBeCloseTo(even.left[i], 6);
    }
  });

  it('plays at most eight notes, keeps the end of a note that sounds and skips one that is over', () => {
    const many = Array.from({ length: 12 }, (_, i) => note(0.01 * i, 2, undefined, 40 + i));
    const { synth } = renderOffline({}, many, 0.5);
    expect(synth.sounding).toBe(MAX_VOICES);
    const extended = renderOffline({ release: 0 }, [note(0, 0.3)], 1, {
      before: (model, seconds) => {
        if (seconds > 0.1 && seconds < 0.11) model.add([note(0, 0.8)]);
      },
    });
    expect(decibels(rms(extended.left, 0.5, 0.7))).toBeGreaterThan(-40);
    const late = renderOffline({}, [], 1, {
      before: (model, seconds) => {
        if (seconds > 0.5 && seconds < 0.51) model.add([note(0, 0.2)]);
      },
    });
    expect(peak(late.left)).toBe(0);
  });

  it('forgets waiting notes on clear and cuts everything on silence', () => {
    const cleared = renderOffline({}, [note(0, 0.3), note(0.6, 0.9)], 1.2, {
      before: (model, seconds) => {
        if (seconds > 0.2 && seconds < 0.21) model.clear();
      },
    });
    expect(peak(cleared.left, 0, 0.3)).toBeGreaterThan(0.01);
    expect(peak(cleared.left, 0.9, 1.2)).toBe(0);
    const cut = renderOffline({ release: 1 }, [note(0, 2)], 1, {
      before: (model, seconds) => {
        if (seconds > 0.5 && seconds < 0.503) model.silence();
      },
    });
    expect(peak(cut.left, 0.3, 0.5)).toBeGreaterThan(0.01);
    expect(peak(cut.left, 0.52, 1)).toBe(0);
    expect(cut.synth.finished).toBe(true);
    // The fade of the cut has no step that would click.
    const from = at(0.495);
    let step = 0;
    for (let i = from; i < at(0.52); i++) {
      step = Math.max(step, Math.abs(cut.left[i + 1] - cut.left[i]));
    }
    expect(step).toBeLessThan(peak(cut.left, 0.3, 0.5));
  });
});
