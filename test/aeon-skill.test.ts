import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KITS, kitId, voices } from '../client/drum-kit.js';
import { engines } from '../client/engines/registry.js';
import { MIDI_INSTRUMENT_ID } from '../shared/midi-instrument.js';
import { compileProject, parseProjectJson } from '../shared/project.js';
import type { Project, ProjectTrack } from '../shared/project.js';
import { checkSounds, describeProject, instrumentCatalogue } from '../tools/aeon-file.js';
import { hits, line, Song, words } from '../tools/example-song-kit.js';
import { EXAMPLE_SONGS } from '../tools/example-songs.js';

const skill = (file: string) =>
  readFileSync(new URL(`../.agents/skills/${file}`, import.meta.url), 'utf8');
const sounds = { engines, kits: KITS, voices };

describe('skill for .aeon files', () => {
  it('lists the sounds that the studio has', () => {
    // Run `npm run aeon -- --instruments` after a change of an instrument.
    expect(skill('aeontune-aeon-files/references/instruments.md')).toBe(
      instrumentCatalogue(sounds),
    );
  });

  it('says how to use every instrument, and so does the song conversion skill', () => {
    const ids = [...KITS.map(kitId), ...engines.map(({ id }) => id)];
    const writing = skill('aeontune-aeon-files/SKILL.md');
    const conversion = skill('aeontune-song-conversion/SKILL.md');
    for (const id of ids) {
      expect(writing, id).toContain(`\`${id}\``);
      // External gear is no sound to convert a song to.
      if (id !== MIDI_INSTRUMENT_ID) expect(conversion, id).toContain(`\`${id}\``);
    }
  });

  it('has an example of the format that opens and plays', () => {
    const [, json] = /```json\n(\{\n {2}"schemaVersion"[^]*?)```/.exec(
      skill('aeontune-aeon-files/references/format.md'),
    )!;
    const project = parseProjectJson(json);
    expect(checkSounds(project, sounds)).toEqual({ problems: [], warnings: [] });
    expect(compileProject(project).tracks.map(({ notes }) => notes.length)).toEqual([8, 2]);
  });
});

/** A song of one bar with a guitar, a voice and drums */
function song() {
  const song = new Song({ id: 'test', title: 'Test', bpm: 120, key: 'Em', bars: 1 });
  song.track('drums', 'Drums', { kit: 'gm' }, { gain: 0.8 });
  song.track(
    'guitar',
    'Guitar',
    { engine: 'ilmarinen', program: 'tight-riff', values: { drive: 0.7 } },
    {
      gain: 0.7,
      effects: [{ type: 'reverb', mix: 12, decayMs: 1200, damping: 50, preDelayMs: 10 }],
    },
  );
  song.track('voice', 'Voice', { engine: 'vipunen', program: 'speaking-machine' }, { gain: 0.8 });
  song.place(song.pattern('drums', 'a', 1, hits(1, { 67: 'x...x...x...x...' })), 1, 1);
  song.place(song.pattern('guitar', 'a', 1, line(1, 'E2:8 G2:8')), 1, 1);
  song.place(
    song.pattern('voice', 'a', 1, words(line(1, 'E3+B3:4 G3:4 A3:4 B3:4'), 'Ma- chine _ I+am')),
    1,
    1,
  );
  song.lyric('Machine, I am', 1, 0.5);
  return song.project();
}

const changed = (id: string, fields: Partial<ProjectTrack>): Project => {
  const project = song();
  return {
    ...project,
    tracks: project.tracks.map((track) => (track.id === id ? { ...track, ...fields } : track)),
  };
};
const problems = (project: Project) => checkSounds(project, sounds).problems;
const warnings = (project: Project) => checkSounds(project, sounds).warnings;

