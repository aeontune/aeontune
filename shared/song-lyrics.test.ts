import { describe, expect, it } from 'vitest';
import { createEditRequest } from './ai-edit.js';
import { exportMidi } from './midi.js';
import { composeProject, DEFAULT_BRIEF, validateSongPlan } from './music.js';
import { compileProject, parseProjectJson, SECTION_ROLES, serializeProject } from './project.js';
import type { Project } from './project.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import type { ProjectChange } from './project-edits.js';
import { roleOfName, SECTION_ROLE_NAMES } from './section-roles.js';
import {
  cleanLine,
  lineIndexAt,
  MAX_LINE_LENGTH,
  MAX_LYRIC_LINES,
  movedLine,
  namedSections,
  newLinePlace,
  readRows,
  resizedLine,
  rowsProblem,
  splitPlace,
} from './song-lyrics.js';
import type { LyricLine, LyricsChange } from './song-lyrics.js';

const BAR = 1920;
const line = (id: string, startTick: number, durationTicks: number, text = `Words of ${id}`) => ({
  id,
  text,
  startTick,
  durationTicks,
});
const base = composeProject(DEFAULT_BRIEF, 'song');
const LINES: LyricLine[] = [
  line('one', BAR, BAR),
  line('two', 2 * BAR, BAR),
  line('three', 4 * BAR, BAR, 'Paper boats on a copper river'),
];
const song: Project = { ...base, lyrics: LINES };
const apply = (project: Project, change: ProjectChange) =>
  applyProjectEdit(project, { ...change, expectedRevision: project.revisionId });
const lyrics = (change: LyricsChange, project = song) =>
  apply(project, { type: 'edit-lyrics', change }).lyrics ?? [];
const places = (lines: readonly LyricLine[]) =>
  lines.map(({ id, startTick, durationTicks }) => [id, startTick, durationTicks]);

describe('lyrics of a project', () => {
  it('are optional, and a project without them is written as before', () => {
    expect(serializeProject(base)).not.toContain('lyrics');
    expect(serializeProject({ ...base, lyrics: [] })).toBe(serializeProject(base));
    expect(parseProjectJson(serializeProject(song)).lyrics).toEqual(LINES);
  });

  it('are read in the order they start, with their known fields only', () => {
    const mixed = [{ ...LINES[1], color: 3 }, LINES[2], LINES[0]];
    expect(parseProjectJson(JSON.stringify({ ...song, lyrics: mixed })).lyrics).toEqual(LINES);
  });

  it.each([
    ['no list', {}],
    ['a line that is no object', ['words']],
    ['too many lines', Array.from({ length: MAX_LYRIC_LINES + 1 }, (_, i) => line(`l${i}`, i, 1))],
    ['no words', [line('a', 0, 10, ' ')]],
    ['long words', [line('a', 0, 10, 'x'.repeat(MAX_LINE_LENGTH + 1))]],
    ['a line break', [line('a', 0, 10, 'one\ntwo')]],
    ['no length', [line('a', 0, 0)]],
    ['a part of a tick', [line('a', 0.5, 10)]],
    ['a start before the song', [line('a', -1, 10)]],
    ['an end after the project', [line('a', base.durationTicks - 5, 6)]],
    ['an ID that is taken', [line('song', 0, 10)]],
    ['lines that overlap', [line('a', 0, 11), line('b', 10, 5)]],
  ])('refuse %s', (_, value) => {
    expect(() => parseProjectJson(JSON.stringify({ ...base, lyrics: value }))).toThrow('Invalid');
  });

  it('change nothing that plays and nothing in the MIDI file', () => {
    expect(compileProject(song)).toEqual(compileProject(base));
    expect(exportMidi(song)).toEqual(exportMidi(base));
  });

  it('are not part of a request for an AI edit', () => {
    const request = createEditRequest(
      song,
      {
        startTick: 0,
        durationTicks: 8 * BAR,
        trackIds: song.tracks.map(({ id }) => id),
        chords: true,
      },
      'More movement',
    );
    const sent = JSON.stringify(request);
    expect(sent).not.toMatch(/copper|Words of|lyric/i);
  });
});

