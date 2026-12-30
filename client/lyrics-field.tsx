import { useState } from 'react';
import { lyricLine, spreadLyrics } from '../shared/lyrics.js';
import type { NoteTarget } from '../shared/project-edits.js';
import type { Pattern, ProjectTrack } from '../shared/project.js';
import type { EditProject } from './editor-controls.js';
import { engineValues } from './engines/engine.js';
import { engineOf } from './engines/registry.js';

/**
 * The words of a pattern as one line, for a track whose instrument speaks. Writing the line puts
 * a piece of the words on every note in the order the notes start: a syllable for each, with the
 * rest of the line on the last one. The notes keep the words, so the line is read back from them.
 */
export function LyricsField({
  track,
  pattern,
  target,
  edit,
}: {
  track: ProjectTrack;
  pattern: Pattern;
  target: NoteTarget;
  edit: EditProject;
}) {
  const engine = engineOf(track.presetId);
  const line = lyricLine(pattern.notes);
  /** The line while it is written. The notes hold it otherwise. */
  const [draft, setDraft] = useState<string>();
  if (!engine?.lyrics) return null;
  const { lyrics } = engine;

  function commit() {
    if (draft === undefined) return;
    setDraft(undefined);
    if (draft.trim() === line) return;
    const pieces = lyrics.split(draft, engineValues(engine!, track.patch));
    const changes = spreadLyrics(pattern.notes, pieces);
    if (changes.length) edit({ type: 'edit-notes', ...target, source: 'user', changes });
  }

  const empty = !pattern.notes.length;
  return (
    <label className="lyrics-field">
      <span>Words</span>
      <input
        type="text"
        value={draft ?? line}
        maxLength={2000}
        spellCheck={false}
        autoComplete="off"
        placeholder={
          empty ? 'Add notes, then write their words here' : 'A syllable for each note, in order'
        }
        title="The words that the notes say. A space or a hyphen moves to the next note, _ holds the vowel and + keeps words on one note."
        disabled={track.locked || empty}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          else if (event.key === 'Escape') setDraft(undefined);
        }}
      />
    </label>
  );
}
