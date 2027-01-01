import type { InstrumentPatch } from '../../shared/instrument-patch.js';
import { engineProgram, engineValues } from '../engines/engine.js';
import type { EngineParam, EngineProgram, InstrumentEngine } from '../engines/engine.js';

/** The values of the program of a patch, with no control turned */
export function programValues(engine: InstrumentEngine, patch?: InstrumentPatch) {
  const program = engineProgram(engine, patch);
  return engineValues(engine, program && { program: program.id, values: {} });
}

/**
 * The patch after one control is turned. It keeps the program and only the controls that differ
 * from it, so a control that returns to the value of the program is no longer turned.
 */
export function turnedPatch(
  engine: InstrumentEngine,
  patch: InstrumentPatch | undefined,
  id: string,
  value: number,
): InstrumentPatch {
  const program = engineProgram(engine, patch)?.id ?? '';
  const base = programValues(engine, patch);
  const known = new Set(engine.params.map((param) => param.id));
  const turned = { ...(patch?.program === program ? patch.values : {}), [id]: value };
  const values = engineValues(engine, { program, values: turned });
  return {
    program,
    values: Object.fromEntries(
      Object.keys(turned)
        .filter((key) => known.has(key) && values[key] !== base[key])
        .map((key) => [key, values[key]]),
    ),
  };
}

/** Whether a control of the patch differs from its program */
export function isEdited(engine: InstrumentEngine, patch?: InstrumentPatch) {
  if (!patch || patch.program !== engineProgram(engine, patch)?.id) return false;
  const base = programValues(engine, patch);
  const values = engineValues(engine, patch);
  return Object.keys(patch.values).some((key) => key in base && values[key] !== base[key]);
}

/** The program a number of places after the current one, around the ends of the list */
export function stepProgram(
  engine: InstrumentEngine,
  patch: InstrumentPatch | undefined,
  by: number,
) {
  const { programs } = engine;
  if (!programs.length) return undefined;
  const at = Math.max(0, programs.indexOf(engineProgram(engine, patch)!));
  return programs[(((at + by) % programs.length) + programs.length) % programs.length];
}

/** Programs by category, in the order in which the categories first appear */
export function programCategories(programs: readonly EngineProgram[]) {
  const categories = new Map<string, EngineProgram[]>();
  for (const program of programs) {
    const list = categories.get(program.category) ?? [];
    list.push(program);
    categories.set(program.category, list);
  }
  return [...categories].map(([category, list]) => ({ category, programs: list }));
}

/** The drawn controls by group, in the order in which the groups first appear */
export function panelGroups(params: readonly EngineParam[]) {
  const groups = new Map<string, EngineParam[]>();
  for (const param of params) {
    if (param.hidden) continue;
    const list = groups.get(param.group) ?? [];
    list.push(param);
    groups.set(param.group, list);
  }
  return [...groups].map(([group, list]) => ({ group, params: list }));
}

/** Cells of a section that a control takes: a select needs room for its text. */
export const controlCells = (param: EngineParam) => ((param.options?.length ?? 0) > 2 ? 2 : 1);

/** Columns of a section: one row up to four cells, two rows beyond, so no section is tall */
export function groupColumns(params: readonly EngineParam[]) {
  // Drawbars stand side by side, as their heights are read as one shape.
  if (params.length && params.every(({ drawbar }) => drawbar)) return params.length;
  const cells = params.reduce((sum, param) => sum + controlCells(param), 0);
  const widest = Math.max(1, ...params.map(controlCells));
  // A wide control that does not fit the end of the first row leaves a cell empty.
  const spare = widest > 1 && cells > 4 ? 1 : 0;
  return Math.max(widest, cells <= 4 ? cells : Math.ceil((cells + spare) / 2));
}

/** Where a knob stands for a value, from 0 to 1 */
export function knobPosition(param: EngineParam, value: number) {
  const span = param.max - param.min;
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (value - param.min) / span));
}

/** The value of a knob position */
export function knobValue(param: EngineParam, position: number) {
  const value = param.min + Math.min(1, Math.max(0, position)) * (param.max - param.min);
  return Number(value.toFixed(6));
}