describe('edits of the lyrics', () => {
  it('add a line in its place and end the line before it there', () => {
    expect(places(lyrics({ type: 'add', line: line('new', 2.5 * BAR, 4 * BAR) }))).toEqual([
      ['one', BAR, BAR],
      ['two', 2 * BAR, BAR / 2],
      ['new', 2.5 * BAR, 1.5 * BAR],
      ['three', 4 * BAR, BAR],
    ]);
  });

  it('refuse two lines with one start and leave the project as it was', () => {
    expect(() => lyrics({ type: 'add', line: line('new', BAR, 10) })).toThrow('same place');
    expect(song.lyrics).toBe(LINES);
  });

  it('refuse an ID of anything else in the project', () => {
    const { id } = song.tracks[0];
    expect(() => lyrics({ type: 'add', line: line(id, 6 * BAR, 10) })).toThrow('duplicate ID');
  });

  it('move the start of a line into the one before it', () => {
    const fields = { startTick: 1.5 * BAR, durationTicks: 1.5 * BAR };
    expect(places(lyrics({ type: 'update', lineId: 'two', fields }))).toEqual([
      ['one', BAR, BAR / 2],
      ['two', 1.5 * BAR, 1.5 * BAR],
      ['three', 4 * BAR, BAR],
    ]);
  });

  it('move a line and all later ones, and refuse a move past the line before', () => {
    expect(places(lyrics({ type: 'shift', lineId: 'two', ticks: -100 }))).toEqual([
      ['one', BAR, BAR - 100],
      ['two', 2 * BAR - 100, BAR],
      ['three', 4 * BAR - 100, BAR],
    ]);
    expect(() => lyrics({ type: 'shift', lineId: 'two', ticks: -BAR })).toThrow('no room');
    expect(() => lyrics({ type: 'shift', lineId: 'one', ticks: -BAR - 1 })).toThrow('no room');
    expect(() => lyrics({ type: 'shift', lineId: 'one', ticks: base.durationTicks })).toThrow(
      'no room',
    );
    const end = base.durationTicks - 4 * BAR - 10;
    expect(lyrics({ type: 'shift', lineId: 'one', ticks: end }).at(-1)?.durationTicks).toBe(10);
  });

  it('split a line into two without a gap, and delete one', () => {
    const split = lyrics({ type: 'split', lineId: 'three', newId: 'new', at: 11, tick: 4.5 * BAR });
    expect(split.slice(2)).toEqual([
      line('three', 4 * BAR, BAR / 2, 'Paper boats'),
      line('new', 4.5 * BAR, BAR / 2, 'on a copper river'),
    ]);
    expect(() =>
      lyrics({ type: 'split', lineId: 'three', newId: 'new', at: 0, tick: 4.5 * BAR }),
    ).toThrow('both sides');
    expect(() =>
      lyrics({ type: 'split', lineId: 'three', newId: 'new', at: 11, tick: 4 * BAR }),
    ).toThrow('inside');
    expect(lyrics({ type: 'delete', lineId: 'two' }).map(({ id }) => id)).toEqual(['one', 'three']);
    expect(() => lyrics({ type: 'delete', lineId: 'none' })).toThrow('Unknown line');
  });

  it('replace all lines with the sections of the text as one step that undo takes back', () => {
    const existing = song.sections[1];
    const history = commitProjectEdit(createProjectHistory(song), {
      type: 'edit-lyrics',
      expectedRevision: song.revisionId,
      change: { type: 'replace', lines: [line('fresh', 0, BAR)] },
      sections: [
        { id: 'section-new', label: 'Verse 1', role: 'verse', startTick: 4 * BAR },
        { id: 'section-x', label: 'Chorus', role: 'chorus', startTick: existing.startTick },
      ],
    });
    const { sections, lyrics: next } = history.current;
    expect(next).toEqual([line('fresh', 0, BAR)]);
    expect(sections).toHaveLength(song.sections.length + 1);
    expect(sections.find(({ id }) => id === existing.id)).toMatchObject({
      label: 'Chorus',
      role: 'chorus',
      energy: existing.energy,
      startTick: existing.startTick,
    });
    expect(sections.find(({ id }) => id === 'section-new')).toMatchObject({
      role: 'verse',
      durationTicks: existing.startTick - 4 * BAR,
    });
    const undone = undoProjectEdit(history, history.current.revisionId).current;
    expect(undone).toEqual({ ...song, revisionId: undone.revisionId });
  });
});

