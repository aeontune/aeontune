import { describe, expect, it } from 'vitest';
import { exportMidi } from './midi.js';
import { compileProject, parseProjectJson, serializeProject } from './project.js';
import { ACID_KITS, acidKit } from './generated-sounds.js';
import { composeRandomAcid, MAX_ACID_SEED, writeAcid } from './random-acid.js';

const BAR = 1920;
const flags = (values: boolean[]) => values.map((value) => (value ? '1' : '0')).join('');
const make = (seed: number) => composeRandomAcid({ seed, title: 'Acid', bpm: 128 }, 'acid');

describe('Random Acid', () => {
  it('writes the same song as the Monolith Player for a seed', () => {
    // Expected values come from the original generator with seed 303.
    const song = writeAcid(303);
    expect(song.total).toBe(63);
    expect(song.patterns.bass[1].pitches).toEqual([
      34, 42, 37, 30, 34, 43, 42, 0, 0, 0, 0, 30, 0, 0, 42, 0,
    ]);
    expect(flags(song.patterns.bass[1].accents)).toBe('0000110000000000');
    expect(song.patterns.drums[2]).toEqual({
      bd: '9...8...9...9...',
      sd: '..............5.',
      rs: '...8...6...5...8',
      ch: '..8...9...9...9.',
      cp: '................',
    });
    expect(song.cut.bass.slice(0, 18).map((cents) => cents + 0)).toEqual([
      -250, -250, -200, -200, -150, -150, -100, -100, -100, -50, -50, 0, 0, 0, 50, 50, 50, 0,
    ]);
    expect(song.order.lead.slice(12, 20)).toEqual([0, 0, 0, 0, 1, 1, 1, 2]);
  });

  it('is deterministic, varies by seed and rejects invalid settings', () => {
    expect(make(1)).toEqual(make(1));
    expect(make(1).patterns).not.toEqual(make(2).patterns);
    for (const seed of [-1, 0.5, Number.NaN, MAX_ACID_SEED + 1])
      expect(() => make(seed)).toThrow('Invalid random seed');
    expect(() => composeRandomAcid({ seed: 1, title: 'Acid', bpm: 99 }, 'acid')).toThrow();
  });

  it('picks the drum machine from the seed and leaves the song as it was', () => {
    const seeds = Array.from({ length: 120 }, (_, index) => index * 7919);
    for (const seed of seeds) {
      const project = make(seed);
      const [drums, bass, lead] = project.tracks;
      expect(drums.presetId).toBe(acidKit(seed));
      expect(ACID_KITS).toContain(drums.presetId);
      expect(make(seed).tracks[0].presetId).toBe(drums.presetId);
      // The two TB-303 tracks stay what they are.
      expect([bass.presetId, lead.presetId]).toEqual(['acid', 'acid']);
      expect([bass.editor, lead.editor]).toEqual(['mono', 'mono']);
    }
    expect(new Set(seeds.map((seed) => make(seed).tracks[0].presetId))).toEqual(new Set(ACID_KITS));
    // The notes still come from the seed alone: the project is the song that writeAcid gives.
    const song = writeAcid(303);
    const project = make(303);
    expect(project.durationTicks).toBe(song.total * BAR);
    expect(project.patterns).toHaveLength(30);
    const bank = (id: string) => project.patterns.filter(({ trackId }) => trackId === id);
    expect(bank('bass')[1].notes.map(({ pitch }) => pitch)).toEqual(
      song.patterns.bass[1].pitches.filter(Boolean),
    );
    expect(bank('drums')[2].notes.filter(({ pitch }) => pitch === 36)).toHaveLength(4);
    expect(project.tracks[1].automation?.cutoff).toHaveLength(song.total);
  });

  it('keeps the arrangement complete and valid across seeds', () => {
    for (const seed of [0, MAX_ACID_SEED, ...Array.from({ length: 100 }, (_, i) => i * 7919)]) {
      const project = make(seed);
      const bars = project.durationTicks / BAR;
      expect(bars).toBeGreaterThanOrEqual(60);
      expect(bars).toBeLessThanOrEqual(90);
      let tick = 0;
      for (const section of project.sections) {
        expect(section.startTick).toBe(tick);
        tick += section.durationTicks;
      }
      expect(tick).toBe(project.durationTicks);
      for (const track of project.tracks.slice(1)) {
        expect(track.automation?.cutoff).toHaveLength(bars);
        expect(track.tb303?.cutoff).toBe(track.automation?.cutoff?.[0].value);
      }
    }
  });

  it('expands clips to the original order of patterns', () => {
    const song = writeAcid(303);
    const { tracks } = compileProject(make(303));
    for (const [index, id] of (['bass', 'lead'] as const).entries()) {
      const expected = song.order[id].flatMap((number, bar) =>
        number < 0
          ? []
          : song.patterns[id][number].pitches.flatMap((pitch, step) =>
              pitch ? [[bar * BAR + step * 120, pitch]] : [],
            ),
      );
      expect(tracks[index + 1].notes.map(({ tick, pitch }) => [tick, pitch])).toEqual(expected);
    }
  });

  it('glides into exactly the notes that Monolith marks as slides', () => {
    const song = writeAcid(303);
    const { tracks } = compileProject(make(303));
    const expected = song.order.lead.flatMap((number, bar) =>
      number < 0
        ? []
        : song.patterns.lead[number].slides.flatMap((slide, step) =>
            slide ? [bar * BAR + step * 120] : [],
          ),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(
      tracks[2].notes.filter((note) => note.slideFrom !== undefined).map(({ tick }) => tick),
    ).toEqual(expected);
  });

  it('survives an .aeon round trip and exports MIDI', () => {
    const project = make(303);
    const restored = parseProjectJson(serializeProject(project));
    expect(restored).toEqual(project);
    expect(exportMidi(restored)).toEqual(exportMidi(project));
  });
});
