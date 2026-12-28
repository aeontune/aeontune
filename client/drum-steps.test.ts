import { describe, expect, it } from 'vitest';
import type { ProjectNote } from '../shared/project.js';
import {
  copySteps,
  paintFor,
  paintSteps,
  randomSteps,
  replaceSteps,
  stepNotes,
} from './drum-steps.js';
import { PAGE_STEPS } from './step-grid.js';

const STEP = 120;
const note = (id: string, startTick: number, more: Partial<ProjectNote> = {}): ProjectNote => ({
  id,
  pitch: 36,
  startTick,
  durationTicks: STEP,
  velocity: 96,
  origin: 'user',
  locked: false,
  ...more,
});
const pattern = {
  lengthTicks: 32 * STEP,
  notes: [
    note('a', 0, { accent: true }),
    note('late', 4 * STEP + 30),
    note('locked', 8 * STEP, { locked: true }),
    note('second bar', 16 * STEP),
    note('snare', 4 * STEP, { pitch: 38 }),
  ],
};

describe('drum steps', () => {
  it('puts a note between steps on the earlier one', () => {
    expect([...stepNotes(pattern.notes, 36, STEP).keys()]).toEqual([0, 4, 8, 16]);
  });

  it('lets the first step of a swipe decide what it does', () => {
    const at = (step: number) => stepNotes(pattern.notes, 36, STEP).get(step);
    expect([paintFor(at(0), false), paintFor(at(1), false)]).toEqual(['off', 'on']);
    expect([0, 1, 4].map((step) => paintFor(at(step), true))).toEqual([
      'plain',
      'accent',
      'accent',
    ]);
  });

  it('paints only the steps that change and leaves locked notes', () => {
    const paint = (kind: Parameters<typeof paintSteps>[4]) =>
      paintSteps(pattern, 36, STEP, [0, 1, 4, 8], kind);
    expect(paint('on')).toMatchObject([
      { type: 'add', fields: { pitch: 36, startTick: STEP, durationTicks: STEP } },
    ]);
    expect(paint('off')).toEqual([
      { type: 'delete', noteId: 'a' },
      { type: 'delete', noteId: 'late' },
    ]);
    expect(paint('accent')).toMatchObject([
      { type: 'add', fields: { startTick: STEP, accent: true } },
      { type: 'update', noteId: 'late', fields: { accent: true } },
    ]);
    expect(paint('plain')).toEqual([{ type: 'update', noteId: 'a', fields: { accent: false } }]);
  });

  it('copies one page of a sound to another page with its timing', () => {
    const copied = copySteps(pattern, 36, STEP, 0);
    expect(copied.map(({ step }) => step)).toEqual([0, 4.25, 8]);
    expect(replaceSteps(pattern, 36, STEP, PAGE_STEPS, copied)).toMatchObject([
      { type: 'delete', noteId: 'second bar' },
      { type: 'add', fields: { startTick: 16 * STEP, accent: true } },
      { type: 'add', fields: { startTick: 20 * STEP + 30 } },
      { type: 'add', fields: { startTick: 24 * STEP } },
    ]);
  });

  it('keeps pasted notes inside the pattern', () => {
    const short = { notes: [], lengthTicks: 6 * STEP };
    const next = [
      { step: 5, length: 4, velocity: 96 },
      { step: 6, length: 1, velocity: 96 },
    ];
    expect(replaceSteps(short, 38, STEP, 0, next)).toMatchObject([
      { fields: { startTick: 5 * STEP, durationTicks: STEP } },
    ]);
  });

  it('always writes a random step', () => {
    expect(randomSteps(38, () => 0.99)).toEqual([{ step: 4, length: 1, velocity: 96 }]);
    expect(randomSteps(36, () => 0)).toHaveLength(PAGE_STEPS);
  });
});
