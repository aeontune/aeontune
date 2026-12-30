import { describe, expect, it } from 'vitest';
import {
  ACID_KITS,
  acidKit,
  BASS_SOUNDS,
  CHORD_SOUNDS,
  LEAD_SOUNDS,
  SONG_KITS,
  songSounds,
} from './generated-sounds.js';
import { BAR, compose, composeProject, DEFAULT_BRIEF, GENRES, validateBrief } from './music.js';
import { exportMidi, vlq } from './midi.js';
import { compileProject } from './project.js';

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

// The first velocities of the hi-hats and the lead of the default song, which its seed draws
const HAT_VELOCITIES = [69, 66, 75, 69, 71, 65];
const LEAD_VELOCITIES = [81, 73, 72, 82, 88, 88];

describe('instruments of a generated song', () => {
  const seeds = Array.from({ length: 300 }, (_, index) => index * 7919);
  const withSeed = (seed: number) => composeProject({ ...DEFAULT_BRIEF, seed }, 'song');

  it('gives every track an instrument that depends only on the seed', () => {
    for (const seed of seeds.slice(0, 40)) {
      const { tracks } = withSeed(seed);
      expect(withSeed(seed).tracks).toEqual(tracks);
      const sounds = songSounds(seed);
      // The three drum tracks share one drum machine.
      for (const track of tracks.slice(0, 3)) {
        expect(track.channel).toBe(9);
        expect(track.presetId).toBe(sounds.kit);
        expect(track.patch).toBeUndefined();
      }
      expect(SONG_KITS).toContain(sounds.kit);
      const [bass, chords, lead] = tracks.slice(3);
      expect([bass.role, chords.role, lead.role]).toEqual(['bass', 'chords', 'lead']);
      expect(BASS_SOUNDS).toContainEqual({ presetId: bass.presetId, patch: bass.patch });
      expect(CHORD_SOUNDS).toContainEqual({ presetId: chords.presetId, patch: chords.patch });
      expect(LEAD_SOUNDS).toContainEqual({ presetId: lead.presetId, patch: lead.patch });
      expect(sounds).toMatchObject({
        bass: { presetId: bass.presetId, patch: bass.patch },
        chords: { presetId: chords.presetId, patch: chords.patch },
        lead: { presetId: lead.presetId, patch: lead.patch },
      });
    }
  });

  it('uses every drum machine and every sound of its lists across seeds', () => {
    const picked = seeds.map(songSounds);
    expect(new Set(picked.map(({ kit }) => kit)).size).toBe(SONG_KITS.length);
    for (const [part, sounds] of [
      ['bass', BASS_SOUNDS],
      ['chords', CHORD_SOUNDS],
      ['lead', LEAD_SOUNDS],
    ] as const) {
      expect(new Set(picked.map((sound) => sound[part])).size).toBe(sounds.length);
      // Every melodic track of a song plays a program of a synth engine.
      for (const { presetId, patch } of sounds) {
        expect(['otava', 'ukko']).toContain(presetId);
        expect(patch.program).not.toBe('');
      }
    }
    expect(new Set(seeds.map(acidKit))).toEqual(new Set(ACID_KITS));
    // The parts are picked apart from each other.
    const pairs = picked.map(({ kit, bass }) => `${kit} ${BASS_SOUNDS.indexOf(bass)}`);
    expect(new Set(pairs).size).toBe(SONG_KITS.length * BASS_SOUNDS.length);
  });

  it('leaves the notes of a seed as they were', () => {
    for (const genre of GENRES) {
      for (const seed of [0, 42, 4294967295]) {
        const brief = { ...DEFAULT_BRIEF, genre, seed };
        const song = compose(brief);
        const compiled = compileProject(composeProject(brief, 'song'));
        expect(compiled.tracks.map(({ notes }) => notes)).toEqual(
          song.tracks.map(({ notes }) => notes),
        );
      }
    }
    // The random numbers of the notes come from the seed alone: these are from before the sounds.
    const { tracks } = compose(DEFAULT_BRIEF);
    expect(tracks[1].notes.slice(0, 6).map(({ velocity }) => velocity)).toEqual(HAT_VELOCITIES);
    expect(tracks[5].notes.slice(0, 6).map(({ velocity }) => velocity)).toEqual(LEAD_VELOCITIES);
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
