import { describe, expect, it } from 'vitest';
import { MAX_LINES } from './dsp.js';
import type { IlmatarNote, IlmatarValues } from './dsp.js';
import { renderOffline } from './offline.js';
import type { OfflineOptions } from './offline.js';
import { ILMATAR_PROGRAMS } from './programs.js';

const RATE = 48_000;
/** A voice without chance in it, so that a test measures one thing */
const PLAIN = { tune: 1, vibrato: 0, turns: 0, color: 0, compress: 0, inhale: 0 };
const [MM, OOH, AAH] = [0, 1, 2];

const note = (
  start: number,
  end: number,
  pitch = 57,
  word?: string,
  part = 0,
  extra: Partial<IlmatarNote> = {},
): IlmatarNote => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...(word !== undefined && { lyric: { word, part } }),
  ...extra,
});
const render = (
  values: IlmatarValues,
  notes: readonly IlmatarNote[],
  seconds: number,
  options?: OfflineOptions,
) => renderOffline(values, notes, seconds, options);

const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const at = (seconds: number) => Math.round(seconds * RATE);
const decibels = (power: number) => 10 * Math.log10(power + 1e-20);
const peak = (side: Float32Array, from = 0, to = side.length / RATE) =>
  side.subarray(at(from), at(to)).reduce((top, x) => Math.max(top, Math.abs(x)), 0);
const level = (side: Float32Array, from: number, to: number) => {
  const part = side.subarray(at(from), at(to));
  return decibels(part.reduce((sum, x) => sum + x * x, 0) / part.length);
};

/** Power of the sound at one frequency, over a part of it */
function probe(side: Float32Array, frequency: number, from: number, seconds: number) {
  const size = at(seconds);
  const start = at(from);
  const w = (2 * Math.PI * frequency) / RATE;
  let re = 0;
  let im = 0;
  for (let i = 0; i < size; i++) {
    const x = side[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    re += x * Math.cos(w * i);
    im += x * Math.sin(w * i);
  }
  return ((re * re + im * im) * 4) / size ** 2;
}

/** The level above a frequency, after two high-pass filters of 12 dB for each octave */
function above(side: Float32Array, corner: number, from: number, to: number) {
  const out = Float64Array.from(side);
  const w = (2 * Math.PI * corner) / RATE;
  const alpha = Math.sin(w) / Math.SQRT2;
  const c = Math.cos(w);
  const [b, a1, a2] = [
    (1 + c) / 2 / (1 + alpha),
    (-2 * c) / (1 + alpha),
    (1 - alpha) / (1 + alpha),
  ];
  for (let stage = 0; stage < 4; stage++) {
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      const y = b * (x - 2 * x1 + x2) - a1 * y1 - a2 * y2;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      out[i] = y;
    }
  }
  return level(Float32Array.from(out), from, to);
}

/**
 * The pitch of a sound around a moment, from how alike it is to itself a period later. Two periods
 * are as alike as one, so the pitches to look among span less than an octave.
 */
function pitchAt(side: Float32Array, seconds: number, low = 54, high = 65) {
  const start = at(seconds) - 700;
  let best = 0;
  let found = 0;
  for (let pitch = low; pitch <= high; pitch += 0.1) {
    const lag = RATE / hz(pitch);
    const whole = Math.floor(lag);
    const part = lag - whole;
    let same = 0;
    let a = 0;
    let b = 0;
    for (let i = start; i < start + 1400; i++) {
      const x = side[i];
      const y = side[i + whole] * (1 - part) + side[i + whole + 1] * part;
      same += x * y;
      a += x * x;
      b += y * y;
    }
    const alike = same / Math.sqrt(a * b + 1e-12);
    if (alike > best) [best, found] = [alike, pitch];
  }
  return found;
}

