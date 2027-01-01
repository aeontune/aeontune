import { patternBank } from './pattern-workflow.js';
import type { Clip, HarmonyEvent, Pattern, Project, ProjectNote, ProjectTrack } from './project.js';

/** Whole bars of the song */
export interface BarRange {
  readonly startTick: number;
  readonly durationTicks: number;
}

/** Whole bars of one track */
export interface TrackRange extends BarRange {
  readonly trackId: string;
}

export type ChordFields = Pick<HarmonyEvent, 'startTick' | 'durationTicks' | 'root' | 'quality'>;

export type RangeNoteFields = Pick<
  ProjectNote,
  'pitch' | 'velocity' | 'startTick' | 'durationTicks' | 'slide' | 'accent'
>;

/** A note as the track plays it, from the start of the range */
export type RangeNote = RangeNoteFields & Pick<ProjectNote, 'origin' | 'locked'>;

type Span = Pick<ProjectNote, 'startTick' | 'durationTicks'>;

export const isProtected = ({ origin, locked }: Pick<ProjectNote, 'origin' | 'locked'>) =>
  locked || origin === 'user';

const overlaps = (a: Span, b: Span) =>
  a.startTick < b.startTick + b.durationTicks && b.startTick < a.startTick + a.durationTicks;

/** A track without an editor plays the way of its patterns. */
export function playsMono(project: Project, { id, editor }: ProjectTrack): boolean {
  if (editor) return editor === 'mono';
  return patternBank(project, id).some(({ type }) => type === 'mono');
}

/** Whether two notes cannot sound together. A mono track plays one note at a time. */
export const collides = (mono: boolean, a: RangeNoteFields, b: RangeNoteFields) =>
  (mono || a.pitch === b.pitch) && overlaps(a, b);

function requireBars(project: Project, range: BarRange) {
  const bar = project.ppq * 4;
  const { startTick, durationTicks } = range;
  if (
    !Number.isInteger(startTick) ||
    !Number.isInteger(durationTicks) ||
    startTick < 0 ||
    durationTicks <= 0 ||
    startTick % bar ||
    durationTicks % bar ||
    startTick + durationTicks > project.durationTicks
  )
    throw new Error('Choose whole bars inside the song');
}

function requireRange(project: Project, range: TrackRange): ProjectTrack {
  const track = project.tracks.find(({ id }) => id === range.trackId);
  if (!track) throw new Error('Unknown track');
  if (track.kind === 'audio') throw new Error('An audio track has no notes');
  requireBars(project, range);
  return track;
}

/** The notes of a clip between two ticks, one for each time that they play */
function placedNotes(
  clip: Clip,
  pattern: Pattern,
  from: number,
  to: number,
): (RangeNoteFields & ProjectNote)[] {
  const end = Math.min(to, clip.startTick + clip.durationTicks);
  const { lengthTicks } = pattern;
  const first = clip.repeat ? Math.max(0, Math.floor((from - clip.startTick) / lengthTicks)) : 0;
  const notes: ProjectNote[] = [];
  for (let start = clip.startTick + first * lengthTicks; start < end; start += lengthTicks) {
    for (const note of pattern.notes) {
      const startTick = start + note.startTick;
      if (startTick < from || startTick >= end) continue;
      notes.push({
        ...note,
        startTick,
        durationTicks: Math.min(
          note.durationTicks,
          clip.startTick + clip.durationTicks - startTick,
        ),
        pitch: note.pitch + clip.transpose,
      });
    }
    if (!clip.repeat) break;
  }
  return notes;
}

function clipsInRange(project: Project, range: TrackRange) {
  const end = range.startTick + range.durationTicks;
  return project.clips.filter(
    (clip) =>
      clip.trackId === range.trackId &&
      clip.startTick < end &&
      clip.startTick + clip.durationTicks > range.startTick,
  );
}

/** What a track has in a range, with times from the start of the range. With `words` on the notes. */
function playedNotes(
  project: Project,
  range: TrackRange,
  words: boolean,
): (RangeNote & Pick<ProjectNote, 'lyric'>)[] {
  requireRange(project, range);
  const end = range.startTick + range.durationTicks;
  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  return clipsInRange(project, range)
    .flatMap((clip) => placedNotes(clip, patterns.get(clip.patternId)!, range.startTick, end))
    .map(({ pitch, velocity, startTick, durationTicks, slide, accent, lyric, origin, locked }) => ({
      pitch,
      velocity,
      startTick: startTick - range.startTick,
      durationTicks,
      ...(slide === undefined ? {} : { slide }),
      ...(accent === undefined ? {} : { accent }),
      ...(words && lyric !== undefined ? { lyric } : {}),
      origin,
      locked,
    }))
    .sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
}

