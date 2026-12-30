import { describe, expect, it } from 'vitest';
import {
  ACID_KITS,
  BASS_SOUNDS,
  CHORD_SOUNDS,
  LEAD_SOUNDS,
  SONG_KITS,
} from '../shared/generated-sounds.js';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { composeRandomAcid } from '../shared/random-acid.js';
import { isKitId, KITS, trackKit, voices } from './drum-kit.js';
import { engineValues } from './engines/engine.js';
import { engineOf } from './engines/registry.js';

const SOUNDS = { bass: BASS_SOUNDS, chords: CHORD_SOUNDS, lead: LEAD_SOUNDS };
const kitOf = (id: string) => KITS.find((kit) => kit.toLowerCase() === id)!;
const plays = (id: string, pitch: number) =>
  voices.some(({ pitches, levels }) => pitches.includes(pitch) && levels[kitOf(id)] !== undefined);

describe('the sounds of the generators', () => {
  it('names engines, programs and controls that exist', () => {
    for (const [part, sounds] of Object.entries(SOUNDS)) {
      expect(sounds.length).toBeGreaterThan(1);
      expect(new Set(sounds.map((sound) => JSON.stringify(sound))).size).toBe(sounds.length);
      for (const { presetId, patch } of sounds) {
        const engine = engineOf(presetId);
        expect(engine, `${part}: engine ${presetId}`).toBeDefined();
        const program = engine!.programs.find(({ id }) => id === patch.program);
        expect(program, `${part}: program ${patch.program} of ${presetId}`).toBeDefined();
        for (const [id, value] of Object.entries(patch.values)) {
          const param = engine!.params.find((item) => item.id === id);
          expect(param, `${part}: control ${id} of ${presetId}`).toBeDefined();
          expect(value).toBeGreaterThanOrEqual(param!.min);
          expect(value).toBeLessThanOrEqual(param!.max);
          // A control is turned only where the program has another value.
          expect(program!.values[id] ?? param!.initial).not.toBe(value);
        }
      }
    }
  });

  it('gives each part a program that is made for it', () => {
    const category = ({ presetId, patch }: (typeof BASS_SOUNDS)[number]) =>
      engineOf(presetId)!.programs.find(({ id }) => id === patch.program)!.category;
    for (const sound of BASS_SOUNDS) expect(category(sound)).toBe('Bass');
    for (const sound of CHORD_SOUNDS) expect(['Pad', 'Stab']).toContain(category(sound));
    for (const sound of LEAD_SOUNDS) expect(['Lead', 'Pluck']).toContain(category(sound));
  });

  it('plays the eighth notes of the lead as they are written', () => {
    // An arpeggiator would start again on every note of the line.
    for (const { presetId, patch } of LEAD_SOUNDS) {
      const engine = engineOf(presetId)!;
      expect(engine.arpeggio?.(engineValues(engine, patch))).toBeUndefined();
    }
    for (const { presetId, patch } of CHORD_SOUNDS) {
      const engine = engineOf(presetId)!;
      expect(engine.arpeggio?.(engineValues(engine, patch))).toBeUndefined();
      // A chord needs more than one voice.
      expect(engine.monophonic?.(engineValues(engine, patch)) ?? false).toBe(false);
    }
  });

  it('plays the bass of Otava at the octave of its notes', () => {
    for (const { presetId, patch } of BASS_SOUNDS) {
      const engine = engineOf(presetId)!;
      if (presetId === 'otava') expect(engineValues(engine, patch).octave).toBe(0);
    }
  });

  it('names drum machines that exist and have the drums of a song', () => {
    for (const id of [...SONG_KITS, ...ACID_KITS]) {
      expect(isKitId(id), id).toBe(true);
      expect(trackKit({ presetId: id }).toLowerCase()).toBe(id);
    }
    // Kick, clap and closed hi-hat
    for (const id of SONG_KITS)
      for (const pitch of [36, 39, 42]) expect(plays(id, pitch), `${id}: ${pitch}`).toBe(true);
    // Every drum machine of acid has at least the kick, the snare and the closed hi-hat.
    for (const id of ACID_KITS)
      for (const pitch of [36, 38, 42]) expect(plays(id, pitch), `${id}: ${pitch}`).toBe(true);
  });

  it('reaches the tracks of the generated projects', () => {
    for (const seed of [0, 1, 42, 303, 2 ** 32 - 1]) {
      const song = composeProject({ ...DEFAULT_BRIEF, seed }, 'song');
      for (const track of song.tracks) {
        if (track.channel === 9) expect(isKitId(track.presetId)).toBe(true);
        else {
          const engine = engineOf(track.presetId);
          expect(engine?.programs.some(({ id }) => id === track.patch?.program)).toBe(true);
        }
      }
      const acid = composeRandomAcid({ seed, title: 'Acid', bpm: 128 }, 'acid');
      expect(isKitId(acid.tracks[0].presetId)).toBe(true);
    }
  });
});
