import { describe, expect, it } from 'vitest';
import type { EngineParam, InstrumentEngine } from '../engines/engine.js';
import {
  controlCells,
  groupColumns,
  isEdited,
  knobPosition,
  knobValue,
  panelGroups,
  programCategories,
  programValues,
  stepProgram,
  turnedPatch,
} from './patch.js';

const knob = (id: string, group: string, initial = 0.5): EngineParam => ({
  id,
  label: id,
  group,
  min: 0,
  max: 1,
  initial,
});

/** A small engine that makes no sound: the rack only reads its controls and programs. */
const engine: InstrumentEngine = {
  id: 'fixture',
  label: 'Fixture',
  order: 1,
  params: [
    {
      id: 'wave',
      label: 'Wave',
      group: 'Osc',
      min: 0,
      max: 2,
      initial: 0,
      options: ['A', 'B', 'C'],
    },
    knob('tune', 'Osc'),
    { id: 'cutoff', label: 'Cutoff', group: 'Filter', min: 20, max: 20_000, initial: 1000 },
    knob('resonance', 'Filter', 0.2),
    { id: 'sync', label: 'Sync', group: 'Osc', min: 0, max: 1, initial: 0, options: ['Off', 'On'] },
  ],
  programs: [
    { id: 'one', name: 'One', category: 'Bass', values: { cutoff: 400 } },
    { id: 'two', name: 'Two', category: 'Lead', values: { wave: 2, resonance: 0.8 } },
    { id: 'three', name: 'Three', category: 'Bass', values: {} },
  ],
  load: () => Promise.resolve(),
  create: () => undefined,
};

