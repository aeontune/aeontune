import { describe, expect, it } from 'vitest';
import {
  GM_DRUM_CHANNEL,
  GM_ENGINE_ID,
  GM_FAMILIES,
  GM_PERCUSSION,
  GM_PERCUSSION_FIRST,
  GM_PERCUSSION_LAST,
  GM_PROGRAM_COUNT,
  GM_PROGRAM_NAMES,
  GM_PROGRAMS,
  gmFamily,
  gmProgramId,
  gmProgramNumber,
  trackGmProgram,
} from './general-midi.js';
import { validateProject } from './project.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';

describe('General MIDI sound set', () => {
  it('has 128 programs in 16 families of eight, in the order of the standard', () => {
    expect(GM_PROGRAM_COUNT).toBe(128);
    expect(GM_PROGRAMS).toHaveLength(128);
    expect(GM_FAMILIES).toHaveLength(16);
    expect(GM_PROGRAMS.map(({ number }) => number)).toEqual(
      Array.from({ length: 128 }, (_, index) => index),
    );
    expect(GM_PROGRAMS.map(({ name }) => name)).toEqual([...GM_PROGRAM_NAMES]);
    expect(new Set(GM_PROGRAM_NAMES).size).toBe(128);
    for (const [index, family] of GM_FAMILIES.entries()) {
      const members = GM_PROGRAMS.filter((program) => program.family === family);
      expect(members.map(({ number }) => number)).toEqual(
        Array.from({ length: 8 }, (_, place) => index * 8 + place),
      );
      expect(gmFamily(index * 8)).toBe(family);
      expect(gmFamily(index * 8 + 7)).toBe(family);
    }
    // Landmarks of the list, by the numbers that a Program Change carries
    const name = (number: number) => [GM_PROGRAMS[number].name, GM_PROGRAMS[number].family];
    expect(name(0)).toEqual(['Acoustic Grand Piano', 'Piano']);
    expect(name(24)).toEqual(['Acoustic Guitar (nylon)', 'Guitar']);
    expect(name(33)).toEqual(['Electric Bass (finger)', 'Bass']);
    expect(name(40)).toEqual(['Violin', 'Strings']);
    expect(name(48)).toEqual(['String Ensemble 1', 'Ensemble']);
    expect(name(56)).toEqual(['Trumpet', 'Brass']);
    expect(name(73)).toEqual(['Flute', 'Pipe']);
    expect(name(80)).toEqual(['Lead 1 (square)', 'Synth Lead']);
    expect(name(88)).toEqual(['Pad 1 (new age)', 'Synth Pad']);
    expect(name(104)).toEqual(['Sitar', 'Ethnic']);
    expect(name(127)).toEqual(['Gunshot', 'Sound Effects']);
  });

  it('maps every program number from 0 to 127 to one ID and back', () => {
    const ids = GM_PROGRAMS.map(({ id }) => id);
    expect(new Set(ids).size).toBe(128);
    const numbers = new Set<number>();
    for (let number = 0; number < 128; number++) {
      const id = gmProgramId(number);
      expect(id).toBe(ids[number]);
      // Valid as the program of a saved patch
      expect(id).toMatch(/^gm-\d{3}-[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(id.length).toBeLessThanOrEqual(100);
      expect(id.startsWith(`gm-${String(number + 1).padStart(3, '0')}-`)).toBe(true);
      expect(gmProgramNumber(id)).toBe(number);
      numbers.add(gmProgramNumber(id)!);
    }
    expect([...numbers]).toEqual(Array.from({ length: 128 }, (_, index) => index));
    expect(ids[0]).toBe('gm-001-acoustic-grand-piano');
    expect(ids[24]).toBe('gm-025-acoustic-guitar-nylon');
    expect(ids[87]).toBe('gm-088-lead-8-bass-lead');
    expect(ids[127]).toBe('gm-128-gunshot');
  });

  it('reads the number from the ID and refuses everything else', () => {
    // The number decides, so a name that is spelled differently later keeps its program.
    expect(gmProgramNumber('gm-008-clavi')).toBe(7);
    expect(gmProgramNumber('gm-128')).toBe(127);
    for (const id of [
      'gm-000-nothing',
      'gm-129-nothing',
      'gm-1-acoustic-grand-piano',
      'gm-0001-acoustic-grand-piano',
      'GM-001-acoustic-grand-piano',
      'gm-001_acoustic',
      'plough-pluck',
      '',
      undefined,
      null,
      7,
    ]) {
      expect(gmProgramNumber(id), String(id)).toBeUndefined();
    }
    for (const number of [-1, 128, 1.5, Number.NaN]) {
      expect(() => gmProgramId(number)).toThrow(RangeError);
      expect(() => gmFamily(number)).toThrow(RangeError);
    }
  });

  it('gives a program to tracks of the General MIDI instrument only', () => {
    const track = (presetId: string | null, program?: unknown, channel = 3) => ({
      presetId,
      channel,
      ...(program === undefined ? {} : { patch: { program } }),
    });
    expect(trackGmProgram(track(GM_ENGINE_ID, 'gm-074-flute'))).toBe(73);
    // A track without a patch plays the first program, as the instrument does.
    expect(trackGmProgram(track(GM_ENGINE_ID))).toBe(0);
    expect(trackGmProgram(track(GM_ENGINE_ID, 'plough-pluck'))).toBe(0);
    expect(trackGmProgram(track('otava', 'gm-074-flute'))).toBeUndefined();
    expect(trackGmProgram(track('pluck'))).toBeUndefined();
    expect(trackGmProgram(track(null))).toBeUndefined();
    // Channel 10 has no programs in General MIDI Level 1.
    expect(GM_DRUM_CHANNEL).toBe(9);
    expect(trackGmProgram(track(GM_ENGINE_ID, 'gm-074-flute', 9))).toBeUndefined();
    expect(trackGmProgram(track('gm', undefined, 9))).toBeUndefined();
  });

  it('saves the ID of every program as the patch of a track', () => {
    const project = composeProject(DEFAULT_BRIEF, 'gm-patch');
    for (const { id } of GM_PROGRAMS) {
      const saved = validateProject({
        ...project,
        tracks: project.tracks.map((track) =>
          track.id === 'lead'
            ? { ...track, presetId: GM_ENGINE_ID, patch: { program: id, values: {} } }
            : track,
        ),
      });
      expect(saved.tracks.find((track) => track.id === 'lead')?.patch?.program).toBe(id);
    }
  });

  it('names every key of the percussion map from 35 to 81', () => {
    expect([GM_PERCUSSION_FIRST, GM_PERCUSSION_LAST]).toEqual([35, 81]);
    expect(Object.keys(GM_PERCUSSION).map(Number)).toEqual(
      Array.from({ length: 47 }, (_, index) => 35 + index),
    );
    expect(new Set(Object.values(GM_PERCUSSION)).size).toBe(47);
    expect(GM_PERCUSSION[36]).toBe('Bass Drum 1');
    expect(GM_PERCUSSION[38]).toBe('Acoustic Snare');
    expect(GM_PERCUSSION[42]).toBe('Closed Hi-Hat');
    expect(GM_PERCUSSION[81]).toBe('Open Triangle');
  });
});
