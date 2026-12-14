import type { CompiledArrangement } from './project.js';

type Note = CompiledArrangement['tracks'][number]['notes'][number];
export type PlayedNote = Note;

export interface Arpeggio {
  direction: 'up' | 'down' | 'up-down';
  division: 8 | 16;
  octaves: number;
  gate: number;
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

function pitchIndex(index: number, count: number, direction: Arpeggio['direction']) {
  if (count === 1) return 0;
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
    const pitch = pitches[pitchIndex((tick - phrase) / step, pitches.length, settings.direction)];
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
