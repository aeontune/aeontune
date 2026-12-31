import { Fft, hann, median, powerDb } from './spectrum.js';

/*
 * How clean a voice instrument sings its words, in figures. The voice comes as a function that
 * renders notes with words, so the same figures can be read from any setting and from a fake in
 * a test. What they cannot tell is whether a voice sounds good or its words are understood.
 */

export interface SungNote {
  start: number;
  end: number;
  pitch: number;
  velocity: number;
  lyric?: { word: string; part: number };
}
export type SungRender = (notes: readonly SungNote[], seconds: number) => Float32Array[];

export interface VoiceFigures {
  /** Dips of 10 dB or more inside voiced words, in all, and the deepest in dB */
  dips: number;
  deepest: number;
  /** How far the level falls in an S or SH between two vowels, the median in dB */
  gap: number;
  /** How far it falls in a T, K or P, which has to be heard, the median in dB */
  stop: number;
  /**
   * Sound between the partials of held vowels against the partials, in dB: the worst of four
   * pitches, and the worst of two chords
   */
  grain: number;
  chordGrain: number;
  /** Which of 16 words that differ in the first sound are nearest to themselves, from 0 to 1 */
  consonants: number;
  /** The peak of an S against the peak of its vowel, the median of five words, in dB */
  hiss: number;
  /** The weakest note of a chord against its strongest, the worst of the vowels, in dB */
  chord: number;
  /** The level from 2 to 8 kHz against the level from 200 Hz to 2 kHz, in dB */
  bright: number;
}

export const MEASURE_RATE = 48_000;
const at = (seconds: number) => Math.round(seconds * MEASURE_RATE);
const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

/** A line of words, a syllable on each note. Notes follow each other without a gap. */
export function sing(
  words: readonly string[],
  pitches: readonly (readonly number[])[],
  length: number,
  start = 0,
) {
  const notes: SungNote[] = [];
  const spans: { word: string; start: number; end: number }[] = [];
  let count = 0;
  for (const word of words) {
    const from = start + count * length;
    word.split('-').forEach((_, part) => {
      for (const pitch of pitches[count % pitches.length]) {
        const begin = start + count * length;
        notes.push({
          start: begin,
          end: begin + length,
          pitch,
          velocity: 0.8,
          lyric: { word, part },
        });
      }
      count++;
    });
    spans.push({ word, start: from, end: start + count * length });
  }
  return { notes, spans, end: start + count * length };
}

/** The level in windows of 20 ms, every 10 ms, in dB. Both sides count, so width does no harm. */
function contour(sides: readonly Float32Array[], from: number, to: number) {
  const hop = at(0.01);
  const levels: number[] = [];
  for (let i = at(from); i + 2 * hop <= at(to); i += hop) {
    let sum = 0;
    for (const side of sides) for (let k = 0; k < 2 * hop; k++) sum += side[i + k] ** 2;
    levels.push(powerDb(sum / (4 * hop)));
  }
  return levels;
}

/** How far each valley of a contour lies under the lower one of the tops within 160 ms of it */
export function valleys(levels: readonly number[]) {
  const reach = 16;
  const found: number[] = [];
  for (let i = 1; i < levels.length - 1; i++) {
    const near = levels.slice(Math.max(0, i - 4), i + 5);
    if (levels[i] > Math.min(...near) || levels[i] === levels[i - 1]) continue;
    const before = Math.max(...levels.slice(Math.max(0, i - reach), i));
    const after = Math.max(...levels.slice(i + 1, i + 1 + reach));
    found.push(Math.min(before, after) - levels[i]);
  }
  return found;
}

const SIZE = 16_384;
const window = hann(SIZE);
const fft = new Fft(SIZE);
/** The power spectrum of both sides together, from 0.34 s around a moment */
function spectrumAt(sides: readonly Float32Array[], seconds: number) {
  const from = at(seconds) - SIZE / 2;
  const power = new Float64Array(SIZE / 2);
  for (const side of sides) {
    const re = Float64Array.from(window, (gain, i) => gain * (side[from + i] ?? 0));
    const im = new Float64Array(SIZE);
    fft.run(re, im);
    for (let k = 0; k < SIZE / 2; k++) power[k] += re[k] ** 2 + im[k] ** 2;
  }
  return power;
}
const BIN = MEASURE_RATE / SIZE;

/** The power between the partials of some notes against the power on them, 150 Hz to 4 kHz */
export function between(power: Float64Array, pitches: readonly number[], cents: number) {
  let on = 0;
  let off = 0;
  let offBins = 0;
  let bins = 0;
  for (let k = Math.ceil(150 / BIN); k * BIN < 4000; k++) {
    bins++;
    const near = pitches.some((pitch) => {
      const base = hz(pitch);
      const partial = Math.max(1, Math.round((k * BIN) / base)) * base;
      // The window is 12 Hz wide, and the oscillators and the vibrato move a partial by some cents.
      return Math.abs(k * BIN - partial) < 9 + partial * (2 ** (cents / 1200) - 1);
    });
    if (near) on += power[k];
    else {
      off += power[k];
      offBins++;
    }
  }
  // What lies on the partials is counted as if the sound between them went on under them.
  return offBins ? powerDb((off * bins) / offBins / on) : -Infinity;
}