describe('Ilmatar pitch', () => {
  it('sings its notes in tune, low and high', () => {
    for (const pitch of [45, 57, 69, 76]) {
      const { left } = render({ ...PLAIN, sound: AAH }, [note(0.1, 1.4, pitch)], 1.4);
      const powers = [-40, 0, 40].map((cents) =>
        probe(left, hz(pitch) * 2 ** (cents / 1200), 0.4, 0.9),
      );
      expect(Math.max(...powers), `${pitch}`).toBe(powers[1]);
    }
  });

  it('steps from note to note with Hard tune and glides without it', () => {
    const notes = [note(0.1, 0.8, 57), note(0.8, 1.6, 64)];
    const middle = (tune: number) => {
      const { left } = render({ ...PLAIN, sound: AAH, tune }, notes, 1.6);
      expect(pitchAt(left, 0.6)).toBeCloseTo(57, 0);
      expect(pitchAt(left, 1.4)).toBeCloseTo(64, 0);
      // How long the way from the one to the other takes
      let ms = 0;
      for (let t = 0.7; t < 1.1; t += 0.01) {
        const pitch = pitchAt(left, t);
        if (pitch > 57.6 && pitch < 63.4) ms += 10;
      }
      return ms;
    };
    const [hard, free] = [middle(1), middle(0)];
    expect(hard).toBeLessThanOrEqual(30);
    expect(free).toBeGreaterThanOrEqual(hard + 30);
  });

  it('adds the vibrato late, and less of it with Hard tune', () => {
    const spread = (tune: number, from: number) => {
      const values = { ...PLAIN, sound: AAH, tune, vibrato: 1 };
      const { left } = render(values, [note(0.1, 2.4, 57)], 2.4);
      const line = Array.from({ length: 20 }, (_, i) => pitchAt(left, from + i * 0.02, 54, 60));
      return Math.max(...line) - Math.min(...line);
    };
    expect(spread(0, 1.6)).toBeGreaterThan(0.6);
    expect(spread(1, 1.6)).toBeLessThan(0.3);
  });

  it('visits a neighbour of the melody only where Turns lets it', () => {
    const notes = [note(0.1, 0.5, 59), note(0.5, 2.5, 57)];
    const visits = (turns: number) => {
      const { left } = render({ ...PLAIN, sound: AAH, turns }, notes, 2.5);
      const line = Array.from({ length: 80 }, (_, i) => pitchAt(left, 0.75 + i * 0.02, 54, 62));
      return line.filter((pitch) => Math.abs(pitch - 59) < 0.3).length;
    };
    expect(visits(0)).toBe(0);
    expect(visits(1)).toBeGreaterThan(2);
  });
});

describe('Ilmatar sound', () => {
  it('has no hiss over the voice in any program', () => {
    // The voice itself ends near 8 kHz, so noise above it is heard even when it is quiet.
    for (const { id, values } of ILMATAR_PROGRAMS) {
      const { left } = render({ ...values, compress: 0 }, [note(0.4, 1.4, 60)], 1.6);
      const hiss = above(left, 9000, 0.7, 1.3) - level(left, 0.7, 1.3);
      expect(hiss, id).toBeLessThan(-50);
    }
  });

  it('gets quieter without more air at the end of a note', () => {
    const { left } = render({ ...PLAIN, sound: AAH, breath: 0.3 }, [note(0.1, 1, 60)], 1.6);
    const held = above(left, 9000, 0.5, 0.9);
    expect(above(left, 9000, 1.05, 1.15)).toBeLessThan(held);
    expect(above(left, 9000, 1.15, 1.25)).toBeLessThan(held - 6);
  });

  it('hums with a closed mouth, darker than an open vowel', () => {
    const bright = (sound: number) => {
      const { left } = render({ ...PLAIN, sound }, [note(0.1, 1.2)], 1.2);
      return above(left, 2500, 0.5, 1.1) - level(left, 0.5, 1.1);
    };
    expect(bright(MM)).toBeLessThan(bright(AAH) - 12);
  });

  it('gives a held note color: its strength moves, and more so with the control up', () => {
    const range = (color: number) => {
      const { left } = render({ ...PLAIN, sound: AAH, color }, [note(0.1, 2.6)], 2.6);
      const levels = Array.from({ length: 18 }, (_, i) => level(left, 0.5 + i / 10, 0.6 + i / 10));
      return Math.max(...levels) - Math.min(...levels);
    };
    expect(range(1)).toBeGreaterThan(range(0) + 1.5);
  });

  it('says the consonants before the beat and holds the vowel from it', () => {
    const { left } = render({ ...PLAIN, language: 0 }, [note(0.5, 1.2, 57, 'see')], 1.4);
    // The S is noise, high up, and it is over soon after the beat.
    expect(above(left, 4000, 0.4, 0.48)).toBeGreaterThan(above(left, 4000, 0.02, 0.2) + 30);
    expect(level(left, 0.7, 1.1)).toBeGreaterThan(level(left, 0.4, 0.48));
  });

  it('says words in every language, and different ones differently', () => {
    const words = ['silent', 'hiljaa', 'lune', 'schön'];
    const sounds = words.map((word, language) => {
      const { left, synth } = render({ ...PLAIN, language }, [note(0.4, 1, 57, word)], 1.8);
      expect(peak(left), word).toBeGreaterThan(0.05);
      expect(left.every(Number.isFinite), word).toBe(true);
      expect(synth.finished, word).toBe(true);
      return left;
    });
    expect(new Set(sounds.map((side) => side[at(0.7)])).size).toBe(4);
  });

  it('carries the last vowel on through a note without words', () => {
    const vowel = (word: string) => {
      const notes = [note(0.4, 0.9, 57, word), note(0.9, 1.6, 57)];
      const { left } = render({ ...PLAIN, language: 1 }, notes, 1.6);
      return above(left, 1600, 1.1, 1.5) - level(left, 1.1, 1.5);
    };
    expect(vowel('ii')).toBeGreaterThan(vowel('uu') + 6);
  });

  it('sings a chord with a line for each note', () => {
    const chord = [57, 61, 64];
    const { left } = render(
      { ...PLAIN, sound: OOH },
      chord.map((p) => note(0.1, 1.4, p)),
      1.4,
    );
    const floor = probe(left, hz(59), 0.4, 0.9);
    for (const pitch of chord) expect(probe(left, hz(pitch), 0.4, 0.9)).toBeGreaterThan(20 * floor);
  });

  it('spreads a choir to both sides and keeps one singer in the middle', () => {
    const one = render({ ...PLAIN, voices: 0, spread: 1 }, [note(0.1, 1)], 1);
    expect(one.left).toEqual(one.right);
    const many = render({ ...PLAIN, voices: 3, spread: 1 }, [note(0.1, 1)], 1);
    let [same, a, b] = [0, 0, 0];
    many.left.forEach((x, i) => {
      same += x * many.right[i];
      a += x * x;
      b += many.right[i] ** 2;
    });
    expect(same / Math.sqrt(a * b)).toBeLessThan(0.9);
  });

  it('is louder for a harder note', () => {
    const loud = (velocity: number) => {
      const notes = [note(0.1, 1, 57, undefined, 0, { velocity })];
      return level(render({ ...PLAIN }, notes, 1).left, 0.3, 0.9);
    };
    expect(loud(1)).toBeGreaterThan(loud(0.4) + 4);
  });

  it('keeps every program within its level, alone and as a chord', () => {
    for (const { id, values } of ILMATAR_PROGRAMS) {
      const chord = [57, 60, 64].map((pitch) =>
        note(0.4, 1.1, pitch, undefined, 0, { velocity: 0.8 }),
      );
      const { left, right } = render(values, chord, 1.2);
      const top = 20 * Math.log10(Math.max(peak(left), peak(right)));
      expect(top, id).toBeGreaterThan(-20);
      expect(top, id).toBeLessThan(-3);
    }
  });
});

