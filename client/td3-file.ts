import type { ProjectNote } from '../shared/project.js';
import { isAccented } from './acid-steps.js';
import type { Line } from './acid-steps.js';
import { PAGE_STEPS } from './step-grid.js';

/** The keys of a Behringer TD-3 with its Down and Up buttons, C1 to C4 */
export const TD3_LOWEST = 24;
export const TD3_HIGHEST = 60;
/** What an unused place in the list of pitches holds */
const NO_PITCH = 0x18;
const HIGH_C = 0x30;
const HIGH_C_FLAG = 0x80;

/** "TD-3" and the version of the format, each after its length, as SynthTribe writes them */
const HEADER = [
  [0x23, 0x98, 0x54, 0x76],
  [0, 0, 0, 8, ...utf16('TD-3')],
  [0, 0, 0, 10, ...utf16('1.3.7')],
  [0, 0, 0, 112],
  [0, 0],
].flat();

function utf16(text: string) {
  return [...text].flatMap((letter) => [0, letter.charCodeAt(0)]);
}

/** Every value takes two bytes, the high four bits first. */
const split = (value: number) => [value >> 4, value & 15];
const splitMask = (mask: number) => [...split(mask & 255), ...split(mask >> 8)];

/** The nearest octave of a pitch that the TD-3 can play */
function inRange(pitch: number) {
  if (pitch < TD3_LOWEST) return TD3_LOWEST + (pitch % 12);
  if (pitch > TD3_HIGHEST) return TD3_HIGHEST - 12 + (pitch % 12);
  return pitch;
}

/** The fewest semitones, in whole octaves, that bring every pitch into range, or 0 if none do */
function octaveShift(pitches: readonly number[]) {
  const low = Math.min(...pitches);
  const high = Math.max(...pitches);
  const up = Math.max(0, Math.ceil((TD3_LOWEST - low) / 12)) * 12;
  const shift = up || -Math.max(0, Math.ceil((high - TD3_HIGHEST) / 12)) * 12;
  return low + shift >= TD3_LOWEST && high + shift <= TD3_HIGHEST ? shift : 0;
}

/** Up to 16 steps of a line as a SynthTribe .seq file, and what the TD-3 plays differently. */
export function td3File(line: Line, first: number, stepTicks: number) {
  const steps = line.slice(first, first + PAGE_STEPS);
  const notes: { note: ProjectNote; slide: boolean }[] = [];
  let starts = 0;
  let rests = 0;
  steps.forEach(({ note, tie, end, slide }, index) => {
    // A note that is held from the page before has no start here.
    if (!note || (tie && !notes.length)) rests |= 1 << index;
    if (!note || tie) return;
    // A slide needs a note to glide to. The last one glides to the start of the pattern.
    const next = steps[(end - first + 1) % steps.length];
    starts |= 1 << index;
    notes.push({ note, slide: slide && !!next?.note && !next.tie });
  });
  for (let index = steps.length; index < PAGE_STEPS; index++) rests |= 1 << index;
  // A rest has both bits, a tie has neither.
  starts |= rests;
  const shift = notes.length ? octaveShift(notes.map(({ note }) => note.pitch)) : 0;

  const list = (value: (item: (typeof notes)[number]) => number, unused: number) =>
    Array.from({ length: PAGE_STEPS }, (_, index) =>
      split(index < notes.length ? value(notes[index]) : unused),
    ).flat();
  const bytes = Uint8Array.from([
    ...HEADER,
    ...list(({ note }) => {
      const pitch = inRange(note.pitch + shift) - 12;
      return pitch === HIGH_C ? pitch | HIGH_C_FLAG : pitch;
    }, NO_PITCH),
    ...list(({ note }) => Number(isAccented(note)), 0),
    ...list(({ slide }) => Number(slide), 0),
    ...split(0), // Not triplets
    ...split(steps.length),
    ...split(0),
    ...splitMask(starts),
    ...splitMask(rests),
  ]);

  const count = (found: number, one: string, many: string) =>
    found ? [found === 1 ? `1 ${one}` : `${found} ${many}`] : [];
  const octaves = Math.abs(shift) / 12;
  const changes = [
    ...(shift
      ? [
          `the line plays ${octaves === 1 ? 'an octave' : `${octaves} octaves`} ${shift > 0 ? 'higher' : 'lower'}`,
        ]
      : []),
    ...count(
      notes.filter(({ note }) => !shift && inRange(note.pitch) !== note.pitch).length,
      'note moves to another octave',
      'notes move to another octave',
    ),
    ...count(
      notes.filter(({ note }) => note.startTick % stepTicks).length,
      'note moves onto its step',
      'notes move onto their steps',
    ),
    ...count(
      steps.reduce((sum, { others }) => sum + others.length, 0),
      'extra note is left out',
      'extra notes are left out',
    ),
    ...count(
      steps.filter(({ hits, tie }) => !tie && hits.length > 1).length,
      'repeated note plays once',
      'repeated notes play once',
    ),
    ...(steps[0]?.tie ? ['the note held from the bar before is left out'] : []),
  ];
  return { bytes, changes };
}