/**
 * The strongest partial of each note that no other note of the chord has near it, in dB. A note
 * an octave over another one has none, and is left out.
 */
function ownPartials(power: Float64Array, pitches: readonly number[], cents: number) {
  return pitches.flatMap((pitch) => {
    let best = 0;
    for (let n = 1; n * hz(pitch) < 3000; n++) {
      const f = n * hz(pitch);
      const shared = pitches.some((other) => {
        if (other === pitch) return false;
        const m = Math.max(1, Math.round(f / hz(other)));
        return Math.abs(m * hz(other) - f) < 14 + f * (2 ** ((2 * cents) / 1200) - 1);
      });
      if (shared) continue;
      const reach = 9 + f * (2 ** (cents / 1200) - 1);
      let sum = 0;
      for (let k = Math.ceil((f - reach) / BIN); k * BIN <= f + reach; k++) sum += power[k];
      best = Math.max(best, sum);
    }
    return best ? [powerDb(best)] : [];
  });
}

/** Eight words without a stop or an S inside, and words with one */
export const VOICED = [
  'ri-ver',
  'fol-low-ing',
  'mor-ning',
  'o-ver',
  'sum-mer',
  'sil-ver',
  'a-lone',
  'fa-mi-ly',
];
const HISSED = ['les-son', 'mu-sic', 'sun-shine'];
const STOPS = ['wa-ter', 'ma-ker', 'par-ty', 'pa-per', 'to-ge-ther'];
const FIRST = [
  'sigh',
  'shy',
  'tie',
  'lie',
  'my',
  'nigh',
  'why',
  'rye',
  'fie',
  'die',
  'buy',
  'guy',
  'high',
  'vie',
  'thigh',
  'pie',
];
const HISS = ['see', 'so', 'street', 'soul', 'sun'];
const CHORDS = [
  [50, 57, 62, 65],
  [48, 55, 60, 64],
];
const LINE = [[57], [57], [60], [62], [60], [57], [55]];
const LOW_LINE = [[45], [48], [50], [48], [52]];

const EDGES = Array.from({ length: 25 }, (_, i) => 150 * (8000 / 150) ** (i / 24));
/** How the spectrum of the start of a word moves: 24 bands every 10 ms, in dB, over 0.3 s */
function picture(sides: readonly Float32Array[], start: number) {
  const size = 1024;
  const short = new Fft(size);
  const shape = hann(size);
  const cells: number[] = [];
  for (let frame = 0; frame < 30; frame++) {
    const from = at(start + frame * 0.01) - size / 2;
    const power = new Float64Array(size / 2);
    for (const side of sides) {
      const re = Float64Array.from(shape, (gain, i) => gain * (side[from + i] ?? 0));
      const im = new Float64Array(size);
      short.run(re, im);
      for (let k = 0; k < size / 2; k++) power[k] += re[k] ** 2 + im[k] ** 2;
    }
    for (let band = 0; band < 24; band++) {
      let sum = 0;
      const low = Math.round((EDGES[band] * size) / MEASURE_RATE);
      const high = Math.max(low + 1, Math.round((EDGES[band + 1] * size) / MEASURE_RATE));
      for (let k = low; k < high; k++) sum += power[k];
      cells.push(powerDb(sum));
    }
  }
  // What lies 45 dB under the top is not heard beside it.
  const floor = Math.max(...cells) - 45;
  return cells.map((cell) => Math.max(cell, floor));
}

/** The pictures of the 16 words without what they have in common */
function pictures(render: SungRender, pitch: number) {
  const gap = 1;
  const notes = FIRST.map((word, i) => ({
    start: 0.1 + i * gap,
    end: 0.5 + i * gap,
    pitch,
    velocity: 0.8,
    lyric: { word, part: 0 },
  }));
  const sides = render(notes, FIRST.length * gap + 0.5);
  const all = FIRST.map((_, i) => picture(sides, 0.1 + i * gap));
  const mean = all[0].map((_, cell) => all.reduce((sum, one) => sum + one[cell], 0) / all.length);
  return all.map((one) => one.map((value, cell) => value - mean[cell]));
}

const alike = (a: readonly number[], b: readonly number[]) => {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return ab / Math.sqrt(aa * bb || 1);
};

