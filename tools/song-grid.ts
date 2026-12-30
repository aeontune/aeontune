import { readFileSync } from 'node:fs';
import { openProjectFile } from '../shared/project-file.js';
import { fail, numeric } from './cli.js';
import type { Part } from './sound-compare.js';

/** Where the bars of a song are, from the structure.json of `analyze:stems` or from options */

export interface SongGrid {
  bpm: number;
  /** Seconds to bar 1 in the recordings */
  bar1: number;
  /** Bars of the song, where the structure tells */
  bars?: number;
}

export const GRID_OPTIONS = ['--structure', '--bpm', '--bar1'];

export function songGrid(options: ReadonlyMap<string, string>): Partial<SongGrid> {
  const path = options.get('--structure');
  const found = path
    ? (JSON.parse(readFileSync(path, 'utf8')) as {
        grid: { bpm: number };
        bars: { start: number; count: number };
      })
    : undefined;
  // The analysis measures 119.998 for a song at 120.
  const measured = found && Number(found.grid.bpm.toFixed(2));
  return {
    bpm: numeric(options, '--bpm') ?? measured,
    bar1: numeric(options, '--bar1') ?? found?.bars.start,
    bars: found?.bars.count,
  };
}

export function fullGrid(options: ReadonlyMap<string, string>): SongGrid {
  const { bpm, bar1, bars } = songGrid(options);
  if (bpm === undefined || bar1 === undefined)
    fail('Give the bars with --structure <structure.json>, or with --bpm and --bar1.');
  return { bpm, bar1, bars };
}

/** The sections of a project as parts of whole bars, with its tempo */
export async function projectParts(path: string): Promise<{ bpm: number; parts: Part[] }> {
  const { project } = await openProjectFile(new Blob([readFileSync(path)]));
  const bar = project.ppq * 4;
  return {
    bpm: project.tempoMap[0].bpm,
    parts: project.sections
      .map(({ label, startTick, durationTicks }) => ({
        name: label,
        from: Math.round(startTick / bar) + 1,
        to: Math.round((startTick + durationTicks) / bar),
      }))
      .filter(({ from, to }) => to >= from)
      .sort((a, b) => a.from - b.from),
  };
}

/** Parts of the same number of bars */
export function evenParts(from: number, to: number, every: number): Part[] {
  const parts: Part[] = [];
  for (let bar = from; bar <= to; bar += every)
    parts.push({ name: `Bars ${bar}`, from: bar, to: Math.min(to, bar + every - 1) });
  return parts;
}

/** Parts such as `Intro:1-8,Verse 1:9-24` */
export function writtenParts(text: string): Part[] {
  return text.split(',').map((item) => {
    const match = /^(?:(.+):)?(\d+)-(\d+)$/.exec(item.trim());
    if (!match || Number(match[3]) < Number(match[2]))
      fail(`Write parts as "Intro:1-8,Verse:9-24" and not as ${item}`);
    const [from, to] = [Number(match[2]), Number(match[3])];
    return { name: match[1] ?? `Bars ${from}`, from, to };
  });
}
