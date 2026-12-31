import type { NoteChange } from '../shared/project-edits.js';
import type { Pattern, ProjectNote } from '../shared/project.js';
import { editorId } from './editor-controls.js';
import { ACCENT_VELOCITY } from './preview.js';
import { PAGE_STEPS } from './step-grid.js';

/** Share of its last step that a note sounds, unless it slides into the next one */
export const GATE = 0.55;
const NORMAL_VELOCITY = 96;
/** How far a repeat may be from its share of the step, for steps that do not divide evenly */
const ROUNDING_TICKS = 1;
export const MAX_PITCH = 127;
/** The velocity of a ghost note, and the one from which a note is not a ghost any more */
export const GHOST_VELOCITY = 40;
export const GHOST_LIMIT = 58;
/** The most notes that repeat within a step */
export const MAX_REPEATS = 4;

/** What one step of a mono line plays. No note is a rest. */
export interface LineStep {
  /** The note that starts here, or the held note of a tie */
  readonly note?: ProjectNote;
  /** The note and its repeats, which divide the step evenly. One note when nothing repeats. */
  readonly hits: readonly ProjectNote[];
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
export const isGhost = (note: Pick<ProjectNote, 'accent' | 'velocity'>) =>
  !isAccented(note) && note.velocity < GHOST_LIMIT;

/** The highest note of each start in a step, if the starts divide the step evenly */
function repeats(notes: readonly ProjectNote[], from: number, stepTicks: number) {
  const hits = notes.filter(({ startTick }, index) => startTick !== notes[index - 1]?.startTick);
  const even = hits.every(
    ({ startTick }, index) =>
      Math.abs(startTick - from - (index * stepTicks) / hits.length) <= ROUNDING_TICKS,
  );
  return hits.length > 1 && hits.length <= MAX_REPEATS && even ? hits : notes.slice(0, 1);
}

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
    const all = starts.get(step) ?? [];
    const hits = repeats(all, step * stepTicks, stepTicks);
    const [note] = hits;
    if (!note) {
      line.push({ hits, tie: false, start: step, end: step, slide: false, others: [] });
      step++;
      continue;
    }
    const others = all.filter((other) => !hits.includes(other));
    const last = hits[hits.length - 1];
    const release = last.startTick + last.durationTicks;
    let end = step;
    while (end + 1 < count && !starts.has(end + 1) && release > (end + 1) * stepTicks) end++;
    const next = starts.get(end + 1)?.[0];
    const slide = !!last.slide || (!!next && release > next.startTick);
    for (let at = step; at <= end; at++)
      line.push({
        note,
        hits,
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

  /** End a note on a step, or at the next one when it slides. The last of its repeats is held. */
  private keep(hits: readonly ProjectNote[], end: number, slide: boolean): NoteChange {
    const { id, startTick } = hits[hits.length - 1];
    const held = end > Math.floor(startTick / this.stepTicks);
    // A repeat that is not held sounds for its share of the step.
    const gate = held ? GATE : (hits.length - 1 + GATE) / hits.length;
    const release = Math.round((end + (slide ? 1 : gate)) * this.stepTicks);
    const durationTicks = Math.max(1, Math.min(release, this.source.lengthTicks) - startTick);
    return { type: 'update', noteId: id, fields: { durationTicks, slide } };
  }

  private update(
    hits: readonly ProjectNote[],
    fields: Extract<NoteChange, { type: 'update' }>['fields'],
  ): NoteChange[] {
    return hits.map(({ id }) => ({ type: 'update', noteId: id, fields }));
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
    const { note, hits, tie, end, slide, others } = this.line[step];
    if (note && !tie) return [...this.update(hits, { pitch }), ...this.drop(others)];
    const added = this.add({
      step,
      length: end - step + (slide ? 1 : GATE),
      pitch,
      velocity: NORMAL_VELOCITY,
      slide,
    });
    return note ? [this.keep(hits, step - 1, false), ...added] : added;
  }

  /** Move the note of a step and its repeats, or nothing when one would leave the range. */
  move(step: number, semitones: number): NoteChange[] {
    return this.moved(this.line[step].hits, semitones);
  }

  private moved(notes: readonly ProjectNote[], semitones: number): NoteChange[] {
    const pitches = notes.map(({ pitch }) => pitch + semitones);
    if (pitches.some((pitch) => pitch < 0 || pitch > MAX_PITCH)) return [];
    return notes.flatMap((note, index) => this.update([note], { pitch: pitches[index] }));
  }

  canTie(step: number) {
    return step > 0 && !!this.line[step - 1].note && !this.line[step].tie;
  }

  /** Hold the note of the previous step over this one. */
  tie(step: number): NoteChange[] {
    const held = step > 0 ? this.line[step - 1].hits : [];
    const { note, hits, tie, end, slide, others } = this.line[step];
    if (!held.length || tie) return [];
    return [
      ...this.drop([...hits, ...others]),
      this.keep(held, end, note ? slide : !!held[held.length - 1].slide),
    ];
  }

  rest(step: number): NoteChange[] {
    const { note, hits, tie, others } = this.line[step];
    if (!note) return [];
    return tie ? [this.keep(hits, step - 1, false)] : this.drop([...hits, ...others]);
  }

  accent(step: number): NoteChange[] {
    const { note, hits } = this.line[step];
    if (!note) return [];
    const accent = !isAccented(note);
    return hits.flatMap((hit) =>
      this.update([hit], {
        accent,
        ...(!accent && { velocity: Math.min(hit.velocity, NORMAL_VELOCITY) }),
      }),
    );
  }

  /** A ghost note is so soft that it is felt more than heard. */
  ghost(step: number): NoteChange[] {
    const { note, hits } = this.line[step];
    if (!note) return [];
    const velocity = isGhost(note) ? NORMAL_VELOCITY : GHOST_VELOCITY;
    return this.update(hits, { velocity, accent: false });
  }

  /** Play the note of a step so many times, evenly within the step. */
  repeat(step: number, count: number): NoteChange[] {
    const { note, hits, tie, end, slide } = this.line[step];
    if (!note || tie || count === hits.length || count < 1 || count > MAX_REPEATS) return [];
    const { pitch, velocity, accent } = note;
    const startOf = (index: number) => Math.round((step + index / count) * this.stepTicks);
    // The last one takes over what the note did at its end: a tie or a slide.
    const played = Array.from({ length: count }, (_, index) => ({
      ...note,
      id: index ? editorId('note') : note.id,
      startTick: startOf(index),
      durationTicks: Math.max(1, Math.round((GATE * this.stepTicks) / count)),
      slide: false,
    })).filter(({ startTick }) => startTick < this.source.lengthTicks);
    const [first, ...more] = played;
    return [
      ...this.drop(hits.slice(1)),
      ...this.update([first], {
        startTick: first.startTick,
        durationTicks: first.durationTicks,
        slide: false,
      }),
      ...more.map(({ id, startTick, durationTicks }): NoteChange => ({
        type: 'add',
        id,
        fields: { pitch, startTick, durationTicks, velocity, ...(accent && { accent }) },
      })),
      this.keep(played, end, slide),
    ];
  }

  slide(step: number): NoteChange[] {
    const { hits, end, slide } = this.line[step];
    return hits.length ? [this.keep(hits, end, !slide)] : [];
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
    return this.moved(this.page(first), semitones);
  }

  isLocked(first: number) {
    return this.page(first).some(({ locked }) => locked);
  }
}
