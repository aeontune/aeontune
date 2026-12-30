import type { Project } from './project.js';
import { roleOfName } from './section-roles.js';
import type { SectionRole } from './section-roles.js';

/**
 * The lyrics of the song: lines of words with a place in time, for a singer or a recording. They
 * belong to the project and to no track or clip. The words that an instrument says are something
 * else: those are on its notes, in `lyrics.ts`.
 *
 * Lines are in the order they start and never overlap, so at most one line is current. An edit
 * that moves a line into another keeps every start and ends the earlier line there.
 */

export const MAX_LYRIC_LINES = 1000;
/** Characters in one line */
export const MAX_LINE_LENGTH = 200;

export interface LyricLine {
  readonly id: string;
  readonly text: string;
  readonly startTick: number;
  readonly durationTicks: number;
}

export type LyricLineFields = Omit<LyricLine, 'id'>;

/** A name in square brackets, such as `[Chorus]`, with its place in the song */
export interface NamedSection {
  readonly id: string;
  readonly label: string;
  readonly role: SectionRole;
  readonly startTick: number;
}

export type LyricsChange =
  | { type: 'add'; line: LyricLine }
  | { type: 'update'; lineId: string; fields: Partial<LyricLineFields> }
  /** Move a line and every line after it by the same time */
  | { type: 'shift'; lineId: string; ticks: number }
  /** Give the words from character `at` on to a new line that starts at `tick` */
  | { type: 'split'; lineId: string; newId: string; at: number; tick: number }
  | { type: 'delete'; lineId: string }
  | { type: 'replace'; lines: readonly LyricLine[] };

type Placed = Pick<LyricLine, 'startTick' | 'durationTicks'>;

const endOf = (line: Placed) => line.startTick + line.durationTicks;

const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** Text from outside as the words of one line: printable, with single spaces */
export function cleanLine(text: string) {
  return text
    .replace(/\p{Cf}/gu, '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .trim();
}

function invalid(field: string): never {
  throw new Error(`Invalid project ${field}`);
}

/** Validate the untrusted lines of a project and return only their known fields, in order. */
export function validateLyrics(
  value: unknown,
  durationTicks: number,
  entityId: (value: unknown) => string,
): LyricLine[] {
  if (!Array.isArray(value) || value.length > MAX_LYRIC_LINES) invalid('lyrics');
  const lines = Array.from(value as unknown[], (item): LyricLine => {
    if (!item || typeof item !== 'object') invalid('lyric line');
    const { id, text, startTick, durationTicks: length } = item as Record<string, unknown>;
    if (
      typeof text !== 'string' ||
      !text.trim() ||
      text.length > MAX_LINE_LENGTH ||
      UNPRINTABLE.test(text)
    )
      invalid('lyric text');
    if (
      typeof startTick !== 'number' ||
      typeof length !== 'number' ||
      !Number.isInteger(startTick) ||
      !Number.isInteger(length) ||
      startTick < 0 ||
      length < 1 ||
      startTick + length > durationTicks
    )
      invalid('lyric time');
    return { id: entityId(id), text, startTick, durationTicks: length };
  }).sort((a, b) => a.startTick - b.startTick);
  if (lines.some((line, index) => index > 0 && endOf(lines[index - 1]) > line.startTick))
    invalid('lyric overlap');
  return lines;
}

/** Lines in order, where each ends at the latest when the next one starts */
export function settleLines<T extends Placed>(lines: readonly T[]): T[] {
  const ordered = [...lines].sort((a, b) => a.startTick - b.startTick);
  return ordered.map((line, index) => {
    const next = ordered[index + 1];
    if (!next || endOf(line) <= next.startTick) return line;
    if (next.startTick === line.startTick)
      throw new Error('Another line of the lyrics starts at the same place.');
    return { ...line, durationTicks: next.startTick - line.startTick };
  });
}

/** The lines of a project after a change. The caller validates the project. */
export function changeLyrics(
  { lyrics = [], durationTicks }: Pick<Project, 'lyrics' | 'durationTicks'>,
  change: LyricsChange,
): LyricLine[] {
  if (change.type === 'replace') return settleLines(change.lines);
  if (change.type === 'add') return settleLines([...lyrics, change.line]);
  const index = lyrics.findIndex(({ id }) => id === change.lineId);
  if (index < 0) throw new Error('Unknown line of the lyrics');
  const line = lyrics[index];
  switch (change.type) {
    case 'delete':
      return lyrics.filter(({ id }) => id !== line.id);
    case 'update': {
      const {
        text = line.text,
        startTick = line.startTick,
        durationTicks = line.durationTicks,
      } = change.fields;
      const next = { ...line, text, startTick, durationTicks };
      return settleLines(lyrics.map((item) => (item.id === line.id ? next : item)));
    }
    case 'shift': {
      const first = line.startTick + change.ticks;
      const last = lyrics.at(-1)!.startTick + change.ticks;
      if (first < 0 || (index > 0 && first <= lyrics[index - 1].startTick) || last >= durationTicks)
        throw new Error('The lines of the lyrics have no room there.');
      return settleLines(
        lyrics.map((item, place) => {
          if (place < index) return item;
          const startTick = item.startTick + change.ticks;
          return {
            ...item,
            startTick,
            durationTicks: Math.min(item.durationTicks, durationTicks - startTick),
          };
        }),
      );
    }
    case 'split': {
      const before = line.text.slice(0, change.at).trim();
      const after = line.text.slice(change.at).trim();
      if (!before || !after) throw new Error('A split needs words on both sides.');
      if (change.tick <= line.startTick || change.tick >= endOf(line))
        throw new Error('A line of the lyrics can only be split inside it.');
      return lyrics.flatMap((item) =>
        item.id === line.id
          ? [
              { ...line, text: before, durationTicks: change.tick - line.startTick },
              {
                id: change.newId,
                text: after,
                startTick: change.tick,
                durationTicks: endOf(line) - change.tick,
              },
            ]
          : [item],
      );
    }
    default:
      throw new Error('Unknown change of the lyrics');
  }
}

/** The place in the list of the line that is sung at a tick, or -1 between lines */
export function lineIndexAt(lines: readonly Placed[], tick: number) {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (lines[middle].startTick <= tick) low = middle + 1;
    else high = middle;
  }
  return low > 0 && tick < endOf(lines[low - 1]) ? low - 1 : -1;
}

