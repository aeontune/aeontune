import { useState } from 'react';
import type { Project } from '../../shared/project.js';
import { cleanLine, movedLine, newLinePlace, splitPlace } from '../../shared/song-lyrics.js';
import type { LyricLine, LyricLineFields, LyricsChange } from '../../shared/song-lyrics.js';
import { editorId } from '../editor-controls.js';
import type { EditProject } from '../editor-controls.js';
import type { TimelineAudio } from '../playback.js';

export type LyricsAudio = Pick<
  TimelineAudio,
  'heard' | 'cursor' | 'playing' | 'previewing' | 'playSong' | 'seek' | 'stop'
>;

/** The lyrics of the project with one selected line, for the lane and the panel together */
export interface SongLyrics {
  readonly lines: readonly LyricLine[];
  readonly selected: LyricLine | undefined;
  select: (id: string | undefined) => void;
  /** The tick that is heard, or where the play marker stands */
  marker: () => number;
  /** Add a line at a tick. Text without words adds nothing. */
  add: (text: string, tick: number) => boolean;
  change: (line: LyricLine, fields: Partial<LyricLineFields>) => boolean;
  /** Move a line, or with `following` that line and all later ones */
  move: (line: LyricLine, ticks: number, following?: boolean) => void;
  /** Split at the caret, or where the marker or the middle is. `text` is what is written now. */
  split: (line: LyricLine, caret?: number, text?: string) => boolean;
  /** Delete a line and select the one that takes its place. */
  remove: (line: LyricLine) => string | undefined;
}

export function useSongLyrics(project: Project, edit: EditProject, audio: LyricsAudio): SongLyrics {
  const lines = project.lyrics ?? [];
  const [selectedId, select] = useState<string>();
  const change = (next: LyricsChange) => !!edit({ type: 'edit-lyrics', change: next });
  const marker = () => (audio.previewing ? undefined : audio.heard()) ?? audio.cursor;

  function update(line: LyricLine, fields: Partial<LyricLineFields>) {
    const keys = Object.keys(fields) as (keyof LyricLineFields)[];
    if (keys.every((key) => fields[key] === line[key])) return true;
    return change({ type: 'update', lineId: line.id, fields });
  }

  return {
    lines,
    selected: lines.find(({ id }) => id === selectedId),
    select,
    marker,
    add(text, tick) {
      const words = cleanLine(text);
      if (!words) return true;
      const line = { id: editorId('lyric'), text: words, ...newLinePlace(project, tick) };
      if (!change({ type: 'add', line })) return false;
      select(line.id);
      return true;
    },
    change: update,
    move(line, ticks, following = false) {
      if (following) {
        if (ticks) change({ type: 'shift', lineId: line.id, ticks });
      } else update(line, movedLine(project.durationTicks, line, line.startTick + ticks));
    },
    split(line, caret, text = line.text) {
      const place = splitPlace({ ...line, text }, marker(), caret);
      if (!place) return false;
      const newId = editorId('lyric');
      // Words that were changed before the split are part of the same edit.
      const done =
        text === line.text
          ? change({ type: 'split', lineId: line.id, newId, ...place })
          : change({
              type: 'replace',
              lines: lines.flatMap((item) =>
                item.id === line.id
                  ? [
                      {
                        ...item,
                        text: cleanLine(text.slice(0, place.at)),
                        durationTicks: place.tick - line.startTick,
                      },
                      {
                        id: newId,
                        text: cleanLine(text.slice(place.at)),
                        startTick: place.tick,
                        durationTicks: line.startTick + line.durationTicks - place.tick,
                      },
                    ]
                  : [item],
              ),
            });
      if (done) select(newId);
      return done;
    },
    remove(line) {
      const index = lines.indexOf(line);
      const next = (lines[index + 1] ?? lines[index - 1])?.id;
      if (change({ type: 'delete', lineId: line.id })) select(next);
      return next;
    },
  };
}
