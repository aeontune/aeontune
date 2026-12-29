import type { CompiledArrangement } from './project.js';

type Note = CompiledArrangement['tracks'][number]['notes'][number];
export type PlayedNote = Note;

export interface Arpeggio {
  direction: 'up' | 'down' | 'up-down' | 'random';
  /** Steps in a whole note. 12 and 24 are eighth and sixteenth triplets. */
  division: 4 | 8 | 12 | 16 | 24 | 32;
  octaves: number;
  gate: number;
  /** Picks the order of a random arpeggio. The same seed plays the same notes. */
  seed?: number;
}

export const defaultArpeggio: Arpeggio = { direction: 'up', division: 16, octaves: 1, gate: 65 };

// Compiled notes are in onset order. Give the highest voice priority on a chord.
export function* monophonic(notes: readonly Note[], end: number): Generator<PlayedNote> {
  let previous: PlayedNote | undefined;
  for (const note of notes) {
    if (note.tick >= end) break;
    if (previous?.tick === note.tick) {
      if (note.pitch > previous.pitch)
        previous = { ...note, slideFrom: previous.slideFrom ?? note.slideFrom };
      continue;
    }
    const current: PlayedNote = { ...note };
    if (previous) {
      const release = previous.tick + previous.duration;
      if (release > note.tick) previous.duration = note.tick - previous.tick;
      if (release > note.tick || (previous.slide && release === note.tick)) {
        current.slideFrom = previous.pitch;
      }
      yield previous;
    }
    previous = current;
  }
  if (previous) yield previous;
}

/** A number that depends only on the step and the seed, so a seek lands on the same notes */
function scramble(index: number, seed: number) {
  let x = (Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function pitchIndex(index: number, count: number, { direction, seed = 0 }: Arpeggio) {
  if (count === 1) return 0;
  if (direction === 'random') {
    const pick = scramble(index, seed) % count;
    // Step aside where the step before drew the same note, so that few notes repeat.
    if (index === 0 || pick !== scramble(index - 1, seed) % count) return pick;
    return (pick + 1 + (scramble(index, seed + 1) % (count - 1))) % count;
  }
  if (direction === 'down') return count - 1 - (index % count);
  if (direction === 'up') return index % count;
  const phase = index % (2 * count - 2);
  return Math.min(phase, 2 * count - 2 - phase);
}

// Anchor steps to project time. Find the phrase start even on a seek, but
// skip silent spans and avoid rendering steps before the requested range.
export function* arpeggiate(
  notes: readonly Note[],
  ppq: number,
  { start, end }: { start: number; end: number },
  settings: Arpeggio,
): Generator<Note> {
  const step = (ppq * 4) / settings.division;
  const grid = (tick: number) => Math.ceil(tick / step) * step;
  const gate = Math.max(1, Math.round((step * settings.gate) / 100));
  const held = new Map<number, Note>();
  let next = 0;
  let phrase = 0;
  let release = 0;
  let tick = grid(start);
  while (tick < end) {
    while (next < notes.length && notes[next].tick <= tick) {
      const note = notes[next++];
      const off = note.tick + note.duration;
      if (note.tick >= release) phrase = grid(note.tick);
      release = Math.max(release, off);
      if (off <= tick) continue;
      const prior = held.get(note.pitch);
      if (!prior || prior.tick + prior.duration <= off) held.set(note.pitch, note);
    }
    for (const [pitch, note] of held) {
      if (note.tick + note.duration <= tick) held.delete(pitch);
    }
    if (!held.size) {
      if (next === notes.length) break;
      tick = grid(notes[next].tick);
      continue;
    }
    const voices = new Map(held);
    for (let octave = 1; octave < settings.octaves; octave++) {
      for (const [pitch, note] of held) {
        const raised = pitch + 12 * octave;
        if (raised <= 127 && !voices.has(raised)) voices.set(raised, note);
      }
    }
    const pitches = [...voices.keys()].sort((a, b) => a - b);
    const pitch = pitches[pitchIndex((tick - phrase) / step, pitches.length, settings)];
    const source = voices.get(pitch);
    if (!source) throw new RangeError('Invalid arpeggio pitch');
    yield {
      tick,
      pitch,
      velocity: source.velocity,
      duration: Math.min(gate, source.tick + source.duration - tick, end - tick),
    };
    tick += step;
  }
}