describe('song kit', () => {
  it('writes for every engine, with words, controls and effects', () => {
    const project = song();
    expect(checkSounds(project, sounds)).toEqual({ problems: [], warnings: [] });
    expect(project.tracks[1].patch).toEqual({ program: 'tight-riff', values: { drive: 0.7 } });
    expect(project.tracks[1].effects).toMatchObject([{ id: 'guitar-fx-1', type: 'reverb' }]);
    const voice = compileProject(project).tracks[2];
    expect(voice.notes.map(({ lyric }) => lyric)).toEqual([
      'Ma-',
      'Ma-',
      'chine',
      undefined,
      'I am',
    ]);
    expect(project.lyrics).toMatchObject([{ startTick: 0, durationTicks: 960 }]);
  });

  it('sends tracks through a group, which stand next to each other then', () => {
    const build = () => {
      const song = new Song({ id: 'bus', title: 'Bus', bpm: 120, key: 'C', bars: 1 });
      for (const id of ['kick', 'bass', 'hats'])
        song.track(id, id, { kit: 'tr-909' }, { gain: 0.8 });
      return song;
    };
    const made = build();
    made.group('drums', 'Drums', ['kick', 'hats'], { effects: [{ type: 'compressor', ratio: 2 }] });
    made.automate('drums', 'cutoff', [1, 0.2], [1.5, 1]);
    const project = made.project();
    expect(project.tracks.map(({ id, groupId }) => [id, groupId])).toEqual([
      ['kick', 'drums'],
      ['hats', 'drums'],
      ['bass', undefined],
    ]);
    expect(project.groups).toMatchObject([
      {
        id: 'drums',
        gain: 1,
        effects: [{ id: 'drums-fx-1', type: 'compressor', ratio: 2 }],
        automation: { cutoff: [{ tick: 0, value: 0.2 }, { tick: 960 }] },
      },
    ]);
    expect(describeProject(project)[0]).toContain('3 tracks, 1 group');
    expect(describeProject(project).at(-1)).toBe('  Group Drums: kick, hats');
    expect(() => made.group('more', 'More', ['kick'])).toThrow('in a group already');
    expect(() => made.automate('drums', 'velocity', [1, 0])).toThrow('no lane velocity');

    const loud = build();
    loud.track('quiet', 'Quiet', { kit: 'cr-78' }, { gain: 1, trimDb: 14.5 });
    loud.group('drums', 'Drums', ['kick', 'hats'], { trimDb: -3 });
    const trimmed = loud.project();
    expect(trimmed.tracks.at(-1)).toMatchObject({ gain: 1, trimDb: 14.5 });
    expect(describeProject(trimmed).at(-2)).toMatch(/Quiet .*, trim \+14\.5 dB$/);
    expect(describeProject(trimmed).at(-1)).toBe('  Group Drums: kick, hats, trim -3 dB');

    const empty = build();
    empty.group('nobody', 'Nobody', []);
    expect(warnings(empty.project())).toContain('nobody: the group has no tracks');
  });

  it('writes points that hold', () => {
    const song = new Song({ id: 'steps', title: 'Steps', bpm: 120, key: 'Am', bars: 2 });
    song.track('bass', 'Bass', { engine: 'turso', program: 'growler' }, { gain: 0.5 });
    song.automate('bass', 'cutoff', [1, 0.2, 'hold'], [1.0625, 0.6, 'hold'], [2, 0.4]);
    expect(song.project().tracks[0].automation?.cutoff).toEqual([
      { tick: 0, value: 0.2, hold: true },
      { tick: 120, value: 0.6, hold: true },
      { tick: 1920, value: 0.4 },
    ]);
  });

  it('refuses words that do not fit the notes', () => {
    expect(() => words(line(1, 'E3:8 G3:8'), 'one')).toThrow('1 pieces of words for 2 onsets');
  });
});

