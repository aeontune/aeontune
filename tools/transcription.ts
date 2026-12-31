import type { Transcription, TranscribedPattern } from './example-song-kit.js';

/*
 * What the transcriptions of drums and of lines share: the grid of the song in sixteenths, and
 * the search for the bars that repeat.
 */

export const TICKS_PER_BAR = 1920;

export interface Grid {
  bpm: number;
  /** Seconds to bar 1 in the recording */
  bar1: number;
  bars: number;
  /** Steps of a bar: 16, or 12 or 24 for triplets, or 32 */
  steps: number;
}

export type HeardNote = TranscribedPattern['notes'][number];

/** Some whole bars of the song with what plays in them */
export interface Unit {
  bar: number;
  bars: number;
  notes: HeardNote[];
}

/** Letters as a spreadsheet counts its columns: A to Z, then AA */
export function letters(index: number): string {
  return (
    (index >= 26 ? letters(Math.floor(index / 26) - 1) : '') +
    String.fromCharCode(65 + (index % 26))
  );
}

/** An open and a closed hat are one place in a pattern, which sounds one of the two. */
const isHat = (drum: string | undefined) => drum === 'closed' || drum === 'open';
const keyOf = ({ tick, pitch, drum }: HeardNote) =>
  `${tick}/${isHat(drum) ? 'hat' : (drum ?? pitch)}`;
const weigh = ({ velocity }: HeardNote) => 0.3 + 0.7 * Math.min(1, velocity / 100);
/** What another kind of hat counts against a hit that is missing */
const OTHER_HAT = 0.35;

/** The share of two units that differs: 0 for the same notes, 1 for none in common */
export function distance(a: Pick<Unit, 'bars' | 'notes'>, b: Pick<Unit, 'bars' | 'notes'>): number {
  if (a.bars !== b.bars) return 1;
  const other = new Map(b.notes.map((note) => [keyOf(note), note]));
  let all = 0;
  let apart = 0;
  for (const note of a.notes) {
    const weight = weigh(note);
    const match = other.get(keyOf(note));
    other.delete(keyOf(note));
    all += Math.max(weight, match ? weigh(match) : 0);
    if (!match) apart += weight;
    else if (match.drum !== note.drum) apart += OTHER_HAT * weight;
  }
  for (const note of other.values()) {
    all += weigh(note);
    apart += weigh(note);
  }
  return all ? apart / all : 0;
}

const middle = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** The notes that at least half of the units have, each as it is in the middle of them */
function agreed(units: readonly Unit[]): HeardNote[] {
  const found = new Map<string, HeardNote[]>();
  for (const { notes } of units)
    for (const note of notes) found.set(keyOf(note), [...(found.get(keyOf(note)) ?? []), note]);
  return [...found.values()]
    .filter((same) => same.length * 2 >= units.length)
    .map((same) => {
      const half = (test: (note: HeardNote) => boolean | undefined) =>
        same.filter(test).length * 2 > same.length;
      // The kind of hat that most of them have
      const kinds = same.map(({ drum }) => drum);
      const often = (drum: string | undefined) => kinds.filter((kind) => kind === drum).length;
      const kind = same.find(({ drum }) => kinds.every((other) => often(other) <= often(drum)))!;
      const note = { ...kind };
      delete note.slide;
      delete note.accent;
      return {
        ...note,
        ticks: middle(same.map(({ ticks }) => ticks)),
        velocity: middle(same.map(({ velocity }) => velocity)),
        ...(half(({ slide }) => slide) && { slide: true }),
        ...(half(({ accent }) => accent) && { accent: true }),
      };
    })
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
}

/**
 * Name the units that repeat. Units that differ by at most `merge` are one pattern, with the
 * notes that most of them have, so that a single wrong hit makes no pattern of its own.
 */
export function findPatterns(units: readonly Unit[], merge = 0.2): Transcription {
  const played = units.filter(({ notes }) => notes.length);
  const same = new Map<string, Unit[]>();
  for (const unit of played) {
    const key = `${unit.bars}:${unit.notes
      .map((note) => `${keyOf(note)}${note.drum}`)
      .sort()
      .join(' ')}`;
    same.set(key, [...(same.get(key) ?? []), unit]);
  }
  // Join the two groups that are closest until all of them are further apart than `merge`.
  const groups = [...same.values()].map((all) => ({ all, bars: all[0].bars, notes: agreed(all) }));
  const away = groups.map((a) => groups.map((b) => (a === b ? Infinity : distance(a, b))));
  for (;;) {
    let best = { at: Infinity, a: 0, b: 0 };
    away.forEach((row, a) =>
      row.forEach((value, b) => {
        // Where two pairs are as close, the more common patterns join first.
        const at = value - 1e-6 * (groups[a].all.length + groups[b].all.length);
        if (a < b && at < best.at) best = { at, a, b };
      }),
    );
    const { a, b } = best;
    if (!(best.at <= merge)) break;
    const all = [...groups[a].all, ...groups[b].all];
    groups[a] = { all, bars: groups[a].bars, notes: agreed(all) };
    groups.splice(b, 1);
    away.splice(b, 1);
    away.forEach((row) => row.splice(b, 1));
    groups.forEach((other, i) => {
      away[a][i] = away[i][a] = i === a ? Infinity : distance(groups[a], other);
    });
  }
  const first = (group: readonly Unit[]) => Math.min(...group.map(({ bar }) => bar));
  groups.sort((a, b) => first(a.all) - first(b.all));
  return {
    patterns: groups.map((group, index) => ({
      name: letters(index),
      bars: group.bars,
      notes: group.notes,
    })),
    order: groups
      .flatMap(({ all }, index) =>
        all.map(({ bar, bars }) => ({ bar, bars, pattern: letters(index) })),
      )
      .sort((a, b) => a.bar - b.bar),
  };
}

/** The places of each pattern, such as `A 1-4, 9-12` */
export function orderText({ order }: Transcription): string {
  const runs: { pattern: string; from: number; to: number }[] = [];
  for (const { bar, bars, pattern } of order) {
    const last = runs.at(-1);
    if (last?.pattern === pattern && last.to + 1 === bar) last.to = bar + bars - 1;
    else runs.push({ pattern, from: bar, to: bar + bars - 1 });
  }
  return runs
    .map(({ pattern, from, to }) => `${pattern} ${from === to ? from : `${from}-${to}`}`)
    .join(', ');
}

/** The notes of a transcription at their places in the song, in ticks from bar 1 */
export function allNotes({ patterns, order }: Transcription): HeardNote[] {
  const byName = new Map(patterns.map((pattern) => [pattern.name, pattern]));
  return order.flatMap(({ bar, pattern }) =>
    byName.get(pattern)!.notes.map((note) => ({
      ...note,
      tick: note.tick + (bar - 1) * TICKS_PER_BAR,
    })),
  );
}
