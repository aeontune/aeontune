import type { NoteChange } from '../shared/project-edits.js';
import type { Pattern, ProjectNote } from '../shared/project.js';
import { editorId } from './editor-controls.js';
import { ACCENT_VELOCITY } from './preview.js';
import { PAGE_STEPS } from './step-grid.js';

/** Share of its last step that a note sounds, unless it slides into the next one */
export const GATE = 0.55;
const NORMAL_VELOCITY = 96;
export const MAX_PITCH = 127;

/** What one step of a mono line plays. No note is a rest. */
export interface LineStep {
  /** The note that starts here, or the held note of a tie */
  readonly note?: ProjectNote;
  readonly tie: boolean;
  /** First and last step of the note */
  readonly start: number;
  readonly end: number;
  /** The note glides into the one that follows it */
  readonly slide: boolean;
  /** Lower or later notes on the same step, which a mono sound mostly leaves out */
  readonly others: readonly ProjectNote[];
}

export type Line = readonly LineStep[];
type Source = Pick<Pattern, 'notes' | 'lengthTicks'>;

/** A note relative to a page, in steps */
export interface LineNote {
  readonly step: number;
  readonly length: number;
  readonly pitch: number;
  readonly velocity: number;
  readonly accent?: boolean;
  readonly slide?: boolean;
}

export const isAccented = (note: Pick<ProjectNote, 'accent' | 'velocity'>) =>
  !!note.accent || note.velocity >= ACCENT_VELOCITY;

/** The notes as steps. A note between two steps belongs to the earlier one. */
export function readLine({ notes, lengthTicks }: Source, stepTicks: number): Line {
  const count = Math.ceil(lengthTicks / stepTicks);
  const starts = new Map<number, ProjectNote[]>();
  for (const note of [...notes].sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch)) {
    const step = Math.floor(note.startTick / stepTicks);
    starts.set(step, [...(starts.get(step) ?? []), note]);
  }
  const line: LineStep[] = [];
  let step = 0;
  while (step < count) {
    const [note, ...others] = starts.get(step) ?? [];
    if (!note) {
      line.push({ tie: false, start: step, end: step, slide: false, others: [] });
      step++;
      continue;
    }
    const release = note.startTick + note.durationTicks;
    let end = step;
    while (end + 1 < count && !starts.has(end + 1) && release > (end + 1) * stepTicks) end++;
    const next = starts.get(end + 1)?.[0];
    const slide = !!note.slide || (!!next && release > next.startTick);
    for (let at = step; at <= end; at++)
      line.push({
        note,
        tie: at > step,
        start: step,
        end,
        slide,
        others: at === step ? others : [],
      });
    step = end + 1;
  }
  return line;
}

export class LineEditor {
  readonly line: Line;
  private readonly source: Source;
  private readonly stepTicks: number;

  constructor(source: Source, stepTicks: number) {
    this.source = source;
    this.stepTicks = stepTicks;
    this.line = readLine(source, stepTicks);
  }

  /** The length that ends a note on a step, up to the next one when it slides */
  private hold(startTick: number, end: number, slide: boolean) {
    const release = Math.round((end + (slide ? 1 : GATE)) * this.stepTicks);
    return Math.max(1, Math.min(release, this.source.lengthTicks) - startTick);
  }

  private keep(note: ProjectNote, end: number, slide: boolean): NoteChange {
    return {
      type: 'update',
      noteId: note.id,
      fields: { durationTicks: this.hold(note.startTick, end, slide), slide },
    };
  }

  private add({ step, length, pitch, velocity, accent, slide }: LineNote): NoteChange[] {
    const startTick = Math.round(step * this.stepTicks);
    if (startTick >= this.source.lengthTicks) return [];
    const durationTicks = Math.max(1, Math.round(length * this.stepTicks));
    return [
      {
        type: 'add',
        id: editorId('note'),
        fields: {
          pitch,
          startTick,
          durationTicks: Math.min(durationTicks, this.source.lengthTicks - startTick),
          velocity,
          ...(accent && { accent }),
          ...(slide && { slide }),
        },
      },
    ];
  }

