/**
 * The sound of the vocal folds: the flow of air through them, differentiated as the lips do when
 * they radiate it. The shape is the model of Liljencrants and Fant (1985) with the single number
 * Rd of Fant (1995) for its tension: about 0.5 is a pressed voice and 2.5 a soft, breathy one.
 * One period for each of some values of Rd is kept as tables without the harmonics that a pitch
 * has no room for.
 */

const SIZE = 2048;
const SPECTRUM = 8192;
const SHAPES = 10;
const RD_LOW = 0.4;
const RD_HIGH = 2.7;
/** Two tables for each octave of pitch, the richest first */
const LEVELS = 15;
const MOST_HARMONICS = 512;
/** Where in the period the folds close, in every shape, so that shapes mix without a hollow */
export const CLOSURE = 0.6;
/** Harmonics whose levels are kept, to foresee how loud a vowel is */
export const LEVEL_HARMONICS = 48;

/** The flow derivative over one period, with the folds closing at -1 */
function pulse(rd: number) {
  // The folds of a singer close more sharply than those of a speaker, on whom Rd was measured.
  const spoken = Math.max(0.002, (4.8 * rd - 1) / 100);
  const ra = 0.4 * spoken + 0.001;
  const rk = (22.4 + 11.8 * rd) / 100;
  const rg = rk / (4 * ((0.11 * rd) / (0.5 + 1.2 * rk) - spoken));
  const peak = 1 / (2 * rg);
  const close = Math.min(0.96, peak * (1 + rk));
  const w = Math.PI / peak;
  const rest = 1 - close;
  let e = 1 / ra;
  for (let i = 0; i < 40; i++) e = (1 - Math.exp(-e * rest)) / ra;
  const back = (t: number) =>
    -(Math.exp(-e * (t - close)) - Math.exp(-e * rest)) / Math.max(1e-9, e * ra);
  // The area of the return after the closure, which the open part has to balance
  const area = -((1 - Math.exp(-e * rest)) / e - rest * Math.exp(-e * rest)) / (e * ra);
  const open = (a: number) => {
    const s = Math.sin(w * close);
    const c = Math.cos(w * close);
    const grown = (a * s - w * c + w * Math.exp(-a * close)) / (a * a + w * w);
    return -grown / s + area;
  };
  let low = -200;
  let high = 200;
  for (let i = 0; i < 80; i++) {
    const middle = (low + high) / 2;
    if (open(middle) > 0) low = middle;
    else high = middle;
  }
  const a = (low + high) / 2;
  const scale = -1 / Math.sin(w * close);
  return {
    close,
    at: (t: number) => (t < close ? scale * Math.exp(a * (t - close)) * Math.sin(w * t) : back(t)),
  };
}

/** A transform in place. Its size is a power of two. */
function transform(re: Float64Array, im: Float64Array) {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let half = 1; half < size; half *= 2) {
    for (let k = 0; k < half; k++) {
      const c = Math.cos((Math.PI * k) / half);
      const s = -Math.sin((Math.PI * k) / half);
      for (let a = k; a < size; a += 2 * half) {
        const b = a + half;
        const x = re[b] * c - im[b] * s;
        const y = im[b] * c + re[b] * s;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

export interface Glottis {
  /** By shape and then by level. Every table has one sample more, a copy of its first. */
  readonly tables: readonly (readonly Float32Array[])[];
  /** The amplitudes of the first harmonics of each shape */
  readonly levels: readonly Float64Array[];
}

const harmonicsAt = (level: number) => Math.floor(MOST_HARMONICS / 2 ** (level / 2));

function build(): Glottis {
  const tables: Float32Array[][] = [];
  const levels: Float64Array[] = [];
  for (let shape = 0; shape < SHAPES; shape++) {
    const { close, at } = pulse(RD_LOW * (RD_HIGH / RD_LOW) ** (shape / (SHAPES - 1)));
    const re = new Float64Array(SPECTRUM);
    const im = new Float64Array(SPECTRUM);
    for (let i = 0; i < SPECTRUM; i++) {
      re[i] = at(((((i + 0.5) / SPECTRUM + close - CLOSURE) % 1) + 1) % 1);
    }
    transform(re, im);
    levels.push(
      Float64Array.from(
        { length: LEVEL_HARMONICS },
        (_, k) => (2 * Math.hypot(re[k + 1], im[k + 1])) / SPECTRUM,
      ),
    );
    tables.push(
      Array.from({ length: LEVELS }, (_, level) => {
        const a = new Float64Array(SIZE);
        const b = new Float64Array(SIZE);
        const count = harmonicsAt(level);
        for (let k = 1; k <= count; k++) {
          // The conjugate, because a forward transform of it is the way back
          a[k] = (2 * re[k]) / SPECTRUM;
          b[k] = (-2 * im[k]) / SPECTRUM;
        }
        transform(a, b);
        const table = new Float32Array(SIZE + 1);
        table.set(a);
        table[SIZE] = table[0];
        return table;
      }),
    );
  }
  return { tables, levels };
}

let kept: Glottis | undefined;
/** The tables, which every voice shares */
export const glottis = () => (kept ??= build());

/** Which shape stands for a tension, with the part between two shapes */
export const shapeOf = (rd: number) =>
  Math.min(
    SHAPES - 1.001,
    Math.max(0, ((SHAPES - 1) * Math.log(rd / RD_LOW)) / Math.log(RD_HIGH / RD_LOW)),
  );

/** The richest table that has no harmonic above `top` hertz at this pitch */
export function levelOf(hz: number, top: number) {
  const level = Math.ceil(2 * Math.log2((MOST_HARMONICS * hz) / top));
  return Math.min(LEVELS - 1, Math.max(0, level));
}

/** One sample of a table, between two of its points */
export function lookUp(table: Float32Array, phase: number) {
  const x = phase * SIZE;
  const i = x | 0;
  return table[i] + (table[i + 1] - table[i]) * (x - i);
}