describe('places of lines', () => {
  it('finds the line that is sung, and nothing between lines', () => {
    const at = (tick: number) => lineIndexAt(LINES, tick);
    expect([0, BAR, 2 * BAR - 1, 2 * BAR, 3 * BAR, 4 * BAR, 9 * BAR].map(at)).toEqual([
      -1, 0, 0, 1, -1, 2, -1,
    ]);
    expect(lineIndexAt([], 0)).toBe(-1);
  });

  it('gives a new line a bar, or the room before the next line and the end', () => {
    expect(newLinePlace(song, 0)).toEqual({ startTick: 0, durationTicks: BAR });
    expect(newLinePlace(song, 3.5 * BAR)).toEqual({ startTick: 3.5 * BAR, durationTicks: BAR / 2 });
    expect(newLinePlace(song, base.durationTicks + 5)).toEqual({
      startTick: base.durationTicks - 1,
      durationTicks: 1,
    });
  });

  it('keeps moved and resized lines inside the project', () => {
    expect(movedLine(1000, line('a', 100, 300), 900)).toEqual({
      startTick: 700,
      durationTicks: 300,
    });
    expect(movedLine(1000, line('a', 100, 300), -5)).toEqual({ startTick: 0, durationTicks: 300 });
    const resized = (edge: 'start' | 'end', tick: number) =>
      resizedLine(1000, line('a', 100, 300), edge, tick, 50);
    expect(resized('start', 390)).toEqual({ startTick: 350, durationTicks: 50 });
    expect(resized('start', 20)).toEqual({ startTick: 20, durationTicks: 380 });
    expect(resized('end', 5000)).toEqual({ startTick: 100, durationTicks: 900 });
    expect(resized('end', 0)).toEqual({ startTick: 100, durationTicks: 50 });
  });

  it('splits at the caret, at the marker or in the middle', () => {
    const words = line('a', 1000, 1000, 'one two six ten');
    expect(splitPlace(words, 1900)).toEqual({ at: 11, tick: 1900 });
    expect(splitPlace(words, 5000)).toEqual({ at: 7, tick: 1467 });
    expect(splitPlace(words, undefined, 3)).toEqual({ at: 3, tick: 1200 });
    expect(splitPlace(words, undefined, 0)).toBeUndefined();
    expect(splitPlace(line('a', 0, 100, 'word'))).toBeUndefined();
  });
});

describe('a text of lyrics', () => {
  it('reads one line from each row and the names of sections from square brackets', () => {
    expect(
      readRows('\uFEFF[Verse 1:]\r\n\r\n  Tin\tmoon  \n[ ]\nStay (stay) [now]\n[Chorus]'),
    ).toEqual([
      { text: 'Verse 1', heading: true },
      { text: 'Tin moon', heading: false },
      { text: 'Stay (stay) [now]', heading: false },
      { text: 'Chorus', heading: true },
    ]);
    expect(cleanLine('a\u200B b\u2028c\u0007')).toBe('a b c');
  });

  it('tells which line is too long', () => {
    expect(rowsProblem(readRows(`[A]\nfine\n${'x'.repeat(201)}`))).toContain('Line 2');
    expect(rowsProblem(readRows('a\n'.repeat(MAX_LYRIC_LINES + 1)))).toContain('1000');
    expect(rowsProblem(readRows('a\nb'))).toBeUndefined();
  });

  it('puts named sections on the nearest bar', () => {
    let count = 0;
    const names = [
      { label: 'Intro', tick: 100 },
      { label: 'Verse 1', tick: 0 },
      { label: 'Kertosäe', tick: 4 * BAR - 300 },
      { label: 'Solo', tick: 99 * BAR },
    ];
    expect(namedSections({ ppq: 480, durationTicks: 8 * BAR }, names, () => `s${count++}`)).toEqual(
      [
        { id: 's0', label: 'Verse 1', role: 'verse', startTick: 0 },
        { id: 's1', label: 'Kertosäe', role: 'chorus', startTick: 4 * BAR },
        { id: 's2', label: 'Solo', role: 'a', startTick: 7 * BAR },
      ],
    );
  });
});

describe('section roles', () => {
  it('have a name each, which tells the role', () => {
    for (const role of SECTION_ROLES) expect(roleOfName(SECTION_ROLE_NAMES[role])).toBe(role);
    expect(roleOfName('PreChorus 2')).toBe('pre-chorus');
    expect(roleOfName('Säkeistö 2')).toBe('verse');
    expect(roleOfName('Another part')).toBeUndefined();
  });

  it('can all be used in a section and in a song plan', () => {
    const { id, label, startTick: tick } = song.sections[0];
    for (const role of SECTION_ROLES)
      expect(
        apply(song, { type: 'set-section-marker', id, label, tick, role }).sections[0].role,
      ).toBe(role);
    const plan = validateSongPlan({
      ...DEFAULT_BRIEF,
      sections: SECTION_ROLES.map((role) => ({ role, bars: 4 })),
    });
    const made = composeProject(plan, 'planned');
    expect(made.sections.map(({ role }) => role)).toEqual(SECTION_ROLES);
    expect(made.sections.map(({ label }) => label)).toContain('Pre-chorus');
  });

  it('stay as they are when a section is edited without one', () => {
    const { id, role, startTick: tick } = song.sections[2];
    const next = apply(song, { type: 'set-section-marker', id, label: 'Other', tick });
    expect(next.sections.find((item) => item.id === id)?.role).toBe(role);
  });
});
