import { describe, expect, it } from 'vitest';
import {
  RATE,
  correlation,
  fall,
  hz,
  level,
  note,
  octave,
  peak,
  probe,
  offset,
  render,
} from './test-helpers.js';

/** A bar of sixteenth notes at 140 BPM, every fourth one open and the others muted */
const SIXTEENTH = 15 / 140;
const riff = (length = 32) =>
  Array.from({ length }, (_, step) =>
    note(
      0.05 + step * SIXTEENTH,
      0.05 + (step + (step % 4 ? 0.5 : 1)) * SIXTEENTH,
      [50, 50, 48, 50, 53, 50, 62, 50][step % 8],
      step % 8 ? 0.75 : 0.95,
    ),
  );
const BPM = { bpm: 140 };

describe('Ilmarinen signal model', () => {
  it('plays in tune from D#2 to A5', () => {
    for (const pitch of [39, 45, 50, 57, 64, 69, 76, 81]) {
      // Without drive, which adds difference tones of the stretched partials beside the note
      const { left } = render({ drive: 0, damp: 0.2 }, [note(0, 2, pitch)], 1.4, BPM);
      expect(Math.abs(offset(left, hz(pitch))), `pitch ${pitch}`).toBeLessThan(2);
    }
  });

  it('lets a muted note fall 10 dB in 25 to 85 ms, at every drive and pitch', () => {
    for (const pitch of [39, 50, 62]) {
      for (const drive of [0.5, 0.75, 1]) {
        const { left } = render({ drive }, [note(0.05, 0.05 + SIXTEENTH / 2, pitch)], 1, BPM);
        // The window of the level holds a period of the lowest note.
        const time = fall(left, 0.05, 10, 0.016);
        expect(time, `pitch ${pitch} drive ${drive}`).toBeGreaterThanOrEqual(25);
        expect(time, `pitch ${pitch} drive ${drive}`).toBeLessThanOrEqual(85);
      }
    }
  });

  it('follows the Length of the mute', () => {
    const time = (muteTime: number) =>
      fall(render({ muteTime }, [note(0.05, 0.05 + SIXTEENTH / 2)], 1, BPM).left, 0.05);
    expect(time(0)).toBeLessThan(time(0.5));
    expect(time(0.5)).toBeLessThan(time(1));
  });

  it('holds an open note for two bars and ends it when the note ends', () => {
    const { left } = render({ sustain: 1 }, [note(0.05, 3.5)], 4, BPM);
    expect(Math.abs(level(left, 0.2, 0.5) - level(left, 3.1, 3.4))).toBeLessThan(4.8);
    expect(level(left, 3.65, 3.9)).toBeLessThan(level(left, 3.1, 3.4) - 60);
  });

  it('plays a note of a sixteenth open and a shorter one muted', () => {
    const { left } = render({}, [note(0.05, 0.05 + SIXTEENTH), note(1, 1 + SIXTEENTH / 2)], 2, BPM);
    // 80 ms in, the open note still sounds and the muted one has gone.
    expect(level(left, 0.11, 0.14) - level(left, 1.11, 1.14)).toBeGreaterThan(12);
  });

  it('starts a note in under 8 ms', () => {
    const { left } = render({}, [note(0.05, 0.3)], 0.5, BPM);
    expect(level(left, 0.05, 0.058)).toBeGreaterThan(level(left, 0.1, 0.2) - 6);
  });

  it('raises an accented note by about 5 dB', () => {
    const { left } = render({}, [note(0.05, 0.4, 50, 0.75), note(1, 1.35, 50, 0.95)], 2, BPM);
    const accent = level(left, 1.05, 1.3) - level(left, 0.1, 0.35);
    expect(accent).toBeGreaterThan(3.5);
    expect(accent).toBeLessThan(7.5);
  });

  it('has a cabinet: little bass, and a steep fall from the 4 kHz to the 8 kHz octave', () => {
    const { left } = render({}, riff(), 3.6, BPM);
    const end = 3.4;
    const drop = octave(left, 4000, 0, end) - octave(left, 8000, 0, end);
    expect(drop).toBeGreaterThan(18);
    expect(drop).toBeLessThan(26);
    expect(octave(left, 63, 0, end)).toBeLessThan(octave(left, 1000, 0, end) - 25);
  });

  it('goes from dark to bright with Tone', () => {
    const end = 3.4;
    const tilt = (tone: number) => {
      const { left } = render({ tone }, riff(), 3.6, BPM);
      return octave(left, 2000, 0, end) - octave(left, 500, 0, end);
    };
    expect(tilt(0.9)).toBeGreaterThan(tilt(0.2) + 5);
  });

  it('adds a fifth above the note from one note', () => {
    const { left } = render({ chord: 1, drive: 0.1 }, [note(0, 2, 57)], 1.5, BPM);
    const single = render({ chord: 0, drive: 0.1 }, [note(0, 2, 57)], 1.5, BPM).left;
    // The fifth is a string of its own, a fifth above in equal temperament.
    expect(Math.abs(offset(left, hz(64)))).toBeLessThan(2);
    expect(probe(left, hz(64))).toBeGreaterThan(probe(single, hz(64)) + 20);
  });

  it('is mono without width and two takes apart with it', () => {
    const mono = render({ width: 0 }, riff(), 3.6, BPM);
    expect(correlation(mono.left, mono.right)).toBeCloseTo(1, 6);
    const wide = render({ width: 1 }, riff(), 3.6, BPM);
    expect(Math.abs(correlation(wide.left, wide.right))).toBeLessThan(0.2);
    const half = render({ width: 0.5 }, riff(), 3.6, BPM);
    expect(correlation(half.left, half.right)).toBeGreaterThan(0.4);
    expect(correlation(half.left, half.right)).toBeLessThan(0.9);
  });

  it('renders the same samples every time, whatever the block size', () => {
    const values = { width: 1, chord: 1 };
    const a = render(values, riff(), 3.6, BPM);
    const b = render(values, riff(), 3.6, { ...BPM, block: 1000 });
    expect(b.left).toEqual(a.left);
    expect(b.right).toEqual(a.right);
  });

  it('stays under full scale and ends in silence', () => {
    const { left, right, synth } = render({ width: 1, drive: 1, chord: 4 }, riff(), 4, BPM);
    expect(Math.max(peak(left), peak(right))).toBeLessThan(1);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(synth.finished).toBe(true);
    expect(peak(left.subarray(Math.round(3.9 * RATE)))).toBe(0);
  });

  it('plays on after a cut in the last moment before it rests', () => {
    const block = 32;
    const play = (cutAt: number) => {
      let rests = 0;
      const { left } = render({}, [note(0, 0.1, 45)], 3, {
        block,
        before: (guitar, seconds) => {
          if (guitar.finished && seconds > 0.1) rests ||= seconds;
          if (Math.abs(seconds - cutAt) < block / RATE / 2) {
            guitar.silence();
            guitar.add([note(2.5, 2.8, 45)]);
          }
        },
      });
      return { left, rests };
    };
    const { rests } = play(-1);
    expect(rests).toBeGreaterThan(0.1);
    for (const blocks of [2, 4]) {
      const { left } = play(rests - (blocks * block) / RATE);
      expect(level(left, 2.5, 2.8)).toBeGreaterThan(-60);
    }
  });

  it('cuts the sound on silence and forgets waiting notes on clear', () => {
    let done = false;
    const { left, synth } = render({ sustain: 1 }, [note(0.05, 3), note(2, 2.5)], 3, {
      ...BPM,
      before: (guitar, seconds) => {
        if (done || seconds < 1) return;
        done = true;
        guitar.clear();
        guitar.silence();
      },
    });
    expect(peak(left.subarray(Math.round(1.1 * RATE)))).toBe(0);
    expect(synth.finished).toBe(true);
  });

  describe('slides and bends', () => {
    it('slides to a connected note without a new pick', () => {
      const slid = render({ drive: 0 }, [note(0.05, 0.5, 57), note(0.5, 2, 59, 0.75, 57)], 2, BPM);
      expect(Math.abs(offset(slid.left, hz(59), 0.9, 1))).toBeLessThan(2);
      const picked = render({ drive: 0 }, [note(0.05, 0.5, 57), note(0.5, 2, 59)], 2, BPM);
      // A pick is a burst of treble at the start of the note, and a slide has none.
      const burst = (audio: Float32Array) => octave(audio, 4000, 0.45, 0.65);
      expect(burst(slid.left)).toBeLessThan(burst(picked.left) - 10);
    });

    it('takes the time of the Slide control to arrive', () => {
      const late = (glide: number) => {
        const { left } = render(
          { drive: 0, glide },
          [note(0.05, 0.5, 57), note(0.5, 2, 59, 0.75, 57)],
          2,
          BPM,
        );
        // Right after the slide starts, how much of the sound is still at the old pitch
        return probe(left, hz(57), 0.5, 0.1) - probe(left, hz(59), 0.5, 0.1);
      };
      expect(late(1)).toBeGreaterThan(late(0) + 10);
    });

    it('slides from a note that ended a sample before, as rounding may have it', () => {
      // At 48 kHz the first note ends one sample before the second one starts.
      const early = [note(0.05, 0.5 - 1 / RATE, 57), note(0.5, 2, 59, 0.75, 57)];
      const picked = [note(0.05, 0.5, 57), note(0.5, 2, 59)];
      const burst = (notes: typeof early) =>
        octave(render({ drive: 0 }, notes, 2, BPM).left, 4000, 0.45, 0.65);
      expect(burst(early)).toBeLessThan(burst(picked) - 15);
      expect(
        Math.abs(offset(render({ drive: 0 }, early, 2, BPM).left, hz(59), 0.9, 1)),
      ).toBeLessThan(2);
      // A muted note is not slid from: the next note is picked.
      const muted = [note(0.05, 0.08, 57), note(0.08, 2, 59, 0.75, 57)];
      const struck = [note(0.05, 0.08, 57), note(0.08, 2, 59)];
      expect(render({}, muted, 1, BPM).left).toEqual(render({}, struck, 1, BPM).left);
    });

    it('picks a note that slides from nothing', () => {
      const { left } = render({}, [note(0.5, 1, 59, 0.75, 57)], 1.5, BPM);
      expect(level(left, 0.5, 0.9)).toBeGreaterThan(-40);
    });
  });

  describe('chords', () => {
    const chord = [40, 47, 52, 55, 59, 64];
    const strum = (start: number, end: number) => chord.map((pitch) => note(start, end, pitch));

    it('plays six strings at once in Chords and one note in Mono', () => {
      const open = render({ voices: 1, drive: 0, sustain: 1 }, strum(0.05, 2), 1.5, BPM).left;
      for (const pitch of chord) {
        expect(Math.abs(offset(open, hz(pitch))), `pitch ${pitch}`).toBeLessThan(3);
      }
      const mono = render({ voices: 0, drive: 0, sustain: 1 }, strum(0.05, 2), 1.5, BPM).left;
      // The highest of notes that start together is the one that Mono plays.
      expect(probe(mono, hz(64))).toBeGreaterThan(probe(mono, hz(40)) + 30);
      expect(probe(open, hz(40))).toBeGreaterThan(probe(mono, hz(40)) + 30);
    });

    it('ends each note of a chord at its own end', () => {
      const notes = [note(0.05, 0.6, 45), note(0.05, 2, 64)];
      const { left } = render({ voices: 1, drive: 0, sustain: 1 }, notes, 2, BPM);
      expect(probe(left, hz(45), 1, 0.5)).toBeLessThan(probe(left, hz(45), 0.1, 0.5) - 40);
      expect(probe(left, hz(64), 1, 0.5)).toBeGreaterThan(probe(left, hz(64), 0.1, 0.5) - 10);
    });

    it('gives the oldest string to a seventh note', () => {
      // The first note is the only long one. Six more take every string, so it ends with them.
      const seven = [70, ...chord].map((pitch, index) =>
        note(0.05 + 0.1 * index, index ? 1 : 3, pitch),
      );
      const stolen = render({ voices: 1, sustain: 1 }, seven, 2.5, BPM).left;
      const kept = render({ voices: 1, sustain: 1 }, seven.slice(0, 6), 2.5, BPM).left;
      expect(level(kept, 1.5, 2.4)).toBeGreaterThan(-40);
      expect(level(stolen, 1.5, 2.4)).toBeLessThan(-100);
    });

    it('stays under full scale with six strings and every effect', () => {
      const values = { voices: 1, drive: 1, width: 1, flanger: 2, flangerFeedback: 1, wah: 2 };
      const { left, right } = render(values, [...strum(0.05, 1), ...strum(1, 2)], 2.5, BPM);
      expect(Math.max(peak(left), peak(right))).toBeLessThan(1);
      expect(left.every(Number.isFinite)).toBe(true);
    });
  });

  describe('scrapes', () => {
    it('plays a key below E1 as a scrape that lasts as long as its note', () => {
      const { left, synth } = render({}, [note(0.05, 0.55, 24)], 1.2, BPM);
      expect(level(left, 0.15, 0.5)).toBeGreaterThan(-45);
      expect(level(left, 0.9, 1.1)).toBeLessThan(level(left, 0.15, 0.5) - 60);
      expect(synth.finished).toBe(true);
    });

    it('rises on even keys and falls on odd ones', () => {
      const bright = (pitch: number, from: number) => {
        const { left } = render({ drive: 0.2 }, [note(0.05, 0.65, pitch)], 1, BPM);
        return octave(left, 2000, from, from + 0.25) - octave(left, 250, from, from + 0.25);
      };
      expect(bright(24, 0.4)).toBeGreaterThan(bright(24, 0.05) + 3);
      expect(bright(25, 0.05)).toBeGreaterThan(bright(25, 0.4) + 3);
    });
  });

  describe('flanger and wah', () => {
    const wall = { voices: 1, drive: 0.8, sustain: 1 };
    const chord = [40, 47, 52, 55, 59, 64].map((pitch) => note(0.05, 2, pitch));
    const difference = (a: Float32Array, b: Float32Array) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
      return 10 * Math.log10(sum / a.length + 1e-20);
    };

    it('leaves the sound alone while they are off', () => {
      const plain = render(wall, chord, 2, BPM).left;
      const turned = { ...wall, flangerDepth: 1, flangerFeedback: 1, wahSweep: 1, wahPedal: 1 };
      expect(render(turned, chord, 2, BPM).left).toEqual(plain);
    });

    it('sounds different before and after the drive', () => {
      const plain = render(wall, chord, 2, BPM).left;
      for (const effect of ['flanger', 'wah']) {
        const extra: Record<string, number> = effect === 'wah' ? { wahSweep: 0.6 } : {};
        const before = render({ ...wall, ...extra, [effect]: 1 }, chord, 2, BPM).left;
        const after = render({ ...wall, ...extra, [effect]: 2 }, chord, 2, BPM).left;
        expect(difference(before, plain), effect).toBeGreaterThan(level(plain, 0, 2) - 12);
        expect(difference(after, plain), effect).toBeGreaterThan(level(plain, 0, 2) - 12);
        expect(difference(before, after), effect).toBeGreaterThan(level(plain, 0, 2) - 12);
      }
    });

    it('moves the wah with the playing and with its own swing', () => {
      // The corner of the wah is where the sound has its peak: higher with the pedal down.
      const tilt = (values: Record<string, number>) => {
        const { left } = render({ ...wall, wah: 2, ...values }, chord, 2, BPM);
        return octave(left, 2000, 0.3, 1.8) - octave(left, 500, 0.3, 1.8);
      };
      expect(tilt({ wahPedal: 0.9, wahEnvelope: 0 })).toBeGreaterThan(
        tilt({ wahPedal: 0.1, wahEnvelope: 0 }) + 10,
      );
      expect(tilt({ wahPedal: 0.1, wahEnvelope: 1 })).toBeGreaterThan(
        tilt({ wahPedal: 0.1, wahEnvelope: 0 }) + 3,
      );
    });
  });
});
