import { describe, expect, it } from 'vitest';
import type { NoteChange } from '../shared/project-edits.js';
import type { ProjectNote } from '../shared/project.js';
import { isGhost, LineEditor } from './acid-steps.js';
import type { LineNote } from './acid-steps.js';

const STEP = 100;
const LENGTH = 16 * STEP;

type Notes = readonly ProjectNote[];
/** Apply changes in the way of an `edit-notes` edit. */
function applied(notes: Notes, changes: readonly NoteChange[]): Notes {
  const next = new Map(notes.map((note) => [note.id, note]));
  for (const change of changes) {
    if (change.type === 'add')
      next.set(change.id, { ...change.fields, id: change.id, origin: 'user', locked: false });
    else if (change.type === 'delete') next.delete(change.noteId);
    else if (change.type === 'update')
      next.set(change.noteId, { ...next.get(change.noteId)!, ...change.fields });
  }
  return [...next.values()];
}

const editor = (notes: Notes) => new LineEditor({ notes, lengthTicks: LENGTH }, STEP);
const change = (notes: Notes, edit: (line: LineEditor) => NoteChange[]) =>
  applied(notes, edit(editor(notes)));
/** For example `36> - . 38!`: a note that slides, a tie, a rest and an accented note */
const text = (notes: Notes) =>
  editor(notes)
    .line.map(({ note, tie, slide }) => {
      if (!note) return '.';
      return tie ? '-' : `${note.pitch}${note.accent ? '!' : ''}${slide ? '>' : ''}`;
    })
    .join(' ')
    .replace(/( \.)+$/, '');
const item = (step: number, pitch: number, more: Partial<LineNote> = {}): LineNote => ({
  step,
  length: 0.55,
  pitch,
  velocity: 96,
  ...more,
});
const write = (...items: LineNote[]) => change([], (line) => line.paste(0, items));