/** The share of the 16 words whose picture is nearest to that of the same word in `reference` */
export function toldApart(render: SungRender, reference: SungRender, pitches = [50, 57]) {
  let right = 0;
  for (const pitch of pitches) {
    const heard = pictures(render, pitch);
    const meant = pictures(reference, pitch);
    heard.forEach((one, i) => {
      const scores = meant.map((other) => alike(one, other));
      if (scores.indexOf(Math.max(...scores)) === i) right++;
    });
  }
  return right / (FIRST.length * pitches.length);
}

const peakOf = (sides: readonly Float32Array[], from: number, to: number) => {
  let top = 0;
  for (const side of sides) {
    for (let i = at(from); i < at(to); i++) top = Math.max(top, Math.abs(side[i]));
  }
  return 20 * Math.log10(Math.max(top, 1e-6));
};

/** How far the level falls inside each word of a line, at two speeds, on two lines and on chords */
export function wordDips(render: SungRender, words: readonly string[]) {
  return [LINE, LOW_LINE, CHORDS].flatMap((pitches) =>
    [0.25, 0.4].flatMap((length) => {
      const { notes, spans, end } = sing(words, pitches, length, 0.1);
      const sides = render(notes, end + 0.5);
      // The first consonant and the last one are the edge of a word and not its inside.
      return spans.map((span) =>
        Math.max(0, ...valleys(contour(sides, span.start + 0.12, span.end - 0.06))),
      );
    }),
  );
}

export interface VoicePitch {
  /** How far the detuning and the vibrato of the voice move a partial, in cents */
  cents?: number;
  /** How many octaves above the notes the voice sings */
  octave?: number;
}

/** Four held vowels: the sound between the partials, and the weakest note against the strongest */
export function heldVowels(
  render: SungRender,
  pitches: readonly number[],
  { cents = 0, octave = 0 }: VoicePitch = {},
) {
  const sung = pitches.map((pitch) => pitch + 12 * octave);
  const vowels = ['ah', 'ee', 'oo', 'eh'];
  const notes = vowels.flatMap((word, i) =>
    pitches.map((pitch) => ({
      start: i * 1.5,
      end: i * 1.5 + 1.2,
      pitch,
      velocity: 0.8,
      lyric: { word, part: 0 },
    })),
  );
  const sides = render(notes, vowels.length * 1.5);
  const powers = vowels.map((_, i) => spectrumAt(sides, i * 1.5 + 0.8));
  return {
    grain: median(powers.map((power) => between(power, sung, cents))),
    weakest: Math.min(
      ...powers.map((power) => {
        const own = ownPartials(power, sung, cents);
        return Math.min(...own) - Math.max(...own);
      }),
    ),
  };
}

/** The peak of an S against the peak of the vowel after it, for five words, in dB */
export function hissOverVowel(render: SungRender, pitches: readonly number[]) {
  const { notes, spans, end } = sing(HISS, [pitches], 1.2, 0.1);
  const spaced = notes.map((note) => ({ ...note, end: note.start + 0.45 }));
  const sides = render(spaced, end + 0.5);
  return spans.map(
    ({ start }) => peakOf(sides, start, start + 0.1) - peakOf(sides, start + 0.2, start + 0.45),
  );
}

/** The level from 2 to 8 kHz against the level from 200 Hz to 2 kHz in a sung line, in dB */
export function brightness(render: SungRender) {
  const line = sing([...VOICED, ...HISSED, ...STOPS], LINE, 0.3, 0.1);
  const sides = render(line.notes, line.end + 0.5);
  let low = 0;
  let high = 0;
  for (let t = 0.3; t < line.end; t += 0.17) {
    const power = spectrumAt(sides, t);
    for (let k = Math.ceil(200 / BIN); k * BIN < 8000; k++) {
      if (k * BIN < 2000) low += power[k];
      else high += power[k];
    }
  }
  return powerDb(high / low);
}

/**
 * @param reference The same words where nothing blurs them: for a vocoder, noise as the carrier
 *   and the fastest bands
 */
export function measureVoice(
  render: SungRender,
  reference: SungRender,
  pitch: VoicePitch = {},
): VoiceFigures {
  const voiced = wordDips(render, VOICED);
  const single = [45, 50, 57, 62].map((note) => heldVowels(render, [note], pitch));
  const chords = CHORDS.map((notes) => heldVowels(render, notes, pitch));
  return {
    dips: voiced.filter((depth) => depth >= 10).length,
    deepest: Math.max(...voiced),
    gap: median(wordDips(render, HISSED)),
    stop: median(wordDips(render, STOPS)),
    grain: Math.max(...single.map(({ grain }) => grain)),
    chordGrain: Math.max(...chords.map(({ grain }) => grain)),
    consonants: toldApart(render, reference),
    hiss: median([[53], [57], CHORDS[0]].flatMap((notes) => hissOverVowel(render, notes))),
    chord: Math.min(...chords.map(({ weakest }) => weakest)),
    bright: brightness(render),
  };
}