describe('Ilmatar on the clock', () => {
  const song = [
    note(0.3, 0.7, 57, 'si-lent', 0),
    note(0.7, 1.1, 60, 'si-lent', 1),
    note(1.4, 1.8, 62),
    note(1.4, 1.8, 65),
  ];

  it('gives the same samples every time, for any size of block', () => {
    const first = render({ voices: 1 }, song, 2.2);
    expect(render({ voices: 1 }, song, 2.2).left).toEqual(first.left);
    const small = render({ voices: 1 }, song, 2.2, { block: 37 });
    expect(small.left).toEqual(first.left);
    expect(small.right).toEqual(first.right);
  });

  it('gives the same samples for notes that arrive while it sings', () => {
    const waiting = [...song];
    const { left } = render({}, [], 2.2, {
      before: (synth, seconds) => {
        while (waiting.length && waiting[0].start < seconds + 0.6) synth.add([waiting.shift()!]);
      },
    });
    expect(left).toEqual(render({}, song, 2.2).left);
  });

  it('is silent and finished without notes, and again after them', () => {
    const { left, synth } = render({}, [], 0.2);
    expect(peak(left)).toBe(0);
    expect(synth.finished).toBe(true);
    const after = render({}, [note(0.1, 0.5)], 2);
    expect(after.synth.finished).toBe(true);
    expect(peak(after.left, 1.8)).toBe(0);
  });

  it('forgets the notes that have not started, and sings the sounding one to its end', () => {
    const { left } = render({ ...PLAIN }, [note(0.1, 0.9), note(1.4, 1.9)], 2, {
      before: (synth, seconds) => {
        if (Math.abs(seconds - 0.4) < 0.001) synth.clear();
      },
    });
    expect(level(left, 0.6, 0.85)).toBeGreaterThan(-35);
    expect(peak(left, 1.5, 2)).toBe(0);
  });

  it('falls silent within a few milliseconds when it is told to', () => {
    let told = false;
    const { left, synth } = render({}, [note(0.1, 2)], 1, {
      before: (synth, seconds) => {
        if (told || seconds < 0.5) return;
        told = true;
        synth.silence();
      },
    });
    expect(peak(left, 0.51)).toBe(0);
    expect(synth.finished).toBe(true);
  });

  it('sings no more lines than it has', () => {
    const many = Array.from({ length: 10 }, (_, i) => note(0.1, 0.6, 50 + i * 2));
    let most = 0;
    render({}, many, 0.7, { before: (synth) => (most = Math.max(most, synth.sounding)) });
    expect(most).toBe(MAX_LINES);
  });
});
