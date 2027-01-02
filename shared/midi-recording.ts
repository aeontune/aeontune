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
