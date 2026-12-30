import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitId, KITS } from '../client/drum-sounds.js';
import { engineValues } from '../client/engines/engine.js';
import type {
  EngineNote,
  EngineParam,
  EngineProgram,
  EngineValues,
  InstrumentEngine,
} from '../client/engines/engine.js';
import type { Project } from '../shared/project.js';

/*
 * The synth engines for the tools that run in Node. The registry of the studio needs Vite and the
 * audio worklets of a browser, so the controls, programs and offline renders are read from the
 * folders of the engines. An engine without `offline.ts` can be named and checked, not rendered.
 */

export interface CatalogEngine {
  id: string;
  params: readonly EngineParam[];
  programs: readonly EngineProgram[];
  render?: (
    values: EngineValues,
    notes: readonly EngineNote[],
    seconds: number,
    bpm: number,
  ) => Float32Array[];
}

type Module = Record<string, unknown>;
type Render = (
  values: EngineValues,
  notes: readonly EngineNote[],
  seconds: number,
  options: { rate: number; bpm: number },
) => { left?: Float32Array; right?: Float32Array; output?: Float32Array };

export const CATALOG_RATE = 48_000;
const folder = join(dirname(fileURLToPath(import.meta.url)), '../client/engines');

const listNamed = <T>(module: Module, end: RegExp) =>
  Object.entries(module).find(([name, value]) => end.test(name) && Array.isArray(value))?.[1] as
    readonly T[] | undefined;

export async function engineCatalog(): Promise<CatalogEngine[]> {
  const found: CatalogEngine[] = [];
  for (const id of readdirSync(folder).sort()) {
    const path = (name: string) => join(folder, id, `${name}.ts`);
    if (!existsSync(path('params')) || !existsSync(path('programs'))) continue;
    const load = async (name: string) => (await import(path(name))) as Module;
    const params = listNamed<EngineParam>(await load('params'), /_PARAMS$/);
    const programs = listNamed<EngineProgram>(await load('programs'), /_PROGRAMS$/);
    if (!params || !programs) continue;
    // A slice sampler renders its recording and not a program alone.
    const offline =
      id === 'sampo' ? undefined : existsSync(path('offline')) ? 'offline' : undefined;
    const helper = !offline && existsSync(path('test-helpers')) ? 'test-helpers' : undefined;
    const module = offline || helper ? await load((offline ?? helper)!) : {};
    const render = (module.renderOffline ?? module.render) as Render | undefined;
    found.push({
      id,
      params,
      programs,
      ...(render && {
        render: (values, notes, seconds, bpm) => {
          const { left, right, output } = render(values, notes, seconds, {
            rate: CATALOG_RATE,
            bpm,
          });
          return output ? [output, output] : [left!, right!];
        },
      }),
    });
  }
  return found;
}

/** The values of a program with some controls turned, as the studio reads a patch */
export const catalogValues = (
  { params, programs }: CatalogEngine,
  program: string,
  values: Readonly<Record<string, number>> = {},
) => engineValues({ params, programs } as unknown as InstrumentEngine, { program, values });

/**
 * What the studio would replace without a word: kits, engines, programs and controls that it does
 * not know, and values outside the range of their control.
 */
export function soundProblems(project: Project, catalog: readonly CatalogEngine[]): string[] {
  const problems: string[] = [];
  for (const track of project.tracks) {
    const say = (text: string) => problems.push(`${track.name}: ${text}`);
    if (track.kind === 'audio' || track.presetId === 'acid' || track.presetId === 'midi') continue;
    if (track.channel === 9) {
      if (!KITS.some((kit) => kitId(kit) === track.presetId)) say(`no kit ${track.presetId}`);
      continue;
    }
    const engine = catalog.find(({ id }) => id === track.presetId);
    if (!engine) {
      say(`no engine ${track.presetId}`);
      continue;
    }
    if (!track.patch) continue;
    const { program, values } = track.patch;
    if (!engine.programs.some(({ id }) => id === program)) say(`no program ${program}`);
    for (const [name, value] of Object.entries(values)) {
      const param = engine.params.find(({ id }) => id === name);
      if (!param) say(`no control ${name}`);
      else if (value < param.min || value > param.max)
        say(`${name} is ${value} and goes from ${param.min} to ${param.max}`);
    }
  }
  return problems;
}