/** What a track has in a range, with times from the start of the range */
export const rangeNotes = (project: Project, range: TrackRange): RangeNote[] =>
  playedNotes(project, range, false);

/** The bars that patterns can start and end at without cutting a note */
function segments(notes: readonly RangeNote[], length: number, bar: number): [number, number][] {
  const result: [number, number][] = [];
  let start = 0;
  for (let end = bar; end <= length; end += bar) {
    if (notes.some((note) => note.startTick < end && note.startTick + note.durationTicks > end))
      continue;
    result.push([start, end]);
    start = end;
  }
  return result;
}

/**
 * Replace the generated notes of one track in whole bars. Notes that the user wrote or locked stay
 * where they are, and so does everything outside the range, even if its pattern is shared.
 */
export function replaceRange(
  project: Project,
  range: TrackRange,
  added: readonly RangeNoteFields[],
  newId: (kind: 'pattern' | 'clip' | 'note') => string,
): Pick<Project, 'patterns' | 'clips'> {
  const track = requireRange(project, range);
  if (track.locked) throw new Error('Edit would affect a locked track');
  const mono = playsMono(project, track);
  const { startTick: from, durationTicks } = range;
  const to = from + durationTicks;
  const bar = project.ppq * 4;
  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  const touched = clipsInRange(project, range);
  for (const clip of touched) {
    // A held note cannot be cut without changing what plays outside the range.
    const near = placedNotes(clip, patterns.get(clip.patternId)!, 0, to);
    if (
      near.some(({ startTick, durationTicks }) => {
        const end = startTick + durationTicks;
        return (startTick < from && end > from) || (startTick < to && end > to);
      })
    )
      throw new Error(
        `A held note of ${track.name} crosses the edge of these bars. Choose more bars.`,
      );
  }

  // The words on the notes of the user stay too.
  const kept = playedNotes(project, range, true).filter(isProtected);
  for (const note of added) {
    if (note.startTick < 0 || note.startTick + note.durationTicks > durationTicks)
      throw new Error('A new note is outside the chosen bars');
    if (kept.some((other) => collides(mono, note, other)))
      throw new Error('Edit would affect a protected note');
  }

  const newPatterns: Pattern[] = [];
  const clips = project.clips.flatMap((clip): Clip[] => {
    if (!touched.includes(clip)) return [clip];
    const pattern = patterns.get(clip.patternId)!;
    const end = clip.startTick + clip.durationTicks;
    const parts: Clip[] = [];
    if (clip.startTick < from) parts.push({ ...clip, durationTicks: from - clip.startTick });
    if (end <= to) return parts;
    // The rest of a pattern that is cut in the middle becomes a pattern of its own.
    const { lengthTicks } = pattern;
    const phase = (to - clip.startTick) % lengthTicks;
    const next = clip.repeat && phase ? Math.min(end, to + lengthTicks - phase) : to;
    const tailEnd = clip.repeat ? next : end;
    if (tailEnd > to) {
      const patternId = newId('pattern');
      newPatterns.push({
        ...pattern,
        id: patternId,
        number: undefined,
        lengthTicks: tailEnd - to,
        notes: placedNotes({ ...clip, transpose: 0 }, pattern, to, tailEnd).map((note) => ({
          ...note,
          id: newId('note'),
          startTick: note.startTick - to,
        })),
      });
      parts.push({
        ...clip,
        id: newId('clip'),
        patternId,
        startTick: to,
        durationTicks: tailEnd - to,
        repeat: false,
      });
    }
    if (clip.repeat && next < end)
      parts.push({ ...clip, id: newId('clip'), startTick: next, durationTicks: end - next });
    return parts;
  });

  const notes = [
    ...kept,
    ...added.map((note): RangeNote => ({ ...note, origin: 'generated', locked: false })),
  ].sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
  const banked = track.workflow === 'pattern';
  const known = new Map<string, string>();
  let last: Clip | undefined;
  // The timeline gets one clip. The pattern workflow gets short patterns and repeats equal ones.
  for (const [start, end] of banked
    ? segments(notes, durationTicks, bar)
    : [[0, durationTicks] as const]) {
    const content = notes
      .filter(({ startTick }) => startTick >= start && startTick < end)
      .map((note) => ({ ...note, startTick: note.startTick - start }));
    if (!content.length) {
      last = undefined;
      continue;
    }
    const lengthTicks = end - start;
    const key = JSON.stringify([lengthTicks, content]);
    let patternId = known.get(key);
    if (!patternId) {
      patternId = newId('pattern');
      known.set(key, patternId);
      newPatterns.push({
        id: patternId,
        lengthTicks,
        type: track.channel === 9 ? 'drums' : mono ? 'mono' : 'piano',
        ...(banked && { trackId: track.id }),
        notes: content.map((note) => ({ ...note, id: newId('note') })),
      });
    }
    if (last?.patternId === patternId) {
      last = { ...last, durationTicks: last.durationTicks + lengthTicks, repeat: true };
      clips[clips.length - 1] = last;
    } else {
      last = {
        id: newId('clip'),
        trackId: track.id,
        patternId,
        startTick: from + start,
        durationTicks: lengthTicks,
        repeat: false,
        transpose: 0,
      };
      clips.push(last);
    }
  }

  // Replaced patterns stay in the bank of a pattern track. On a timeline nothing could reach
  // them, so a new pattern takes the place of each and the numbers of the others stay.
  const bank = new Set(patternBank(project, track.id).map(({ id }) => id));
  const used = new Set(clips.map(({ patternId }) => patternId));
  const existing = project.patterns.flatMap((pattern) => {
    if (used.has(pattern.id) || !bank.has(pattern.id)) return [pattern];
    if (banked) return [{ ...pattern, trackId: pattern.trackId ?? track.id }];
    return pattern.trackId === undefined ? newPatterns.splice(0, 1) : [pattern];
  });
  return { patterns: [...existing, ...newPatterns], clips };
}

