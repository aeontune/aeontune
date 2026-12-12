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
  const [chordId, setChordId] = useState('');
  const [status, setStatus] = useState('');
  const chord = project.harmony.find(({ id }) => id === chordId);
  const progression = [...project.harmony].sort((a, b) => a.startTick - b.startTick);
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
      <label>
        Chord progression
        <select
          value={chord?.id ?? ''}
          onChange={(event) => {
            setChordId(event.target.value);
            setStatus('');
          }}
        >
          <option value="">New chord</option>
          {progression.map((event) => (
            <option key={event.id} value={event.id}>
              {barPosition(event.startTick, project.ppq)} · {PITCH_NAMES[event.root]}{' '}
              {event.quality}
            </option>
          ))}
        </select>
      </label>
      <div className="editor-panel">
        <ChordForm
          key={`${chord?.id ?? 'new'}-${project.revisionId}-${clip?.id ?? ''}`}
          project={project}
          chord={chord}
          start={clip?.startTick ?? 0}
          edit={edit}
          select={setChordId}
        />
      </div>
      {chord && (
        <div className="editor-stack">
          <p>
            Chord events describe the progression. Add the selected triad to the chosen clip to hear
            it and include it in MIDI export.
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
          {!fits && <p>Select a non-repeating clip covering this chord from start to finish.</p>}
          <p role="status">{status}</p>
        </div>
      )}
    </div>
  );
}