  private drop(notes: readonly ProjectNote[]): NoteChange[] {
    return notes.map(({ id }) => ({ type: 'delete', noteId: id }));
  }

  /** Set the pitch of a step. A rest or a tie becomes a note. */
  play(step: number, pitch: number): NoteChange[] {
    const { note, tie, end, slide, others } = this.line[step];
    if (note && !tie)
      return [{ type: 'update', noteId: note.id, fields: { pitch } }, ...this.drop(others)];
    const added = this.add({
      step,
      length: end - step + (slide ? 1 : GATE),
      pitch,
      velocity: NORMAL_VELOCITY,
      slide,
    });
    return note ? [this.keep(note, step - 1, false), ...added] : added;
  }

  canTie(step: number) {
    return step > 0 && !!this.line[step - 1].note && !this.line[step].tie;
  }

  /** Hold the note of the previous step over this one. */
  tie(step: number): NoteChange[] {
    const held = step > 0 ? this.line[step - 1].note : undefined;
    const { note, tie, end, slide, others } = this.line[step];
    if (!held || tie) return [];
    return [
      ...(note ? this.drop([note, ...others]) : []),
      this.keep(held, end, note ? slide : !!held.slide),
    ];
  }

  rest(step: number): NoteChange[] {
    const { note, tie, others } = this.line[step];
    if (!note) return [];
    return tie ? [this.keep(note, step - 1, false)] : this.drop([note, ...others]);
  }

  accent(step: number): NoteChange[] {
    const { note } = this.line[step];
    if (!note) return [];
    const accent = !isAccented(note);
    return [
      {
        type: 'update',
        noteId: note.id,
        fields: { accent, ...(!accent && { velocity: Math.min(note.velocity, NORMAL_VELOCITY) }) },
      },
    ];
  }

  slide(step: number): NoteChange[] {
    const { note, end, slide } = this.line[step];
    return note ? [this.keep(note, end, !slide)] : [];
  }

  private page(first: number) {
    return this.source.notes.filter(({ startTick }) => {
      const step = Math.floor(startTick / this.stepTicks) - first;
      return step >= 0 && step < PAGE_STEPS;
    });
  }

  copy(first: number): LineNote[] {
    return this.page(first).map((note) => ({
      step: note.startTick / this.stepTicks - first,
      length: note.durationTicks / this.stepTicks,
      pitch: note.pitch,
      velocity: note.velocity,
      ...(note.accent && { accent: true }),
      ...(note.slide && { slide: true }),
    }));
  }

  /** Replace the notes of a page. No notes clear it. */
  paste(first: number, notes: readonly LineNote[]): NoteChange[] {
    return [
      ...this.drop(this.page(first)),
      ...notes.flatMap((note) => this.add({ ...note, step: note.step + first })),
    ];
  }

  /** Move the page earlier or later. What leaves at one end comes back at the other. */
  shift(first: number, steps: number): NoteChange[] {
    const size = Math.min(PAGE_STEPS, this.line.length - first);
    const moved = this.copy(first).map((note) => {
      const step = (note.step + steps + size) % size;
      return { ...note, step, length: Math.min(note.length, size - step) };
    });
    return moved.length ? this.paste(first, moved) : [];
  }

  /** Move every note of the page, or none when one would leave the range. */
  transpose(first: number, semitones: number): NoteChange[] {
    const notes = this.page(first);
    const pitches = notes.map(({ pitch }) => pitch + semitones);
    if (pitches.some((pitch) => pitch < 0 || pitch > MAX_PITCH)) return [];
    return notes.map(({ id }, index) => ({
      type: 'update',
      noteId: id,
      fields: { pitch: pitches[index] },
    }));
  }

  isLocked(first: number) {
    return this.page(first).some(({ locked }) => locked);
  }
}