describe('check of an .aeon file', () => {
  it('finds nothing wrong with the example songs', () => {
    for (const { build } of EXAMPLE_SONGS) expect(problems(build())).toEqual([]);
  });

  it('names sounds and controls that the studio does not have', () => {
    const patch = (program: string, values = {}) =>
      problems(changed('guitar', { patch: { program, values } }));
    expect(patch('loud')).toEqual(['guitar: ilmarinen has no program loud']);
    expect(patch('tight-riff', { fuzz: 1 })).toEqual(['guitar: ilmarinen has no control fuzz']);
    expect(patch('tight-riff', { drive: 2 })).toEqual(['guitar: drive is 2, outside 0 to 1']);
    expect(patch('tight-riff', { chord: 0.5 })).toEqual([
      'guitar: chord is a switch and needs a whole number',
    ]);
    expect(problems(changed('guitar', { presetId: 'lute' }))).toEqual([
      'guitar: no instrument lute',
    ]);
    expect(problems(changed('drums', { presetId: 'tr-707' }))).toEqual([
      'drums: no drum machine tr-707',
    ]);
  });

  it('warns of what is valid and most often a mistake', () => {
    expect(warnings(changed('drums', { presetId: 'tr-606' }))).toEqual([
      'drums: TR-606 has no sound for 67',
    ]);
    expect(warnings(changed('voice', { presetId: 'pluck', patch: undefined }))).toEqual([
      'voice: its instrument does not say the words',
    ]);
    // Vipunen has to have words, and Ilmatar can hum without them.
    const wordless = (presetId: string) => {
      const project = changed('voice', { presetId, patch: undefined });
      const patterns = project.patterns.map((pattern) => ({
        ...pattern,
        notes: pattern.notes.map((note) => ({ ...note, lyric: undefined })),
      }));
      return warnings({ ...project, patterns });
    };
    expect(wordless('vipunen')).toEqual(['voice: no words, so it sings "ah"']);
    expect(wordless('ilmatar')).toEqual([]);
    expect(warnings({ ...song(), clips: [] })).toContain('guitar: plays nothing');
    expect(warnings(changed('guitar', { automation: { decay: [{ tick: 0, value: 0 }] } }))).toEqual(
      ['guitar: its sound does not play the lane decay'],
    );
  });

  it('checks the lanes that turn controls of an instrument', () => {
    const lane = (name: string, value: number) =>
      changed('guitar', { automation: { [name]: [{ tick: 0, value }] } });
    expect(problems(lane('ilmarinen.tone', 0.8))).toEqual([]);
    expect(warnings(lane('ilmarinen.tone', 0.8))).toEqual([]);
    expect(problems(lane('ilmarinen.tone', 3))).toEqual([
      'guitar: ilmarinen.tone at tick 0: tone is 3, outside 0 to 1',
    ]);
    const bass = (value: number) => ({
      ...changed('guitar', {
        presetId: 'turso',
        patch: undefined,
        automation: { 'turso.wobbleRate': [{ tick: 0, value }] },
      }),
    });
    expect(problems(bass(2))).toEqual([]);
    expect(problems(bass(2.5))).toEqual([
      'guitar: turso.wobbleRate at tick 0: wobbleRate is a switch and needs a whole number',
    ]);
    // The channel filter has names of its own only beside a filter of the sound.
    const channel = { automation: { 'channel.cutoff': [{ tick: 0, value: 0.5 }] } };
    expect(warnings(changed('guitar', channel))).toEqual([
      'guitar: its sound does not play the lane channel.cutoff. Its channel filter has the lane cutoff',
    ]);
    expect(
      warnings(changed('guitar', { ...channel, presetId: 'turso', patch: undefined })),
    ).toEqual([]);
    // A control without a lane, and a lane of another instrument
    for (const name of ['ilmarinen.drive', 'turso.wobble'])
      expect(warnings(lane(name, 1))).toEqual([`guitar: its sound does not play the lane ${name}`]);
  });

  it('describes a song by its tracks', () => {
    const rows = describeProject(song());
    expect(rows[0]).toBe('Test: 1 bars at 120 BPM, 2 s, 3 tracks');
    expect(rows[2]).toMatch(/Guitar +ilmarinen tight-riff +2 notes +E2 to G2 +bars 1$/);
  });
});
