import { compileProject } from './project.js';
import type { Clip, CompiledArrangement, Pattern, Project } from './project.js';

/** The patterns that a track can use, in the order that gives them their numbers */
export function patternBank(project: Project, trackId: string): Pattern[] {
  const placed = new Set(
    project.clips.filter((clip) => clip.trackId === trackId).map(({ patternId }) => patternId),
  );
  return project.patterns.filter(
    (pattern) => pattern.trackId === trackId || placed.has(pattern.id),
  );
}

export interface PatternCell {
  patternId: string;
  clipId: string;
  /** The bar, from 0, where this repeat of the pattern starts. Longer patterns fill more cells. */
  start: number;
}

/** The pattern that a track plays in each bar */
export function patternCells(project: Project, trackId: string): (PatternCell | undefined)[] {
  const bar = project.ppq * 4;
  const cells: (PatternCell | undefined)[] = Array.from({
    length: Math.ceil(project.durationTicks / bar),
  });
  const lengths = new Map(project.patterns.map(({ id, lengthTicks }) => [id, lengthTicks]));
  for (const clip of project.clips) {
    if (clip.trackId !== trackId) continue;
    const length = lengths.get(clip.patternId)!;
    const end = clip.repeat
      ? clip.durationTicks
      : Math.min(clip.durationTicks, Math.max(length, bar));
    for (let tick = 0; tick < end; tick += bar) {
      cells[Math.floor((clip.startTick + tick) / bar)] = {
        patternId: clip.patternId,
        clipId: clip.id,
        start: Math.floor((clip.startTick + tick - (tick % length)) / bar),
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
  const lengths = new Map(project.patterns.map(({ id, lengthTicks }) => [id, lengthTicks]));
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
      repeat: false,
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
  Math.max(1, Math.ceil(pattern.lengthTicks / (project.ppq * 4))) * project.ppq * 4;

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
