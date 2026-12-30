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
  return (index >= 26 ? letters(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));
}

const keyOf = ({ tick, pitch, drum }: HeardNote) => `${tick}/${drum ?? pitch}`;
const weigh = ({ velocity }: HeardNote) => 0.3 + 0.7 * Math.min(1, velocity / 100);

/** The share of two units that differs: 0 for the same notes, 1 for none in common */
export function distance(a: Unit, b: Unit): number {
  if (a.bars !== b.bars) return 1;
  const other = new Map(b.notes.map((note) => [keyOf(note), weigh(note)]));
  let all = 0;
  let apart = 0;
  for (const note of a.notes) {
    const weight = weigh(note);
    const match = other.get(keyOf(note));
    other.delete(keyOf(note));
    all += Math.max(weight, match ?? 0);
    if (match === undefined) apart += weight;
  }
  for (const weight of other.values()) {
    all += weight;
    apart += weight;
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
      const { slide: _slide, accent: _accent, ...note } = same[0];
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
export function findPatterns(units: readonly Unit[], merge = 0.12): Transcription {
  const played = units.filter(({ notes }) => notes.length);
  const same = new Map<string, Unit[]>();
  for (const unit of played) {
    const key = `${unit.bars}:${unit.notes.map(keyOf).sort().join(' ')}`;
    same.set(key, [...(same.get(key) ?? []), unit]);
  }
  // The most common ones first, so that the rare ones join them and not the other way round.
  const groups: Unit[][] = [];
  for (const group of [...same.values()].sort((a, b) => b.length - a.length)) {
    const near = groups
      .map((other) => ({ other, away: distance(other[0], group[0]) }))
      .sort((a, b) => a.away - b.away)[0];
    if (near && near.away <= merge) near.other.push(...group);
    else groups.push([...group]);
  }
  const first = (group: readonly Unit[]) => Math.min(...group.map(({ bar }) => bar));
  groups.sort((a, b) => first(a) - first(b));
  return {
    patterns: groups.map((group, index) => ({
      name: letters(index),
      bars: group[0].bars,
      notes: agreed(group),
    })),
    order: groups
      .flatMap((group, index) =>
        group.map(({ bar, bars }) => ({ bar, bars, pattern: letters(index) })),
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
