/**
 * The patterns that LFO 1 can follow in place of a steady rate. A pattern is written in beats from
 * the start of a bar, so the wobble falls on the same steps wherever a song starts to play.
 */

/** One wobble or a few of them alike */
interface Move {
  /** How long the move lasts, and the length of one cycle in it, in beats */
  readonly beats: number;
  readonly cycle: number;
  /** How far the LFO swings, and the middle that it swings around, of the depth of the LFO */
  readonly depth: number;
  readonly middle: number;
}

export interface Motion {
  readonly name: string;
  /** Length in beats, a whole number of bars */
  readonly beats: number;
  readonly moves: readonly (Move & { readonly from: number })[];
}

/** Moves of one cycle length, each with its middle and, where it differs, its depth */
const run = (cycle: number, ...middles: (number | readonly [middle: number, depth: number])[]) =>
  middles.map((entry): Move => {
    const [middle, depth] = typeof entry === 'number' ? [entry, 0.5] : entry;
    return { beats: cycle, cycle, depth, middle };
  });

function motion(name: string, ...parts: readonly Move[][]): Motion {
  let from = 0;
  const moves = parts.flat().map((move) => {
    const placed = { ...move, from };
    from += move.beats;
    return placed;
  });
  return { name, beats: Math.round(from * 1e6) / 1e6, moves };
}

const S = 1 / 4;
const E = 1 / 2;
const T = 1 / 6;
const DOTTED = 3 / 4;

export const MOTIONS: readonly Motion[] = [
  // Sixteenths throughout. The opening climbs and falls over the bar.
  motion(
    'Rolling',
    run(S, -0.45, -0.1, 0.3, -0.25, -0.5, 0.05, 0.5, 0.1),
    run(S, -0.4, -0.15, 0.2, -0.3, 0, 0.45, 0.6, -0.1),
  ),
  // Dotted eighths against the beat, with a run of sixteenths at the end of each half
  motion(
    'Dotted',
    run(DOTTED, [-0.1, 0.6], [0.25, 0.65]),
    run(S, -0.4, 0.1),
    run(DOTTED, [-0.2, 0.6], [0.3, 0.7]),
    run(S, 0.4, -0.2),
  ),
  // Two bars: eighths answer sixteenths
  motion(
    'Answer',
    run(S, -0.35, 0.05, -0.5, 0.3),
    run(E, [0.2, 0.7], [-0.3, 0.55]),
    run(S, -0.45, 0.15, 0.4, -0.2),
    run(E, [0.35, 0.65], [-0.15, 0.6]),
    run(S, -0.4, 0, -0.55, 0.45),
    run(E, [0.05, 0.75], [-0.35, 0.5]),
    run(1, [0.15, 0.85]),
    run(S, 0.35, 0.05, -0.2, -0.45),
  ),
  // A quarter, eighths, triplets, sixteenths: faster and faster through the bar
  motion(
    'Speed-up',
    run(1, [-0.1, 0.8]),
    run(E, [-0.2, 0.6], [0.1, 0.65]),
    run(1 / 3, [-0.15, 0.5], [0.1, 0.5], [0.3, 0.5]),
    run(S, 0, 0.2, 0.4, 0.55),
  ),
  // Two bars of a slow half and a fast one, with sixteenth triplets before the turn
  motion(
    'Half-time',
    run(2, [0, 0.95]),
    run(E, [-0.25, 0.6], [0.2, 0.65]),
    run(S, -0.4, 0.35, 0.1, -0.3),
    run(1, [-0.15, 0.8], [0.2, 0.8]),
    run(S, -0.45, 0, 0.35, -0.15),
    run(T, [-0.3, 0.45], [-0.05, 0.45], [0.15, 0.45], [0.35, 0.45], [0.5, 0.45], [0.1, 0.45]),
  ),
  // Two bars in groups of three and five sixteenths
  motion(
    'Broken',
    run(S, -0.3, 0.35),
    run(E, [-0.1, 0.65]),
    run(S, 0.5),
    run(DOTTED, [0, 0.8]),
    run(S, -0.5, -0.2, 0.25),
    run(E, [0.3, 0.6]),
    run(S, -0.4, 0.1),
    run(S, 0.45, -0.35),
    run(DOTTED, [0.15, 0.75]),
    run(S, -0.45, 0.2, 0.55),
    run(E, [-0.2, 0.6]),
    run(E, [0.25, 0.7]),
    run(S, 0, -0.5),
    run(DOTTED, [0.3, 0.7]),
  ),
  // Eighth triplets with one quarter that holds, and a run of sixteenth triplets
  motion(
    'Triplets',
    run(1 / 3, -0.4, 0, 0.4, [0.1, 0.5], [-0.3, 0.45], [0.2, 0.5]),
    run(1, [0.1, 0.8]),
    run(T, [-0.35, 0.45], [-0.1, 0.45], [0.1, 0.45], [0.3, 0.45], [0.5, 0.45], [0, 0.45]),
  ),
];

/** The first position of the switch leaves the LFO to Sync and Rate. */
export const MOTION_NAMES = ['Off', ...MOTIONS.map(({ name }) => name)];

/** Where a pattern is at a beat of the song. Filled in place, because it runs on the audio thread. */
export interface MotionPlace {
  /** The part of the cycle, from 0 to 1 */
  phase: number;
  depth: number;
  middle: number;
}

export function motionAt({ beats, moves }: Motion, beat: number, place: MotionPlace) {
  const at = beat - Math.floor(beat / beats) * beats;
  let found = moves[0];
  for (const move of moves) {
    if (move.from > at + 1e-6) break;
    found = move;
  }
  const cycles = Math.max(0, at - found.from) / found.cycle;
  place.phase = cycles - Math.floor(cycles);
  place.depth = found.depth;
  place.middle = found.middle;
}
