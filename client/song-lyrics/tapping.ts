import type { Project } from '../../shared/project.js';
import { namedSections, settleLines } from '../../shared/song-lyrics.js';
import type { LyricLine, LyricRow, NamedSection } from '../../shared/song-lyrics.js';

/** The time of each sung line that was tapped so far, in the order of the text */
export type Taps = readonly { readonly start: number; readonly end?: number }[];

/** A line without a tapped end lasts to the next line, but at most this many bars. */
const LONGEST_BARS = 4;

/** Start the next line at a tick. Nothing changes when all have one, or before the last one. */
export function tapLine(taps: Taps, tick: number, lines: number): Taps {
  const last = taps.at(-1);
  if (taps.length >= lines || (last && tick <= last.start)) return taps;
  // The song went back into the line before, so its old end is not valid any more.
  const kept =
    last?.end !== undefined && last.end > tick
      ? [...taps.slice(0, -1), { start: last.start }]
      : taps;
  return [...kept, { start: tick }];
}

/** End the line that is sung, for a pause before the next one. */
export function tapEnd(taps: Taps, tick: number): Taps {
  const last = taps.at(-1);
  if (!last || tick <= last.start) return taps;
  return [...taps.slice(0, -1), { start: last.start, end: tick }];
}

/** The lines and sections of a text whose lines were tapped. Untimed rows are left out. */
export function tappedLyrics(
  project: Pick<Project, 'ppq' | 'durationTicks'>,
  rows: readonly LyricRow[],
  taps: Taps,
  newId: (prefix: string) => string,
): { lines: LyricLine[]; sections: NamedSection[] } {
  const longest = project.ppq * 4 * LONGEST_BARS;
  const lines: LyricLine[] = [];
  const names: { label: string; tick: number }[] = [];
  let heading: string | undefined;
  for (const row of rows) {
    if (row.heading) {
      heading = row.text;
      continue;
    }
    const tap = taps[lines.length];
    if (!tap) break;
    const end = Math.min(tap.end ?? tap.start + longest, project.durationTicks);
    if (heading !== undefined) names.push({ label: heading, tick: tap.start });
    heading = undefined;
    lines.push({
      id: newId('lyric'),
      text: row.text,
      startTick: tap.start,
      durationTicks: Math.max(1, end - tap.start),
    });
  }
  return {
    lines: settleLines(lines),
    sections: namedSections(project, names, () => newId('section')),
  };
}