const crosses = ({ startTick, durationTicks }: Span, tick: number) =>
  startTick < tick && startTick + durationTicks > tick;

/** The chords of a range, with times from the start of the range. Chords at the edges are cut. */
export function rangeChords(project: Project, range: BarRange): ChordFields[] {
  requireBars(project, range);
  return project.harmony
    .filter((chord) => overlaps(chord, range))
    .map(({ startTick, durationTicks, root, quality }) => {
      const start = Math.max(startTick, range.startTick);
      const end = Math.min(startTick + durationTicks, range.startTick + range.durationTicks);
      return { startTick: start - range.startTick, durationTicks: end - start, root, quality };
    })
    .sort((a, b) => a.startTick - b.startTick);
}

/** Replace the chords of whole bars. A chord that stays the same keeps its other settings. */
export function replaceChords(
  project: Project,
  range: BarRange,
  chords: readonly ChordFields[],
  newId: () => string,
): Pick<Project, 'harmony' | 'sections'> {
  requireBars(project, range);
  const { startTick: from, durationTicks } = range;
  if (project.harmony.some((chord) => crosses(chord, from) || crosses(chord, from + durationTicks)))
    throw new Error('A chord crosses the edge of these bars. Choose more bars.');
  const replaced = project.harmony.filter((chord) => overlaps(chord, range));
  const next = [...chords]
    .sort((a, b) => a.startTick - b.startTick)
    .map((chord, index, all): HarmonyEvent => {
      if (
        chord.startTick < 0 ||
        chord.startTick + chord.durationTicks > durationTicks ||
        (index > 0 && overlaps(chord, all[index - 1]))
      )
        throw new Error('The new chords do not fit the chosen bars');
      const startTick = from + chord.startTick;
      const same = replaced.find(
        (old) =>
          old.startTick === startTick &&
          old.durationTicks === chord.durationTicks &&
          old.root === chord.root &&
          old.quality === chord.quality,
      );
      return same ?? { ...chord, id: newId(), startTick, extensions: [], inversion: 0 };
    });
  const kept = new Set(next.map(({ id }) => id));
  const gone = new Set(replaced.filter(({ id }) => !kept.has(id)).map(({ id }) => id));
  const added = next.filter((chord) => !replaced.includes(chord));
  const harmony = [...project.harmony.filter((chord) => !replaced.includes(chord)), ...next].sort(
    (a, b) => a.startTick - b.startTick,
  );
  const inside = (chord: HarmonyEvent, section: Span) =>
    chord.startTick >= section.startTick &&
    chord.startTick + chord.durationTicks <= section.startTick + section.durationTicks;
  const owner = new Map(
    added.map((chord) => [chord.id, project.sections.find((section) => inside(chord, section))]),
  );
  return {
    harmony,
    sections: project.sections.map((section) => {
      const own = added.filter(({ id }) => owner.get(id) === section).map(({ id }) => id);
      if (!own.length && !section.chordIds.some((id) => gone.has(id))) return section;
      const ids = new Set([...section.chordIds.filter((id) => !gone.has(id)), ...own]);
      return { ...section, chordIds: harmony.filter(({ id }) => ids.has(id)).map(({ id }) => id) };
    }),
  };
}
