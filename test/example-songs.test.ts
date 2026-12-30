import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isKitId, trackKit, voices } from '../client/drum-kit.js';
import { engineValues } from '../client/engines/engine.js';
import { engineOf } from '../client/engines/registry.js';
import { playbackEvents } from '../client/preview.js';
import { readProjectFile } from '../client/project-library.js';
import { compileProject, PROJECT_SCHEMA_VERSION, serializeProject } from '../shared/project.js';
import type { Project } from '../shared/project.js';
import { EXAMPLE_SONGS } from '../tools/example-songs.js';

const saved = (file: string) =>
  readFileSync(new URL(`../examples/songs/${file}`, import.meta.url), 'utf8');
/** A file as the studio gets it from the file dialog of Import project */
const imported = (file: string) => readProjectFile(new File([saved(file)], file));
const BAR = 4 * 480;

/** The notes that sound, with the arpeggios and the one-voice programs played as in the studio */
function played(project: Project) {
  const song = compileProject(project);
  const channels = project.tracks.map((track) => {
    const engine = engineOf(track.presetId);
    return {
      ...track,
      preset: track.presetId,
      engine: engine && { engine, values: engineValues(engine, track.patch) },
    };
  });
  type Channels = Parameters<typeof playbackEvents>[2];
  const range = { start: 0, end: song.duration, loop: false };
  return playbackEvents(song, range, channels as unknown as Channels);
}

describe('example songs', () => {
  it.each(EXAMPLE_SONGS)('$file is the file that its source builds', ({ file, build }) => {
    // Run `npm run examples:songs` after a change of a song or of the project schema.
    expect(saved(file)).toBe(serializeProject(build()));
    // Nothing in a song is random, so it builds the same again.
    expect(serializeProject(build())).toBe(serializeProject(build()));
  });

  it.each(EXAMPLE_SONGS)('$file imports as a project of this schema', async ({ file }) => {
    const project = await imported(file);
    expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(project.projectId).toMatch(/^example-/);
    // The file is what Export writes for the project that it holds.
    expect(serializeProject(project)).toBe(saved(file));
    const bars = project.durationTicks / BAR;
    expect(bars).toBeGreaterThanOrEqual(24);
    expect(bars).toBeLessThanOrEqual(64);
    expect(project.tracks.length).toBeGreaterThanOrEqual(6);
    // An arrangement and not a loop: an intro, parts and an ending, and tracks that come and go.
    expect(project.sections.length).toBeGreaterThanOrEqual(5);
    expect(project.sections.at(0)?.role).toBe('intro');
    expect(project.sections.at(-1)?.role).toBe('outro');
    for (const track of project.tracks) {
      const bank = project.patterns.filter(({ trackId }) => trackId === track.id);
      expect(bank.length, track.id).toBeGreaterThanOrEqual(1);
      expect(
        project.clips.some(({ trackId }) => trackId === track.id),
        track.id,
      ).toBe(true);
    }
    expect(new Set(project.clips.map(({ patternId }) => patternId)).size).toBe(
      project.patterns.length,
    );
  });

  it.each(EXAMPLE_SONGS)('$file names sounds that the studio has', async ({ file }) => {
    const project = await imported(file);
    for (const track of project.tracks) {
      if (track.channel === 9) {
        expect(isKitId(track.presetId), track.id).toBe(true);
        // Every hit is a sound of the drum machine of its track.
        const kit = trackKit(track);
        const patterns = project.patterns.filter(({ trackId }) => trackId === track.id);
        for (const { pitch } of patterns.flatMap(({ notes }) => notes)) {
          const voice = voices.find(({ pitches }) => pitches.includes(pitch));
          expect(voice?.levels[kit], `${track.id} ${pitch}`).toBeDefined();
        }
      } else if (track.presetId === 'acid') {
        expect(track.tb303, track.id).toBeDefined();
        expect(track.editor).toBe('mono');
      } else {
        const engine = engineOf(track.presetId);
        expect(engine, track.id).toBeDefined();
        expect(
          engine!.programs.map(({ id }) => id),
          track.id,
        ).toContain(track.patch?.program);
      }
    }
  });

  it.each(EXAMPLE_SONGS)('$file compiles to notes inside the song', async ({ file }) => {
    const project = await imported(file);
    const song = compileProject(project);
    expect(song.duration).toBe(project.durationTicks);
    for (const track of song.tracks) {
      expect(track.notes.length, track.name).toBeGreaterThan(0);
      for (const note of track.notes) {
        expect(Number.isInteger(note.tick) && Number.isInteger(note.duration)).toBe(true);
        expect(note.tick).toBeGreaterThanOrEqual(0);
        expect(note.duration).toBeGreaterThan(0);
        expect(note.tick + note.duration).toBeLessThanOrEqual(song.duration);
      }
    }
    // The last bar has an ending.
    const last = song.duration - BAR;
    expect(song.tracks.some(({ notes }) => notes.some(({ tick }) => tick >= last))).toBe(true);
    const events = played(project);
    expect(events.length).toBeGreaterThan(2000);
    expect(events.every(({ tick }) => tick >= 0 && tick < song.duration)).toBe(true);
  });

  it('use the instruments of the studio between them', async () => {
    const projects = await Promise.all(EXAMPLE_SONGS.map(({ file }) => imported(file)));
    const tracks = projects.flatMap((project) => project.tracks);
    const programs = (engine: string) =>
      new Set(
        tracks.filter(({ presetId }) => presetId === engine).map(({ patch }) => patch?.program),
      );
    expect(programs('otava').size).toBeGreaterThanOrEqual(4);
    expect(programs('ukko').size).toBeGreaterThanOrEqual(4);
    expect(programs('kullervo').size).toBeGreaterThanOrEqual(8);
    // Strings, a sweep and arpeggios of Kullervo
    const kullervo = engineOf('kullervo')!;
    const categories = new Set(
      kullervo.programs.filter(({ id }) => programs('kullervo').has(id)).map((p) => p.category),
    );
    expect([...categories]).toEqual(expect.arrayContaining(['Strings', 'Sweep', 'Arp', 'Pad']));
    const kits = new Set(
      tracks.filter(({ channel }) => channel === 9).map((track) => track.presetId),
    );
    expect(kits.size).toBeGreaterThanOrEqual(4);
    // A TB-303 whose knobs are automated
    const acid = tracks.find(({ presetId }) => presetId === 'acid');
    expect(Object.keys(acid?.automation ?? {})).toEqual(
      expect.arrayContaining(['cutoff', 'resonance']),
    );
  });

  it('has one song that is heavy enough to test playback with', async () => {
    const project = await imported('warehouse-sunrise.aeon');
    expect(project.tracks.length).toBeGreaterThanOrEqual(12);
    const arpeggios = project.tracks.filter((track) => {
      const engine = engineOf(track.presetId);
      return engine?.arpeggio?.(engineValues(engine, track.patch));
    });
    expect(arpeggios.length).toBeGreaterThanOrEqual(2);
    expect(played(project).length).toBeGreaterThan(2500);
  });
});
