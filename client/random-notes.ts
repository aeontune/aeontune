import type { Project, ProjectTrack } from '../shared/project.js';
import { randomRangeEdit } from '../shared/random-notes.js';
import type { RandomPart } from '../shared/random-notes.js';
import type { BarRange } from '../shared/range-edits.js';
import { engineProgram, engineValues } from './engines/engine.js';
import { engineOf } from './engines/registry.js';

/**
 * What the Random button writes for a track: its role first, then what the program of its synth
 * engine is made for.
 */
export function randomPart(track: Pick<ProjectTrack, 'role' | 'presetId' | 'patch'>): RandomPart {
  if (track.role === 'bass') return 'bass';
  const engine = engineOf(track.presetId);
  const category = engine && engineProgram(engine, track.patch)?.category;
  // An arpeggiator plays the chords that are held for it, and a pad is slow to speak.
  const held = category === 'Pad' || !!engine?.arpeggio?.(engineValues(engine, track.patch));
  if (track.role === 'chords' || track.role === 'pad')
    return held || category !== 'Stab' ? 'pad' : 'chords';
  if (held) return 'pad';
  if (track.role === 'lead') return 'melody';
  if (category === 'Bass' || category === 'Wobble') return 'bass';
  return category === 'Stab' ? 'chords' : 'melody';
}

/** The whole bars of the song that a span touches, or nothing where it has none */
export function wholeBars(
  { ppq, durationTicks }: Pick<Project, 'ppq' | 'durationTicks'>,
  span: BarRange,
): BarRange | undefined {
  const bar = ppq * 4;
  const startTick = Math.max(0, Math.floor(span.startTick / bar)) * bar;
  const end = Math.min(
    Math.ceil((span.startTick + span.durationTicks) / bar),
    Math.floor(durationTicks / bar),
  );
  return end * bar > startTick ? { startTick, durationTicks: end * bar - startTick } : undefined;
}

/** "bar 5" or "bars 5–8" */
export function barsLabel({ ppq }: Pick<Project, 'ppq'>, { startTick, durationTicks }: BarRange) {
  const first = startTick / (ppq * 4) + 1;
  const last = first + durationTicks / (ppq * 4) - 1;
  return first === last ? `bar ${first}` : `bars ${first}–${last}`;
}

/** One edit with new random notes for whole bars of a track, in the key and on the chords */
export function randomNotesEdit(project: Project, track: ProjectTrack, range: BarRange) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  return randomRangeEdit(project, { ...range, trackId: track.id }, randomPart(track), seed);
}
