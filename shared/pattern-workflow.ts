import { compileProject } from './project.js';
import type { Clip, CompiledArrangement, Pattern, Project, ProjectTrack } from './project.js';
import { patternLoop } from './sampler.js';

/** The patterns that a track can use, in the order that gives them their numbers */
export function patternBank(project: Project, trackId: string): Pattern[] {
  const placed = new Set(
    project.clips.filter((clip) => clip.trackId === trackId).map(({ patternId }) => patternId),
  );
  return project.patterns.filter(
    (pattern) => pattern.trackId === trackId || placed.has(pattern.id),
  );
}

/** The patterns with notes that play a loop of a slice sampler */
export const loopPatterns = (project: Project, track: ProjectTrack, loopId: string) =>
  patternBank(project, track.id).filter(
    (pattern) => pattern.notes.length > 0 && patternLoop(track, pattern) === loopId,
  );

/** The number of each pattern of a bank. A new pattern takes the lowest free one. */
export function patternNumbers(bank: readonly Pattern[]): Map<string, number> {
  const numbers = new Map<string, number>();
  const taken = new Set<number>();
  for (const { id, number } of bank) {
    if (number === undefined || taken.has(number)) continue;
    numbers.set(id, number);
    taken.add(number);
  }
  let free = 1;
  for (const { id } of bank) {
    if (numbers.has(id)) continue;
    while (taken.has(free)) free++;
    numbers.set(id, free);
    taken.add(free);
  }
  return numbers;
}

/** Take a pattern and its placements away. The others keep their numbers. */
export function removePattern(
  project: Project,
  pattern: Pattern,
): Pick<Project, 'patterns' | 'clips'> {
  const numbers = new Map(
    project.tracks
      .map(({ id }) => patternBank(project, id))
      .filter((bank) => bank.includes(pattern))
      .flatMap((bank) => [...patternNumbers(bank)]),
  );
  return {
    patterns: project.patterns
      .filter(({ id }) => id !== pattern.id)
      .map((item) => (numbers.has(item.id) ? { ...item, number: numbers.get(item.id) } : item)),
    clips: project.clips.filter(({ patternId }) => patternId !== pattern.id),
  };
}

export interface PatternCell {
  patternId: string;
  clipId: string;
  /** The bar, from 0, where this repeat of the pattern starts. Longer patterns fill more cells. */
  start: number;
  /** How far the clip has played when the bar starts */
  played: number;
}

/** Whole bars for a pattern. A pattern that ends inside a bar starts again there. */
const barsOf = (project: Project, lengthTicks: number) =>
  Math.max(1, Math.ceil(lengthTicks / (project.ppq * 4))) * project.ppq * 4;

/** The bars of each pattern, in ticks */
const patternBars = (project: Project) =>
  new Map(project.patterns.map(({ id, lengthTicks }) => [id, barsOf(project, lengthTicks)]));

/** The pattern that a track plays in each bar */
export function patternCells(project: Project, trackId: string): (PatternCell | undefined)[] {
  const bar = project.ppq * 4;
  const cells: (PatternCell | undefined)[] = Array.from({
    length: Math.ceil(project.durationTicks / bar),
  });
  const lengths = patternBars(project);
  for (const clip of project.clips) {
    if (clip.trackId !== trackId) continue;
    const length = lengths.get(clip.patternId)!;
    const end = clip.repeat ? clip.durationTicks : Math.min(clip.durationTicks, length);
    for (let tick = 0; tick < end; tick += bar) {
      cells[Math.floor((clip.startTick + tick) / bar)] = {
        patternId: clip.patternId,
        clipId: clip.id,
        start: Math.floor((clip.startTick + tick - (tick % length)) / bar),
        played: tick,
      };
    }
  }
  return cells;
}

/**
 * Put a pattern at a bar, or clear the pattern there with null. Repeats around the bar keep
 * their timing. A pattern that is partly covered stops where the new one starts.
 */