describe('TB-303 steps', () => {
  it('reads notes, ties, slides and rests', () => {
    const notes = write(
      item(0, 36, { length: 1, slide: true }),
      item(1, 38, { length: 2.55, accent: true }),
      item(5, 40),
    );
    expect(text(notes)).toBe('36> 38! - - . 40');
  });

  it('reads overlapping notes as a slide and shows the highest note of a step', () => {
    expect(text(write(item(0, 36, { length: 1.5 }), item(1, 38), item(1, 43)))).toBe('36> 43');
  });

  it('turns a rest or a tie into a note', () => {
    const held = write(item(0, 36, { length: 3.55 }));
    expect(text(held)).toBe('36 - - -');
    expect(text(change(held, (line) => line.play(2, 41)))).toBe('36 - 41 -');
    expect(text(change(held, (line) => line.play(6, 41)))).toBe('36 - - - . . 41');
    expect(text(change(held, (line) => line.play(0, 48)))).toBe('48 - - -');
  });

  it('ties a step to the note before it', () => {
    const notes = write(item(0, 36), item(1, 38, { length: 1.55 }), item(4, 40));
    expect(text(change(notes, (line) => line.tie(1)))).toBe('36 - - . 40');
    expect(text(change(notes, (line) => line.tie(3)))).toBe('36 38 - - 40');
    const { line } = editor(notes);
    expect(line.map((_, step) => editor(notes).canTie(step)).slice(0, 6)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it('rests a note with its ties, or ends a note before a tie', () => {
    const notes = write(item(0, 36, { length: 3.55 }), item(4, 40));
    expect(text(change(notes, (line) => line.rest(0)))).toBe('. . . . 40');
    expect(text(change(notes, (line) => line.rest(2)))).toBe('36 - . . 40');
  });

  it('holds a sliding note up to the next one', () => {
    const slid = change(write(item(0, 36), item(1, 38)), (line) => line.slide(0));
    expect(slid[0]).toMatchObject({ durationTicks: STEP, slide: true });
    expect(change(slid, (line) => line.slide(0))[0]).toMatchObject({
      durationTicks: 55,
      slide: false,
    });
  });

  it('switches accents, also of loud notes', () => {
    const loud = write(item(0, 36, { velocity: 120 }));
    expect(change(loud, (line) => line.accent(0))[0]).toMatchObject({
      accent: false,
      velocity: 96,
    });
    expect(text(change(write(item(0, 36)), (line) => line.accent(0)))).toBe('36!');
  });

  it('shifts a line around the bar and transposes it as a whole', () => {
    const notes = write(item(0, 36), item(15, 40, { accent: true }));
    expect(text(change(notes, (line) => line.shift(0, 1)))).toBe('40! 36');
    expect(
      text(
        change(
          change(notes, (line) => line.shift(0, 1)),
          (line) => line.shift(0, -1),
        ),
      ),
    ).toBe(text(notes));
    expect(text(change(notes, (line) => line.transpose(0, 2))).startsWith('38')).toBe(true);
    expect(editor(write(item(0, 127), item(1, 60))).transpose(0, 1)).toEqual([]);
  });

  it('switches ghost notes, which are no accents', () => {
    const ghost = change(write(item(0, 36, { accent: true })), (line) => line.ghost(0));
    expect(ghost[0]).toMatchObject({ velocity: 40, accent: false });
    expect(isGhost(ghost[0])).toBe(true);
    expect(change(ghost, (line) => line.ghost(0))[0]).toMatchObject({ velocity: 96 });
    // An accent takes the place of the ghost.
    expect(isGhost(change(ghost, (line) => line.accent(0))[0])).toBe(false);
    expect(editor(ghost).ghost(1)).toEqual([]);
  });

  it('repeats a note within its step and joins the repeats again', () => {
    const single = write(item(2, 36, { accent: true }), item(3, 40));
    for (const count of [2, 3, 4]) {
      const repeated = change(single, (line) => line.repeat(2, count));
      const { line } = editor(repeated);
      expect(line[2].hits.map(({ startTick }) => startTick)).toEqual(
        Array.from({ length: count }, (_, index) => Math.round(200 + (index * 100) / count)),
      );
      expect(line[2]).toMatchObject({ others: [], tie: false, slide: false, end: 2 });
      for (const hit of line[2].hits) {
        expect(hit).toMatchObject({ pitch: 36, accent: true });
        expect(Math.abs(hit.durationTicks - 55 / count)).toBeLessThanOrEqual(1);
      }
      expect(line[3].note).toMatchObject({ pitch: 40 });
      expect(change(repeated, (line) => line.repeat(2, 1))).toEqual(
        single.map((note) => ({
          ...note,
          slide: false,
          ...(note.pitch === 40 && { slide: undefined }),
        })),
      );
    }
    expect(editor(single).repeat(2, 5)).toEqual([]);
    expect(editor(single).repeat(5, 2)).toEqual([]);
  });

  it('changes the repeats of a step together', () => {
    const three = change(write(item(1, 36)), (line) => line.repeat(1, 3));
    const pitches = (notes: Notes) => notes.map(({ pitch }) => pitch);
    expect(pitches(change(three, (line) => line.play(1, 41)))).toEqual([41, 41, 41]);
    expect(pitches(change(three, (line) => line.move(1, 12)))).toEqual([48, 48, 48]);
    expect(editor(three).move(1, 100)).toEqual([]);
    expect(change(three, (line) => line.accent(1)).every(({ accent }) => accent)).toBe(true);
    expect(change(three, (line) => line.ghost(1)).every(isGhost)).toBe(true);
    expect(change(three, (line) => line.rest(1))).toEqual([]);
    expect(change(three, (line) => line.repeat(1, 2))).toHaveLength(2);
  });

  it('holds and slides the last of the repeats', () => {
    const two = change(write(item(0, 36), item(2, 40)), (line) => line.repeat(0, 2));
    const held = change(two, (line) => line.tie(1));
    expect(text(held)).toBe('36 - 40');
    expect(editor(held).line[0].hits).toHaveLength(2);
    const slid = change(held, (line) => line.slide(0));
    expect(text(slid)).toBe('36> - 40');
    expect(
      slid
        .map(({ slide, startTick, durationTicks }) => [slide, startTick, durationTicks])
        .sort((a, b) => Number(a[1]) - Number(b[1]))[1],
    ).toEqual([true, 50, 150]);
    // More repeats keep the tie and the slide.
    const three = change(slid, (line) => line.repeat(0, 3));
    expect(text(three)).toBe('36> - 40');
    expect(editor(three).line[0].hits).toHaveLength(3);
    expect(text(change(three, (line) => line.rest(1)))).toBe('36 . 40');
    expect(
      change(held, (line) => line.shift(0, 1))
        .map(({ startTick }) => startTick)
        .sort((a, b) => a - b),
    ).toEqual([100, 150, 300]);
  });

  it('takes only starts that divide the step evenly as repeats', () => {
    const { line } = editor(
      write(item(0, 36), item(0.3, 38), item(1, 36), item(1.5, 38), item(1.5, 45)),
    );
    expect(line[0].hits).toHaveLength(1);
    expect(line[0].others).toHaveLength(1);
    // Repeats may differ in pitch, and the highest note of each start counts.
    expect(line[1].hits.map(({ pitch }) => pitch)).toEqual([36, 45]);
    expect(line[1].others.map(({ pitch }) => pitch)).toEqual([38]);
  });
});
