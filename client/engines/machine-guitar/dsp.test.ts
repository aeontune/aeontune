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

describe('machine guitar prototype', () => {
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
});
