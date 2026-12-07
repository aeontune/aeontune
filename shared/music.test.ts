import { describe, expect, it } from 'vitest';
import { BAR, compose, DEFAULT_BRIEF, GENRES, validateBrief } from './music.js';
import { exportMidi, vlq } from './midi.js';

describe('composition', () => {
  it('is deterministic and has a complete arrangement', () => {
    const song = compose(DEFAULT_BRIEF);
    expect(compose(DEFAULT_BRIEF)).toEqual(song);
    expect(song.duration).toBe(32 * BAR);
    expect(song.tracks).toHaveLength(6);
    expect(song.sections.map((s) => s.tick)).toEqual([0, 8, 16, 24].map((n) => n * BAR));
  });

  it('keeps all notes in range in all supported genres', () => {
    for (const genre of GENRES) {
      const song = compose({ ...DEFAULT_BRIEF, genre, root: 11, barsPerSection: 32 });
      for (const track of song.tracks) {
        for (const note of track.notes) {
          expect(Number.isInteger(note.tick)).toBe(true);
          expect(note.pitch).toBeGreaterThanOrEqual(0);
          expect(note.pitch).toBeLessThanOrEqual(127);
          expect(note.tick + note.duration).toBeLessThanOrEqual(song.duration);
          expect(note.duration).toBeGreaterThan(0);
        }
      }
    }
  });

  it('rejects invalid provider data', () => {
    expect(() => validateBrief({ ...DEFAULT_BRIEF, bpm: 0 })).toThrow();
    expect(() => validateBrief({ ...DEFAULT_BRIEF, chordDegrees: [0, 1, 2, 7] })).toThrow();
    expect(() => validateBrief(null)).toThrow();
  });
});

describe('MIDI', () => {
  it('encodes variable-length quantities', () => {
    expect(vlq(0)).toEqual([0]);
    expect(vlq(128)).toEqual([129, 0]);
    expect(vlq(16383)).toEqual([255, 127]);
    expect(() => vlq(-1)).toThrow();
  });

  it('writes Type 1 with a conductor and one track per musical track', () => {
    const song = compose(DEFAULT_BRIEF);
    const bytes = exportMidi(song);
    const view = new DataView(bytes.buffer);
    const text = (offset: number, length: number) =>
      String.fromCharCode(...bytes.slice(offset, offset + length));
    expect(text(0, 4)).toBe('MThd');
    expect(view.getUint32(4)).toBe(6);
    expect(view.getUint16(8)).toBe(1);
    expect(view.getUint16(10)).toBe(song.tracks.length + 1);
    expect(view.getUint16(12)).toBe(480);
    let offset = 14;
    for (let track = 0; track < song.tracks.length + 1; track++) {
      expect(text(offset, 4)).toBe('MTrk');
      const length = view.getUint32(offset + 4);
      offset += 8 + length;
      expect(Array.from(bytes.slice(offset - 3, offset))).toEqual([255, 47, 0]);
    }
    expect(offset).toBe(bytes.length);
  });
});
