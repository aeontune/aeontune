import { describe, expect, it } from 'vitest';
import { lyricLine, onsetLyrics, spreadLyrics, sungLyrics } from './lyrics.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { applyProjectEdit } from './project-edits.js';
import {
  compileProject,
  MAX_LYRIC_LENGTH,
  parseProjectJson,
  serializeProject,
  validateProject,
} from './project.js';

const note = (id: string, startTick: number, lyric?: string, locked = false) => ({
  id,
  startTick,
  locked,
  ...(lyric !== undefined && { lyric }),
});

describe('words on notes', () => {
  it('reads the pieces of the onsets in the order they start, one for a chord', () => {
    const notes = [note('c', 480, 'bots'), note('a', 0, 'ro-'), note('b', 0), note('d', 960)];
    expect(onsetLyrics(notes)).toEqual([
      { tick: 0, lyric: 'ro-' },
      { tick: 480, lyric: 'bots' },
      { tick: 960, lyric: '' },
    ]);
  });

  it('writes the notes as a line and puts the same line back on them', () => {
    const notes = [
      note('a', 0, 'we'),
      note('b', 100, 'are'),
      note('c', 200),
      note('d', 300, 'in the'),
      note('e', 400, 'ro-'),
      note('f', 500, 'bots'),
      note('g', 600),
    ];
    const line = lyricLine(notes);
    expect(line).toBe('we are _ in+the ro-bots');
    // The line is what the notes hold, so writing it back changes nothing.
    expect(spreadLyrics(notes, ['we', 'are', '_', 'in+the', 'ro-', 'bots'])).toEqual([]);
    expect(lyricLine([note('a', 0), note('b', 100)])).toBe('');
  });

  it('gives every onset a piece, a chord the same one and the last onset the rest', () => {
    const notes = [note('a', 0), note('b', 0), note('c', 480, 'old'), note('d', 960, 'gone')];
    expect(spreadLyrics(notes, ['hel-', 'lo', 'ma-', 'chine', 'world'])).toEqual([
      { type: 'update', noteId: 'a', fields: { lyric: 'hel-' } },
      { type: 'update', noteId: 'b', fields: { lyric: 'hel-' } },
      { type: 'update', noteId: 'c', fields: { lyric: 'lo' } },
      // A word that was split for notes that are not there is whole again.
      { type: 'update', noteId: 'd', fields: { lyric: 'machine world' } },
    ]);
    // Fewer pieces than onsets take the words of the rest away.
    expect(spreadLyrics(notes, ['oh'])).toEqual([
      { type: 'update', noteId: 'a', fields: { lyric: 'oh' } },
      { type: 'update', noteId: 'b', fields: { lyric: 'oh' } },
      { type: 'update', noteId: 'c', fields: { lyric: '' } },
      { type: 'update', noteId: 'd', fields: { lyric: '' } },
    ]);
  });

  it('leaves locked notes as they are and keeps the words of a note within the limit', () => {
    const notes = [note('a', 0, 'keep', true), note('b', 480)];
    const changes = spreadLyrics(notes, ['new', ...Array.from({ length: 80 }, () => 'word')]);
    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change.type === 'update' && change.noteId).toBe('b');
    expect(change.type === 'update' && change.fields.lyric?.length).toBeLessThanOrEqual(
      MAX_LYRIC_LENGTH,
    );
  });

  it('tells an instrument the whole word of every piece', () => {
    const notes = [
      { tick: 0, lyric: 'the' },
      { tick: 100, lyric: 'ma-' },
      { tick: 200 },
      { tick: 300, lyric: 'chine' },
      { tick: 300, lyric: 'ignored' },
      { tick: 400, lyric: 'in the night' },
      { tick: 500, lyric: 'ro-' },
    ];
    expect([...sungLyrics(notes)]).toEqual([
      [0, { word: 'the', part: 0 }],
      [100, { word: 'ma-chine', part: 0 }],
      // The onset between holds a vowel and does not end the word.
      [300, { word: 'ma-chine', part: 1 }],
      [400, { word: 'in the night', part: 0 }],
      [500, { word: 'ro', part: 0 }],
    ]);
  });
});

describe('words in the project', () => {
  const project = composeProject(DEFAULT_BRIEF, 'lyrics');
  const pattern = project.patterns.find(({ notes }) => notes.length > 1)!;
  const [first, second] = pattern.notes;
  const edit = (lyric: string, noteId = first.id, expectedRevision = project.revisionId) => ({
    type: 'edit-notes' as const,
    expectedRevision,
    patternId: pattern.id,
    source: 'user' as const,
    changes: [{ type: 'update' as const, noteId, fields: { lyric } }],
  });
  const lyricOf = (source: typeof project, id: string) =>
    source.patterns
      .find(({ id: patternId }) => patternId === pattern.id)!
      .notes.find((candidate) => candidate.id === id)?.lyric;

  it('keeps the words of a note through an edit, a save and the compiler', () => {
    const sung = applyProjectEdit(project, edit('hel-'));
    expect(lyricOf(sung, first.id)).toBe('hel-');
    expect(lyricOf(sung, second.id)).toBeUndefined();
    const opened = parseProjectJson(serializeProject(sung));
    expect(lyricOf(opened, first.id)).toBe('hel-');
    const compiled = compileProject(opened).tracks.flatMap(({ notes }) => notes);
    expect(compiled.some(({ lyric }) => lyric === 'hel-')).toBe(true);
    // A project without words compiles without the field, as before.
    expect(
      compileProject(project).tracks.every(({ notes }) => notes.every((n) => !('lyric' in n))),
    ).toBe(true);
    // Empty words take the words away again.
    const cleared = applyProjectEdit(sung, edit('', first.id, sung.revisionId));
    expect(lyricOf(cleared, first.id)).toBeUndefined();
    expect('lyric' in cleared.patterns.find(({ id }) => id === pattern.id)!.notes[0]).toBe(false);
  });

  it('refuses words that are too long, empty or not printable text', () => {
    const withLyric = (lyric: unknown) => ({
      ...project,
      patterns: project.patterns.map((item) =>
        item.id === pattern.id
          ? { ...item, notes: item.notes.map((n) => (n.id === first.id ? { ...n, lyric } : n)) }
          : item,
      ),
    });
    expect(lyricOf(validateProject(withLyric('yö-')), first.id)).toBe('yö-');
    for (const bad of ['x'.repeat(MAX_LYRIC_LENGTH + 1), '   ', 'two\nlines', 'bell\u0007', 7])
      expect(() => validateProject(withLyric(bad))).toThrow('Invalid project note lyric');
  });
});