/** A new line at a tick: a bar long, or up to the next line or the end of the project */
export function newLinePlace(
  { lyrics = [], durationTicks, ppq }: Pick<Project, 'lyrics' | 'durationTicks' | 'ppq'>,
  tick: number,
): Placed {
  const startTick = Math.max(0, Math.min(durationTicks - 1, Math.round(tick)));
  const next = lyrics.find((line) => line.startTick > startTick);
  const end = Math.min(startTick + ppq * 4, next?.startTick ?? durationTicks, durationTicks);
  return { startTick, durationTicks: end - startTick };
}

/** A line at a new start with the same length, inside the project */
export function movedLine(durationTicks: number, line: Placed, tick: number): Placed {
  const last = Math.max(0, durationTicks - line.durationTicks);
  return {
    startTick: Math.max(0, Math.min(last, Math.round(tick))),
    durationTicks: line.durationTicks,
  };
}

/** A line with one edge at a tick and the other where it was. It keeps at least `shortest`. */
export function resizedLine(
  durationTicks: number,
  line: Placed,
  edge: 'start' | 'end',
  tick: number,
  shortest: number,
): Placed {
  const least = Math.min(shortest, line.durationTicks);
  if (edge === 'end') {
    const end = Math.max(line.startTick + least, Math.min(durationTicks, Math.round(tick)));
    return { startTick: line.startTick, durationTicks: end - line.startTick };
  }
  const startTick = Math.max(0, Math.min(endOf(line) - least, Math.round(tick)));
  return { startTick, durationTicks: endOf(line) - startTick };
}

/**
 * Where to split a line: at the caret, or else at the space that is nearest to the play marker or
 * to the middle. The new line starts at the marker when it is inside the line, and otherwise in
 * proportion to the words. A line of one word has no place to split without a caret.
 */
export function splitPlace(
  line: LyricLine,
  marker?: number,
  caret?: number,
): { at: number; tick: number } | undefined {
  const inside = marker !== undefined && marker > line.startTick && marker < endOf(line);
  const { text } = line;
  let at = caret;
  if (at === undefined) {
    const target = text.length * (inside ? (marker - line.startTick) / line.durationTicks : 1 / 2);
    for (let index = 1; index < text.length - 1; index++)
      if (
        text[index] === ' ' &&
        (at === undefined || Math.abs(index - target) < Math.abs(at - target))
      )
        at = index;
  }
  if (at === undefined || !text.slice(0, at).trim() || !text.slice(at).trim()) return undefined;
  if (line.durationTicks < 2) return undefined;
  const share = Math.round((at / text.length) * line.durationTicks);
  return {
    at,
    tick: inside
      ? Math.round(marker)
      : line.startTick + Math.max(1, Math.min(line.durationTicks - 1, share)),
  };
}

/** A row of a text: words that are sung, or the name of a section in square brackets */
export interface LyricRow {
  readonly text: string;
  readonly heading: boolean;
}

export function readRow(row: string): LyricRow | undefined {
  const text = cleanLine(row);
  const heading = /^\[([^[\]]*)\]$/.exec(text)?.[1];
  if (heading === undefined) return text ? { text, heading: false } : undefined;
  const name = heading.replace(/:\s*$/, '').trim();
  return name ? { text: name, heading: true } : undefined;
}

/** The rows of a pasted text, without the empty ones */
export const readRows = (text: string): LyricRow[] =>
  text.split(/\r\n|[\n\r\u2028\u2029]/).flatMap((row) => readRow(row) ?? []);

/** What keeps a text from becoming lyrics, for the user */
export function rowsProblem(rows: readonly LyricRow[]): string | undefined {
  const sung = rows.filter(({ heading }) => !heading);
  if (sung.length > MAX_LYRIC_LINES) return `A song has at most ${MAX_LYRIC_LINES} lines.`;
  const long = sung.findIndex(({ text }) => text.length > MAX_LINE_LENGTH);
  if (long >= 0) return `Line ${long + 1} is longer than ${MAX_LINE_LENGTH} characters.`;
  return undefined;
}

/**
 * Sections for the names in square brackets, each on the bar line that is nearest to its place,
 * because singing often starts a little before its section. The last name on a bar stays.
 */
export function namedSections(
  { ppq, durationTicks }: Pick<Project, 'ppq' | 'durationTicks'>,
  names: readonly { readonly label: string; readonly tick: number }[],
  newId: () => string,
): NamedSection[] {
  const bar = ppq * 4;
  const lastBar = Math.floor((durationTicks - 1) / bar);
  const byBar = new Map<number, string>();
  for (const { label, tick } of names)
    byBar.set(Math.max(0, Math.min(lastBar, Math.round(tick / bar))), label);
  return [...byBar].map(([column, label]) => ({
    id: newId(),
    label: label.slice(0, 100).trim(),
    role: roleOfName(label) ?? 'a',
    startTick: column * bar,
  }));
}
