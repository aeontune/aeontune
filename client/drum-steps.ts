import type { NoteChange } from '../shared/project-edits.js';
import type { Pattern, ProjectNote } from '../shared/project.js';
import { editorId } from './editor-controls.js';
import { PAGE_STEPS } from './step-grid.js';

const NORMAL_VELOCITY = 96;

/** What a swipe over the steps does. The step where it starts decides. */
export type StepPaint = 'on' | 'off' | 'accent' | 'plain';

/** A note relative to a page, in steps */
export interface CopiedStep {
  readonly step: number;
  readonly length: number;
  readonly velocity: number;
  readonly accent?: boolean;
}

/** The notes of one sound by step. A note between two steps belongs to the earlier one. */
export function stepNotes(notes: readonly ProjectNote[], pitch: number, stepTicks: number) {
  const steps = new Map<number, ProjectNote[]>();
  for (const note of notes) {
    if (note.pitch !== pitch) continue;
    const step = Math.floor(note.startTick / stepTicks);
    steps.set(step, [...(steps.get(step) ?? []), note]);
  }
  return steps;
}

export function paintFor(notes: readonly ProjectNote[] | undefined, accents: boolean): StepPaint {
  if (accents) return notes?.some(({ accent }) => accent) ? 'plain' : 'accent';
  return notes?.length ? 'off' : 'on';
}

type Source = Pick<Pattern, 'notes' | 'lengthTicks'>;

function added(
  { lengthTicks }: Source,
  pitch: number,
  stepTicks: number,
  { step, length, velocity, accent }: CopiedStep,
): NoteChange[] {
  const startTick = Math.round(step * stepTicks);
  if (startTick >= lengthTicks) return [];
  const durationTicks = Math.min(
    Math.max(1, Math.round(length * stepTicks)),
    lengthTicks - startTick,
  );
  return [
    {
      type: 'add',
      id: editorId('note'),
      fields: { pitch, startTick, durationTicks, velocity, ...(accent && { accent }) },
    },
  ];
}

/** Note changes for a swipe over steps of one sound. Locked notes stay. */
export function paintSteps(
  pattern: Source,
  pitch: number,
  stepTicks: number,
  steps: Iterable<number>,
  paint: StepPaint,
): NoteChange[] {
  const present = stepNotes(pattern.notes, pitch, stepTicks);
  return [...steps].flatMap((step): NoteChange[] => {
    const notes = present.get(step) ?? [];
    const free = notes.filter(({ locked }) => !locked);
    if (paint === 'off') return free.map(({ id }) => ({ type: 'delete', noteId: id }));
    const accent = paint === 'accent';
    if (!notes.length)
      return paint === 'plain'
        ? []
        : added(pattern, pitch, stepTicks, { step, length: 1, velocity: NORMAL_VELOCITY, accent });
    if (paint === 'on') return [];
    return free
      .filter((note) => !!note.accent !== accent)
      .map(({ id }) => ({ type: 'update', noteId: id, fields: { accent } }));
  });
}

/** The notes of one sound on a page, for another sound or page */
export function copySteps(
  pattern: Source,
  pitch: number,
  stepTicks: number,
  first: number,
): CopiedStep[] {
  return pattern.notes
    .filter((note) => note.pitch === pitch)
    .map((note) => ({
      step: note.startTick / stepTicks - first,
      length: note.durationTicks / stepTicks,
      velocity: note.velocity,
      ...(note.accent && { accent: true }),
    }))
    .filter(({ step }) => step >= 0 && step < PAGE_STEPS);
}

/** Note changes that replace the steps of one sound on a page. No steps clear it. */
export function replaceSteps(
  pattern: Source,
  pitch: number,
  stepTicks: number,
  first: number,
  next: readonly CopiedStep[],
): NoteChange[] {
  const page = Array.from({ length: PAGE_STEPS }, (_, index) => first + index);
  return [
    ...paintSteps(pattern, pitch, stepTicks, page, 'off'),
    ...next.flatMap((item) =>
      added(pattern, pitch, stepTicks, { ...item, step: item.step + first }),
    ),
  ];
}

// Chance of a hit on the four sixteenths of each beat of a bar
const REST = [0.2, 0.15, 0.25, 0.2];
const KICK = [0.9, 0.08, 0.25, 0.15];
const BACKBEAT = [0.05, 0.08, 0.05, 0.12, 0.95, 0.05, 0.08, 0.15];
const CHANCES: Readonly<Record<number, readonly number[]>> = {
  36: KICK,
  38: BACKBEAT,
  39: BACKBEAT,
  42: [0.6, 0.45, 0.8, 0.45],
  46: [0.04, 0.05, 0.75, 0.08],
};

/** A new line for one sound that suits its part of a beat. It always has a hit. */
export function randomSteps(pitch: number, random: () => number): CopiedStep[] {
  const chances = CHANCES[pitch] ?? REST;
  const hit = (step: number): CopiedStep => ({
    step,
    length: 1,
    velocity: NORMAL_VELOCITY,
    ...(random() < 0.2 && { accent: true }),
  });
  const steps = Array.from({ length: PAGE_STEPS }, (_, step) => step).filter(
    (step) => random() < chances[step % chances.length],
  );
  return (steps.length ? steps : [chances.indexOf(Math.max(...chances))]).map(hit);
}