describe('instrument patches of the rack', () => {
  it('reads the values of a program without the turned controls', () => {
    expect(programValues(engine)).toEqual({
      wave: 0,
      tune: 0.5,
      cutoff: 400,
      resonance: 0.2,
      sync: 0,
    });
    expect(programValues(engine, { program: 'two', values: { cutoff: 9000 } })).toMatchObject({
      wave: 2,
      cutoff: 1000,
      resonance: 0.8,
    });
  });

  it('keeps the program and only the controls that differ from it', () => {
    const turned = turnedPatch(engine, undefined, 'cutoff', 800);
    expect(turned).toEqual({ program: 'one', values: { cutoff: 800 } });
    const two = turnedPatch(engine, turned, 'tune', 0.7);
    expect(two).toEqual({ program: 'one', values: { cutoff: 800, tune: 0.7 } });
    // A control that returns to the value of its program is no longer part of the patch.
    expect(turnedPatch(engine, two, 'cutoff', 400)).toEqual({
      program: 'one',
      values: { tune: 0.7 },
    });
    expect(turnedPatch(engine, { program: 'two', values: {} }, 'resonance', 0.8).values).toEqual(
      {},
    );
  });

  it('limits a turned value and ignores controls that the engine does not have', () => {
    expect(turnedPatch(engine, undefined, 'cutoff', 1e9).values).toEqual({ cutoff: 20_000 });
    expect(turnedPatch(engine, undefined, 'wave', 1.6).values).toEqual({ wave: 2 });
    expect(turnedPatch(engine, undefined, 'missing', 1).values).toEqual({});
    // Values of a program that the engine no longer has do not follow to its first program.
    expect(turnedPatch(engine, { program: 'gone', values: { tune: 0.9 } }, 'cutoff', 500)).toEqual({
      program: 'one',
      values: { cutoff: 500 },
    });
  });

  it('tells whether a patch differs from its program', () => {
    expect(isEdited(engine)).toBe(false);
    expect(isEdited(engine, { program: 'one', values: {} })).toBe(false);
    expect(isEdited(engine, { program: 'one', values: { cutoff: 400 } })).toBe(false);
    expect(isEdited(engine, { program: 'one', values: { cutoff: 401 } })).toBe(true);
    expect(isEdited(engine, { program: 'one', values: { missing: 1 } })).toBe(false);
    expect(isEdited(engine, { program: 'gone', values: { cutoff: 401 } })).toBe(false);
  });

  it('steps through the programs around both ends of the list', () => {
    expect(stepProgram(engine, undefined, 1)?.id).toBe('two');
    expect(stepProgram(engine, { program: 'three', values: {} }, 1)?.id).toBe('one');
    expect(stepProgram(engine, { program: 'one', values: {} }, -1)?.id).toBe('three');
    expect(stepProgram(engine, { program: 'gone', values: {} }, -1)?.id).toBe('three');
    expect(stepProgram({ ...engine, programs: [] }, undefined, 1)).toBeUndefined();
  });

  it('lists programs by category and controls by group in the order they first appear', () => {
    expect(
      programCategories(engine.programs).map(({ category, programs }) => [
        category,
        programs.map(({ id }) => id),
      ]),
    ).toEqual([
      ['Bass', ['one', 'three']],
      ['Lead', ['two']],
    ]);
    expect(
      panelGroups(engine.params).map(({ group, params }) => [group, params.map(({ id }) => id)]),
    ).toEqual([
      ['Osc', ['wave', 'tune', 'sync']],
      ['Filter', ['cutoff', 'resonance']],
    ]);
  });

  it('leaves a hidden value out of the panel and keeps it in the values of a program', () => {
    const hidden: EngineParam = {
      id: 'table',
      label: 'Table',
      group: 'Table',
      min: 0,
      max: 9,
      initial: 0,
      options: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
      hidden: true,
    };
    const tabled: InstrumentEngine = {
      ...engine,
      params: [hidden, ...engine.params],
      programs: [
        { id: 'one', name: 'One', category: 'Bass', values: { table: 4 } },
        { id: 'two', name: 'Two', category: 'Lead', values: { table: 7 } },
      ],
    };
    expect(panelGroups(tabled.params).map(({ group }) => group)).toEqual(['Osc', 'Filter']);
    expect(panelGroups([hidden])).toEqual([]);
    expect(programValues(tabled, { program: 'two', values: {} }).table).toBe(7);
    // Turning a drawn control keeps the value of the program and does not save it.
    const turned = turnedPatch(tabled, { program: 'two', values: {} }, 'tune', 0.9);
    expect(turned).toEqual({ program: 'two', values: { tune: 0.9 } });
    expect(isEdited(tabled, { program: 'two', values: {} })).toBe(false);
  });

  it('lays a section out in one row up to four cells and in two rows beyond', () => {
    const knobs = (count: number) =>
      Array.from({ length: count }, (_, index) => knob('k' + index, 'Group'));
    const [wave, , , , sync] = engine.params;
    expect([wave, sync].map(controlCells)).toEqual([2, 1]);
    expect([1, 2, 4, 5, 6, 7, 8, 9].map((count) => groupColumns(knobs(count)))).toEqual([
      1, 2, 4, 3, 3, 4, 4, 5,
    ]);
    expect(groupColumns([])).toBe(1);
    expect(groupColumns([wave])).toBe(2);
    // A select takes two cells, and an odd row leaves room for it.
    expect(groupColumns([wave, ...knobs(2)])).toBe(4);
    expect(groupColumns([wave, ...knobs(4)])).toBe(4);
    // Sixty-four controls in one section still stand in two rows.
    expect(groupColumns(knobs(64))).toBe(32);
    // Drawbars are one row, whatever their number.
    expect(groupColumns(knobs(9).map((bar) => ({ ...bar, drawbar: true })))).toBe(9);
  });

  it('maps a knob between its position and the range of the control', () => {
    const [, , cutoff] = engine.params;
    expect(knobPosition(cutoff, 20)).toBe(0);
    expect(knobPosition(cutoff, 20_000)).toBe(1);
    expect(knobPosition(cutoff, 1e9)).toBe(1);
    expect(knobValue(cutoff, 0.5)).toBe(10_010);
    expect(knobValue(cutoff, 2)).toBe(20_000);
    expect(knobValue(cutoff, knobPosition(cutoff, 4321))).toBe(4321);
    expect(knobPosition({ ...cutoff, max: 20 }, 20)).toBe(0);
  });
});
