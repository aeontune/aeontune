import { playsMono } from './range-edits.js';
import type { Clip, Pattern, Project, ProjectNote } from './project.js';

export type MidiRecordingMode = 'overdub' | 'replace';
export type RecordedMidiNote = Pick<
  ProjectNote,
  'pitch' | 'velocity' | 'startTick' | 'durationTicks'
>;

export interface MidiRecordingPass {
  trackId: string;
  startTick: number;
  endTick: number;
  notes: readonly RecordedMidiNote[];
  mode: MidiRecordingMode;
}

export function writeMidiRecordingPass(
  project: Project,
  pass: MidiRecordingPass,
  id: (kind: 'clip' | 'pattern' | 'note') => string,
): Pick<Project, 'clips' | 'patterns'> | undefined {
  const { trackId, startTick, endTick, notes, mode } = pass;
  const track = project.tracks.find(({ id }) => id === trackId);
  if (!track || track.kind === 'audio' || track.locked)
    throw new Error('Track cannot record notes');
  if (
    !Number.isInteger(startTick) ||
    !Number.isInteger(endTick) ||
    startTick < 0 ||
    endTick < startTick ||
    endTick > project.durationTicks
  )
    throw new Error('Recording interval is outside the song');
  if (startTick === endTick) return;

  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  const created: Pattern[] = [];
  const forked = new Set<string>();
  const clips = project.clips.flatMap((clip): Clip[] => {
    const clipEnd = clip.startTick + clip.durationTicks;
    if (
      mode === 'overdub' ||
      clip.trackId !== trackId ||
      clip.startTick >= endTick ||
      clipEnd <= startTick
    )
      return [clip];

    const pattern = patterns.get(clip.patternId)!;
    if (pattern.notes.every((note) => note.locked)) return [clip];
    const { lengthTicks } = pattern;
    const first = clip.repeat
      ? Math.max(0, Math.floor((startTick - clip.startTick) / lengthTicks))
      : 0;
    const parts: Clip[] = [];
    let unchangedFrom = clip.startTick;
    const append = (from: number, to: number, changes: Partial<Clip> = {}) => {
      if (from >= to) return;
      parts.push({
        ...clip,
        id: parts.length ? id('clip') : clip.id,
        startTick: from,
        durationTicks: to - from,
        ...changes,
      });
    };
    for (
      let from = clip.startTick + first * lengthTicks;
      from < Math.min(clipEnd, endTick);
      from += lengthTicks
    ) {
      const kept = pattern.notes.filter((note) => {
        const tick = from + note.startTick;
        return note.locked || tick < startTick || tick >= Math.min(endTick, clipEnd);
      });
      if (kept.length < pattern.notes.length) {
        append(unchangedFrom, from);
        const to = Math.min(clipEnd, from + lengthTicks);
        if (kept.some((note) => note.startTick < to - from)) {
          const patternId = id('pattern');
          created.push({
            ...pattern,
            id: patternId,
            number: undefined,
            notes: kept.map((note) => ({ ...note, id: id('note') })),
          });
          append(from, to, { patternId, repeat: false });
        }
        forked.add(pattern.id);
        unchangedFrom = clip.repeat ? to : clipEnd;
      }
      if (!clip.repeat) break;
    }
    if (unchangedFrom === clip.startTick && !parts.length) return [clip];
    append(unchangedFrom, clipEnd);
    return parts;
  });

  const bar = project.ppq * 4;
  const clipStart = track.workflow === 'pattern' ? Math.floor(startTick / bar) * bar : startTick;
  const clipEnd =
    track.workflow === 'pattern'
      ? Math.min(project.durationTicks, Math.ceil(endTick / bar) * bar)
      : endTick;
  const content = notes
    .filter(
      (note) => note.startTick >= startTick && note.startTick < endTick && note.durationTicks > 0,
    )
    .map((note): ProjectNote => ({
      ...note,
      id: id('note'),
      startTick: note.startTick - clipStart,
      durationTicks: Math.min(note.durationTicks, endTick - note.startTick),
      origin: 'user',
      locked: false,
    }));
  if (content.length) {
    const patternId = id('pattern');
    const durationTicks = clipEnd - clipStart;
    created.push({
      id: patternId,
      lengthTicks: durationTicks,
      type: track.channel === 9 ? 'drums' : playsMono(project, track) ? 'mono' : 'piano',
      ...(track.workflow === 'pattern' && { trackId }),
      notes: content,
    });
    clips.push({
      id: id('clip'),
      trackId,
      patternId,
      startTick: clipStart,
      durationTicks,
      repeat: false,
      transpose: 0,
    });
  }
  if (!forked.size && !content.length) return;
  const used = new Set(clips.map(({ patternId }) => patternId));
  return {
    clips,
    patterns: [
      ...project.patterns.flatMap((pattern) => {
        if (pattern.trackId || !forked.has(pattern.id) || used.has(pattern.id)) return [pattern];
        return track.workflow === 'pattern' ? [{ ...pattern, trackId }] : [];
      }),
      ...created,
    ],
  };
}

/** A pass over a looping pattern, in ticks of the pattern */
export interface PatternRecordingPass extends MidiRecordingPass {
  patternId: string;
}

/**
 * Write a pass into the pattern itself, so that it changes everywhere it plays. Replace takes away
 * every note that starts in the pass, also where nothing was played. Locked notes stay as they
 * are. A pitch sounds once at a time: a new note ends the one before it and ends at the next one.
 */
export function writePatternPass(
  { notes: before, lengthTicks }: Pattern,
  { startTick, endTick, notes, mode }: Omit<PatternRecordingPass, 'patternId' | 'trackId'>,
  id: () => string,
): ProjectNote[] | undefined {
  if (
    !Number.isInteger(startTick) ||
    !Number.isInteger(endTick) ||
    startTick < 0 ||
    endTick < startTick ||
    endTick > lengthTicks
  )
    throw new Error('Recording interval is outside the pattern');
  const inside = ({ startTick: tick }: { startTick: number }) =>
    tick >= startTick && tick < endTick;
  let kept =
    mode === 'replace' ? before.filter((note) => note.locked || !inside(note)) : [...before];
  let changed = kept.length < before.length;
  const played = notes
    .filter((note) => inside(note) && note.durationTicks > 0)
    .sort((a, b) => a.startTick - b.startTick);
  for (const { pitch, velocity, startTick: start, durationTicks } of played) {
    let end = Math.min(start + durationTicks, endTick);
    const same = kept.filter((note) => note.pitch === pitch);
    const covers = (note: ProjectNote) =>
      note.startTick <= start && note.startTick + note.durationTicks > start;
    if (same.some((note) => note.locked && covers(note))) continue;
    for (const note of same) if (note.startTick > start) end = Math.min(end, note.startTick);
    kept = kept.flatMap((note) => {
      if (note.pitch !== pitch || !covers(note)) return [note];
      return note.startTick === start ? [] : [{ ...note, durationTicks: start - note.startTick }];
    });
    kept.push({
      id: id(),
      pitch,
      velocity,
      startTick: start,
      durationTicks: end - start,
      origin: 'user',
      locked: false,
    });
    changed = true;
  }
  return changed ? kept : undefined;
}
