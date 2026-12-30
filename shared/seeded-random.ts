export type Random = () => number;

/** Numbers from 0 up to 1 that depend only on the seed (Mulberry32) */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A stream of its own for another use of the same seed. What it draws leaves the numbers of the
 * seed itself alone, so a generator can pick something new without changing what it wrote before.
 */
export const derivedRandom = (seed: number, salt: number): Random =>
  seededRandom(Math.imul((seed ^ salt) >>> 0, 0x9e3779b1) >>> 0);
