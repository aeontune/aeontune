import { useState } from 'react';
import type { FormEvent } from 'react';
import type { HarmonyEvent, Clip, Pattern, Project, ProjectTrack } from '../shared/project.js';
import { barPosition, editorId, PITCH_NAMES, readNumber } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';

const TRIADS = new Map([
  ['major', [0, 4, 7]],
  ['minor', [0, 3, 7]],
  ['diminished', [0, 3, 6]],
  ['augmented', [0, 4, 8]],
  ['sus2', [0, 2, 7]],
  ['sus4', [0, 5, 7]],
]);

function ChordForm({
  project,
  chord,
  start,
  edit,
  select,
}: {
  project: Project;
  chord?: HarmonyEvent;
  start: number;
  edit: EditProject;
  select: (id: string) => void;
}) {
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: HarmonyEvent = {
      id: chord?.id ?? editorId('chord'),
      root: readNumber(data, 'root'),
      quality: String(data.get('quality')),
      inversion: readNumber(data, 'inversion'),
      startTick: readNumber(data, 'start'),
      durationTicks: readNumber(data, 'duration'),
      extensions: chord?.extensions ?? [],
    };
    const section = project.sections.find(
      ({ startTick, durationTicks }) =>
        next.startTick >= startTick &&
        next.startTick + next.durationTicks <= startTick + durationTicks,
    );
    if (
      edit(
        chord
          ? { type: 'update-chord', chord: next }
          : { type: 'add-chord', chord: next, sectionId: section?.id },
      )
    ) {
      select(next.id);
    }
  }

  return (
    <form className="editor-form" onSubmit={save}>
      <fieldset>
        <legend>{chord ? 'Selected chord' : 'New chord'}</legend>
        <div className="fields">
          <label>
            Chord root
            <select name="root" defaultValue={chord?.root ?? project.key.root}>
              {PITCH_NAMES.map((name, i) => (
                <option value={i} key={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Chord quality
            <select name="quality" defaultValue={chord?.quality ?? project.key.mode}>
              {[...new Set([...TRIADS.keys(), ...(chord ? [chord.quality] : [])])].map(
                (quality) => (
                  <option value={quality} key={quality}>
                    {quality}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            Inversion
            <select name="inversion" defaultValue={chord?.inversion ?? 0}>
              {[...new Set([0, 1, 2, chord?.inversion ?? 0])].map((value) => (
                <option value={value} key={value}>
                  {['Root position', 'First', 'Second'][value] ?? value}
                </option>
              ))}
            </select>
          </label>
          <label>
            Chord start tick
            <input
              type="number"
              name="start"
              min={0}
              max={project.durationTicks - 1}
              required
              defaultValue={chord?.startTick ?? start}
            />
          </label>
          <label>
            Chord duration (ticks)
            <input
              type="number"
              name="duration"
              min={1}
              max={project.durationTicks}
              required
              defaultValue={
                chord?.durationTicks ?? Math.min(project.ppq * 4, project.durationTicks - start)
              }
            />
          </label>
        </div>
        <div className="editor-actions">
          <button type="submit">{chord ? 'Update chord' : 'Add chord'}</button>
          {chord && (
            <button
              type="button"
              onClick={() => {
                if (edit({ type: 'delete-chord', chordId: chord.id })) select('');
              }}
            >
              Remove chord
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

export function ChordEditor({
  project,
  clip,
  track,
  pattern,
  edit,
  previewAt,
}: {
  project: Project;
  clip?: Clip;
  track?: ProjectTrack;
  pattern?: Pattern;
  edit: EditProject;
  previewAt: (tick: number) => void;
}) {
  const [chordId, setChordId] = useState<string>();
  const [status, setStatus] = useState('');
  const progression = [...project.harmony].sort((a, b) => a.startTick - b.startTick);
  const clipChords = clip
    ? progression.filter(
        (item) =>
          item.startTick < clip.startTick + clip.durationTicks &&
          item.startTick + item.durationTicks > clip.startTick,
      )
    : [];
  const visibleChords = clipChords.length ? clipChords : progression;
  const chord =
    chordId === undefined ? visibleChords[0] : progression.find(({ id }) => id === chordId);
  const chordLabel = (event: HarmonyEvent) =>
    `${barPosition(event.startTick, project.ppq)} · ${PITCH_NAMES[event.root]} ${event.quality}`;

  function selectChord(id: string) {
    setChordId(id);
    setStatus('');
  }
  const intervals = chord && TRIADS.get(chord.quality);
  const startTick = chord && clip ? chord.startTick - clip.startTick : -1;
  const fits = !!(
    chord &&
    clip &&
    pattern &&
    !clip.repeat &&
    startTick >= 0 &&
    startTick + chord.durationTicks <= Math.min(clip.durationTicks, pattern.lengthTicks)
  );

  function writeChord() {
    if (!chord || !clip || !pattern || !intervals || !fits) return;
    const pitches = intervals.map(
      (interval, i) => 60 + chord.root + interval + (i < chord.inversion ? 12 : 0) - clip.transpose,
    );
    if (pitches.some((pitch) => pitch < 0 || pitch > 127)) {
      setStatus('This voicing is outside the clip’s MIDI pitch range.');
      return;
    }
    const missing = pitches.filter(
      (pitch) =>
        !pattern.notes.some(
          (note) =>
            note.pitch === pitch &&
            note.startTick === startTick &&
            note.durationTicks === chord.durationTicks,
        ),
    );
    if (!missing.length) {
      setStatus('These notes are already in the selected clip.');
      return;
    }
    if (
      edit({
        type: 'edit-notes',
        clipId: clip.id,
        source: 'user',
        changes: missing.map((pitch) => ({
          type: 'add',
          id: editorId('note'),
          fields: { pitch, startTick, durationTicks: chord.durationTicks, velocity: 80 },
        })),
      })
    )
      setStatus('Chord notes added to the selected clip.');
  }

  return (
    <div className="editor-stack">
      <p>
        Chord events describe the song’s progression. Piano roll and Drum sequencer edit the notes
        in a clip.
      </p>
      {progression.length > 0 ? (
        <>
          {clip && !clipChords.length && (
            <p>No chord events overlap this clip. Showing the project progression.</p>
          )}
          <div
            className="editor-actions"
            role="group"
            aria-label={clipChords.length ? 'Chords in the selected clip' : 'Chords in the project'}
          >
            {visibleChords.slice(0, 8).map((item) => (
              <button
                type="button"
                key={item.id}
                className="editor-secondary"
                aria-pressed={chord?.id === item.id}
                onClick={() => selectChord(item.id)}
              >
                {chordLabel(item)}
              </button>
            ))}
          </div>
          <div className="editor-actions">
            <label>
              Chord progression
              <select value={chord?.id ?? ''} onChange={(event) => selectChord(event.target.value)}>
                <option value="">New chord</option>
                {progression.map((event) => (
                  <option key={event.id} value={event.id}>
                    {chordLabel(event)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => selectChord('')}>
              New chord
            </button>
          </div>
        </>
      ) : (
        <p>This project has no chords yet. Add the first chord below.</p>
      )}
      <div className="editor-panel">
        <ChordForm
          key={`${chord?.id ?? 'new'}-${project.revisionId}-${clip?.id ?? ''}`}
          project={project}
          chord={chord}
          start={clip?.startTick ?? 0}
          edit={edit}
          select={selectChord}
        />
      </div>
      {chord && (
        <div className="editor-stack">
          <p>
            Write the selected triad to a melodic clip to include those notes in playback and MIDI
            export.
          </p>
          <button
            type="button"
            disabled={
              !fits ||
              !intervals ||
              !!chord.extensions.length ||
              chord.inversion > 2 ||
              !track ||
              track.locked ||
              track.channel === 9
            }
            onClick={writeChord}
          >
            Write chord to clip
          </button>
          <button type="button" onClick={() => previewAt(chord.startTick)}>
            Preview from chord
          </button>
          {track?.channel === 9 ? (
            <p>Choose a melodic track to write chord notes.</p>
          ) : (
            !fits && <p>Select a non-repeating clip covering this chord from start to finish.</p>
          )}
          <p role="status">{status}</p>
        </div>
      )}
    </div>
  );
}