export function placePattern(
  project: Project,
  trackId: string,
  startTick: number,
  patternId: string | null,
  newId: () => string,
): Clip[] {
  const lengths = patternBars(project);
  const bar = project.ppq * 4;
  let from = startTick;
  let to = startTick + bar;
  if (patternId !== null) {
    const length = lengths.get(patternId);
    if (length === undefined) throw new Error('Unknown pattern');
    to = startTick + length;
  } else {
    const current = project.clips.find(
      (clip) =>
        clip.trackId === trackId &&
        clip.startTick <= startTick &&
        clip.startTick + clip.durationTicks > startTick,
    );
    if (current) {
      const length = lengths.get(current.patternId)!;
      from = current.startTick + Math.floor((startTick - current.startTick) / length) * length;
      to = Math.max(to, from + length);
    }
  }
  to = Math.min(to, project.durationTicks);

  const others: Clip[] = [];
  const lane: Clip[] = [];
  for (const clip of project.clips) {
    const end = clip.startTick + clip.durationTicks;
    if (clip.trackId !== trackId) others.push(clip);
    else if (end <= from || clip.startTick >= to) lane.push(clip);
    else {
      const before = clip.startTick < from;
      if (before) lane.push({ ...clip, durationTicks: from - clip.startTick });
      const length = lengths.get(clip.patternId)!;
      const next = clip.startTick + Math.ceil((to - clip.startTick) / length) * length;
      if (clip.repeat && next < end) {
        lane.push({
          ...clip,
          id: before ? newId() : clip.id,
          startTick: next,
          durationTicks: end - next,
        });
      }
    }
  }
  if (patternId !== null) {
    lane.push({
      id: newId(),
      trackId,
      patternId,
      startTick,
      durationTicks: to - startTick,
      repeat: project.patterns.find(({ id }) => id === patternId)!.lengthTicks < to - startTick,
      transpose: 0,
    });
  }

  // Neighbouring bars of one pattern become one repeating clip, as the timeline shows them.
  const merged: Clip[] = [];
  for (const clip of lane.sort((a, b) => a.startTick - b.startTick)) {
    const previous = merged.at(-1);
    if (
      previous?.patternId === clip.patternId &&
      previous.transpose === clip.transpose &&
      previous.startTick + previous.durationTicks === clip.startTick &&
      previous.durationTicks % lengths.get(clip.patternId)! === 0
    ) {
      merged[merged.length - 1] = {
        ...previous,
        durationTicks: previous.durationTicks + clip.durationTicks,
        repeat: true,
      };
    } else merged.push(clip);
  }
  return [...others, ...merged];
}

/** The whole bars that one repeat of a pattern takes */
export const repeatTicks = (project: Project, pattern: Pattern) =>
  barsOf(project, pattern.lengthTicks);

export function clipRepeats(project: Project, clip: Clip) {
  const pattern = project.patterns.find(({ id }) => id === clip.patternId)!;
  return Math.ceil(clip.durationTicks / repeatTicks(project, pattern));
}

/** Play the pattern of a clip a number of times in a row, over what the added bars had. */
export function repeatPattern(
  project: Project,
  clip: Clip,
  repeats: number,
  newId: () => string,
): Clip[] {
  const pattern = project.patterns.find(({ id }) => id === clip.patternId)!;
  const length = repeatTicks(project, pattern);
  const current = clipRepeats(project, clip);
  let clips = project.clips;
  for (let index = Math.min(current, repeats); index < Math.max(current, repeats); index++) {
    const startTick = clip.startTick + index * length;
    if (startTick >= project.durationTicks) break;
    clips = placePattern(
      { ...project, clips },
      clip.trackId,
      startTick,
      repeats > current ? pattern.id : null,
      newId,
    );
  }
  return [...clips];
}

/**
 * Cut or extend a pattern everywhere it plays. Its placements keep their bars and fill them. A
 * pattern that grows over its bars takes the bars after each placement, as far as they are free.
 */
export function resizePattern(
  project: Project,
  pattern: Pattern,
  lengthTicks: number,
  restored: Pattern['notes'] = [],
): Pick<Project, 'patterns' | 'clips'> {
  const kept = new Set(pattern.notes.map(({ id }) => id));
  const notes = [
    ...pattern.notes,
    ...restored.filter(({ id, startTick }) => !kept.has(id) && startTick >= pattern.lengthTicks),
  ]
    .filter(({ startTick }) => startTick < lengthTicks)
    .map((note) => ({
      ...note,
      durationTicks: Math.min(note.durationTicks, lengthTicks - note.startTick),
    }));
  const next = { ...pattern, lengthTicks, notes };
  const before = repeatTicks(project, pattern);
  const after = barsOf(project, lengthTicks);
  return {
    patterns: project.patterns.map((item) => (item.id === pattern.id ? next : item)),
    clips: project.clips.map((clip) => {
      if (clip.patternId !== pattern.id) return clip;
      const following = project.clips
        .filter((item) => item.trackId === clip.trackId && item.startTick > clip.startTick)
        .map(({ startTick }) => startTick);
      const end = Math.min(project.durationTicks, ...following);
      // Every repeat of the placement gets the bars of the longer pattern.
      const wanted =
        after > before
          ? Math.ceil(clip.durationTicks / before) * after
          : barsOf(project, clip.durationTicks);
      const durationTicks = Math.max(clip.durationTicks, Math.min(wanted, end - clip.startTick));
      return { ...clip, durationTicks, repeat: lengthTicks < durationTicks };
    }),
  };
}

/** One pattern from the start of an otherwise empty song, for hearing it alone */
export function patternSong(
  project: Project,
  trackId: string,
  patternId: string,
): CompiledArrangement | undefined {
  const pattern = project.patterns.find(({ id }) => id === patternId);
  if (!pattern || !project.tracks.some(({ id }) => id === trackId)) return undefined;
  const { lengthTicks } = pattern;
  return compileProject({
    ...project,
    durationTicks: Math.max(project.durationTicks, lengthTicks),
    songEndTick: lengthTicks,
    // A pattern is heard without the recordings of the song.
    audioClips: [],
    clips: [
      {
        id: 'pattern-preview',
        trackId,
        patternId,
        startTick: 0,
        durationTicks: lengthTicks,
        repeat: false,
        transpose: 0,
      },
    ],
  });
}
