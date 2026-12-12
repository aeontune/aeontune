import { useEffect, useRef, useState } from 'react';
import type { Project } from '../shared/project.js';
import { ArrangementEditor } from './arrangement-editor.js';
import { ChordEditor } from './chord-editor.js';
import { barPosition, editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { DrumSequencer, PianoRoll } from './note-editors.js';

const VIEWS = ['Arrangement', 'Piano roll', 'Drum sequencer', 'Chords'] as const;

export function ProjectEditor({
  project,
  edit,
  previewAt,
  undo,
  redo,
  status,
  busy,
}: {
  project: Project;
  edit: EditProject;
  previewAt: (tick: number) => void;
  undo?: () => void;
  redo?: () => void;
  status: string;
  busy: boolean;
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]>('Arrangement');
  const [trackId, setTrackId] = useState('');
  const [clipId, setClipId] = useState('');
  const chosenClip = project.clips.find(({ id }) => id === clipId);
  const track =
    project.tracks.find(({ id }) => id === (chosenClip?.trackId ?? trackId)) ?? project.tracks[0];
  const clips = project.clips
    .filter((clip) => clip.trackId === track?.id)
    .sort((a, b) => a.startTick - b.startTick);
  const clip = chosenClip ?? (clipId === '' ? clips[0] : undefined);
  const pattern = project.patterns.find(({ id }) => id === clip?.patternId);
  const shared =
    clip && project.clips.some((item) => item.id !== clip.id && item.patternId === clip.patternId);

  function selectClip(id: string) {
    const next = project.clips.find((item) => item.id === id);
    if (next) setTrackId(next.trackId);
    setClipId(id);
  }

  const pianoHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (view === 'Piano roll') pianoHeading.current?.focus();
  }, [view]);

  function openOrCreatePianoClip() {
    if (clips[0]) {
      pianoHeading.current?.focus();
      selectClip(clips[0].id);
      return;
    }
    if (!track || track.locked) return;
    const durationTicks = Math.min(project.ppq * 4, project.durationTicks);
    const pattern = { id: editorId('pattern'), lengthTicks: durationTicks, notes: [] };
    const next = {
      id: editorId('clip'),
      trackId: track.id,
      patternId: pattern.id,
      startTick: 0,
      durationTicks,
      repeat: false,
      transpose: 0,
    };
    if (edit({ type: 'add-clip', clip: next, pattern })) {
      pianoHeading.current?.focus();
      setClipId(next.id);
    }
  }

  return (
    <fieldset className="project-editor" disabled={busy}>
      <legend>Project editor</legend>
      <div className="editor-actions editor-toolbar">
        <div className="editor-actions" role="group" aria-label="Editor views">
          {VIEWS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={view === item}
              onClick={() => setView(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="editor-actions" role="group" aria-label="Project history">
          <button type="button" disabled={!undo} onClick={undo}>
            Undo
          </button>
          <button type="button" disabled={!redo} onClick={redo}>
            Redo
          </button>
        </div>
      </div>
      <div className="fields editor-selection">
        <label>
          Track
          <select
            value={track?.id ?? ''}
            onChange={(event) => {
              setTrackId(event.target.value);
              setClipId('');
            }}
          >
            {project.tracks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Clip
          <select
            value={clip?.id ?? ''}
            onChange={(event) => selectClip(event.target.value || 'none')}
          >
            <option value="">No clip selected</option>
            {clips.map((item) => (
              <option key={item.id} value={item.id}>
                {barPosition(item.startTick, project.ppq)} · {item.durationTicks} ticks
              </option>
            ))}
          </select>
        </label>
        {track && (
          <button
            type="button"
            onClick={() =>
              edit({
                type: 'set-track-lock',
                trackId: track.id,
                locked: !track.locked,
              })
            }
          >
            {track.locked ? 'Unlock track' : 'Lock track'}
          </button>
        )}
      </div>
      {clip && view !== 'Chords' && (
        <button className="editor-preview" type="button" onClick={() => previewAt(clip.startTick)}>
          Preview from clip
        </button>
      )}
      {shared && <p>This clip shares a pattern. Note edits affect only this clip.</p>}
      <p className="editor-status" role="status">
        {status}
      </p>
      {view === 'Arrangement' && (
        <ArrangementEditor
          project={project}
          clip={clip}
          trackId={track?.locked ? '' : (track?.id ?? '')}
          edit={edit}
          select={selectClip}
          openPiano={() => setView('Piano roll')}
        />
      )}
      {view === 'Piano roll' && (
        <div className="editor-stack">
          <h3 ref={pianoHeading} tabIndex={-1} className="editor-heading">
            Piano roll
          </h3>
          {clip && track && pattern ? (
            <PianoRoll
              key={clip.id}
              clip={clip}
              track={track}
              pattern={pattern}
              ppq={project.ppq}
              edit={edit}
            />
          ) : track && (clips.length > 0 || !track.locked) ? (
            <>
              <p>
                {clips.length > 0
                  ? 'Select a clip above to edit its notes.'
                  : `No clip on ${track.name} yet. Create a one-bar clip to start drawing notes.`}
              </p>
              <button type="button" onClick={openOrCreatePianoClip}>
                {clips.length > 0 ? 'Open first clip' : 'Create clip and open piano roll'}
              </button>
            </>
          ) : (
            <p>
              {track
                ? 'Unlock this track or select an unlocked track to create a clip.'
                : 'Add a track in Arrangement to create a clip.'}
            </p>
          )}
        </div>
      )}
      {view === 'Drum sequencer' &&
        (clip && track && pattern ? (
          <DrumSequencer
            key={clip.id}
            clip={clip}
            track={track}
            pattern={pattern}
            ppq={project.ppq}
            edit={edit}
          />
        ) : (
          <p>Place or select a clip in Arrangement to start editing notes.</p>
        ))}
      {view === 'Chords' && (
        <ChordEditor
          project={project}
          clip={clip}
          track={track}
          pattern={pattern}
          edit={edit}
          previewAt={previewAt}
        />
      )}
    </fieldset>
  );
}
