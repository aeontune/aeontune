import { useEffect, useRef, useState } from 'react';
import { ArrangementEditor } from './arrangement-editor.js';
import { ChordEditor } from './chord-editor.js';
import { barPosition, editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { DrumSequencer, MonoSequencer, PianoRoll } from './note-editors.js';
import type { TimelineAudio } from './playback.js';
import type { Kit } from './drum-kit.js';
import type { PatternType, Project, ProjectTrack } from '../shared/project.js';

const VIEWS = ['Arrangement', 'Piano roll', 'Drum sequencer', 'Mono sequencer', 'Chords'] as const;
function noteViewFor(track?: ProjectTrack, type?: PatternType) {
  return track?.channel === 9
    ? 'Drum sequencer'
    : type === 'mono'
      ? 'Mono sequencer'
      : 'Piano roll';
}

export function ProjectEditor({
  audio,
  kit,
  project,
  loopBars,
  setLoopBars,
  playhead,
  edit,
  previewAt,
  undo,
  redo,
  status,
  busy,
}: {
  audio: TimelineAudio;
  kit: Kit;
  project: Project;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  playhead: number;
  edit: EditProject;
  previewAt: (tick: number) => void;
  undo?: () => void;
  redo?: () => void;
  status: string;
  busy: boolean;
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]>('Arrangement');
  const [trackId, setTrackId] = useState('');
  const [clipId, setClipId] = useState<string | null>();
  const chosenClip = project.clips.find(({ id }) => id === clipId);
  const track =
    project.tracks.find(({ id }) => id === (chosenClip?.trackId ?? trackId)) ?? project.tracks[0];
  const clips = project.clips
    .filter((clip) => clip.trackId === track?.id)
    .sort((a, b) => a.startTick - b.startTick);
  const clip = chosenClip ?? (clipId === null ? undefined : clips[0]);
  const pattern = project.patterns.find(({ id }) => id === clip?.patternId);
  const shared =
    clip && project.clips.some((item) => item.id !== clip.id && item.patternId === clip.patternId);
  const noteView = view !== 'Arrangement' && view !== 'Chords';
  const drumTrack =
    project.tracks.find(({ channel, locked }) => channel === 9 && !locked) ??
    project.tracks.find(({ channel }) => channel === 9);
  const editorHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (view !== 'Arrangement') editorHeading.current?.focus();
  }, [view]);

  function selectTrack(id: string) {
    setTrackId(id);
    setClipId(undefined);
  }

  function selectClip(id: string | null, destination?: string) {
    const nextTrackId = destination ?? project.clips.find((item) => item.id === id)?.trackId;
    if (nextTrackId) setTrackId(nextTrackId);
    setClipId(id);
  }

  function openNotes(id: string, destination: ProjectTrack, type?: PatternType) {
    selectClip(id, destination.id);
    setView(noteViewFor(destination, type));
    requestAnimationFrame(() => editorHeading.current?.focus());
  }

  function openOrCreateClip() {
    if (clips[0]) {
      editorHeading.current?.focus();
      selectClip(clips[0].id);
      return;
    }
    if (!track || track.locked) return;
    const durationTicks = Math.min(project.ppq * 4, project.durationTicks);
    const type = track.channel === 9 ? 'drums' : view === 'Mono sequencer' ? 'mono' : 'piano';
    const pattern = {
      id: editorId('pattern'),
      lengthTicks: durationTicks,
      notes: [],
      type,
    } as const;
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
      editorHeading.current?.focus();
      selectClip(next.id, next.trackId);
    }
  }

  function renderNoteEditor() {
    if (view === 'Drum sequencer' && track?.channel !== 9) {
      return (
        <>
          <p>Choose a track on MIDI channel 10 to program drum steps.</p>
          <button
            type="button"
            onClick={() => {
              if (drumTrack) selectTrack(drumTrack.id);
              else setView('Arrangement');
            }}
          >
            {drumTrack ? `Select ${drumTrack.name}` : 'Go to Arrangement to add a drum track'}
          </button>
        </>
      );
    }
    if (clip && track && pattern) {
      if (view === 'Mono sequencer' && track.channel === 9)
        return <p>Select a melodic track for the mono sequencer.</p>;
      const Editor =
        view === 'Drum sequencer'
          ? DrumSequencer
          : view === 'Mono sequencer'
            ? MonoSequencer
            : PianoRoll;
      return (
        <Editor
          kit={
            track.presetId === 'tr-808' ? 'TR-808' : track.presetId === 'tr-909' ? 'TR-909' : kit
          }
          key={clip.id}
          clip={clip}
          track={track}
          pattern={pattern}
          ppq={project.ppq}
          edit={edit}
        />
      );
    }
    if (!track || (!clips.length && track.locked)) {
      return (
        <p>
          {track
            ? 'Unlock this track or choose an unlocked track to create a clip.'
            : 'Add a track in Arrangement to create a clip.'}
        </p>
      );
    }
    return (
      <>
        <p>
          {clips.length > 0
            ? 'Select a clip above to edit its notes.'
            : `No clip on ${track.name} yet. Create a one-bar clip to start editing.`}
        </p>
        <button type="button" onClick={openOrCreateClip}>
          {clips.length > 0
            ? 'Open first clip'
            : view === 'Drum sequencer'
              ? 'Create drum pattern'
              : view === 'Mono sequencer'
                ? 'Create mono pattern'
                : 'Create piano pattern'}
        </button>
      </>
    );
  }

  return (
    <fieldset className="project-editor" disabled={busy}>
      <legend>Project editor</legend>
      <ArrangementEditor
        audio={audio}
        loopBars={loopBars}
        setLoopBars={setLoopBars}
        playhead={playhead}
        project={project}
        clip={clip}
        edit={edit}
        select={selectClip}
        openNotes={openNotes}
      />
      {audio.mixer}
      <div className="editor-context">
        <div className="editor-views" role="group" aria-label="Editor views">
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
        <div className="editor-selection">
          <label>
            Track
            <select
              value={track?.id ?? ''}
              disabled={!project.tracks.length}
              onChange={(event) => selectTrack(event.target.value)}
            >
              {!project.tracks.length && <option value="">No tracks</option>}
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
              disabled={!clips.length}
              onChange={(event) => selectClip(event.target.value || null)}
            >
              <option value="">No clip selected</option>
              {clips.map((item) => (
                <option key={item.id} value={item.id}>
                  {barPosition(item.startTick, project.ppq)} ·{' '}
                  {Number((item.durationTicks / project.ppq).toFixed(2))} beats
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="editor-actions editor-tools">
        <div className="editor-actions" role="group" aria-label="Project history">
          <button type="button" disabled={!undo} onClick={undo}>
            Undo
          </button>
          <button type="button" disabled={!redo} onClick={redo}>
            Redo
          </button>
        </div>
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
        {clip && view !== 'Chords' && (
          <button type="button" onClick={() => previewAt(clip.startTick)}>
            Preview from clip
          </button>
        )}
      </div>
      {shared && <p>This clip shares a pattern. Note edits affect only this clip.</p>}
      <p className="editor-status" role="status">
        {status}
      </p>
      {noteView && (
        <div className="editor-stack">
          <h3 ref={editorHeading} tabIndex={-1} className="editor-heading">
            {view}
          </h3>
          {renderNoteEditor()}
        </div>
      )}
      {view === 'Chords' && (
        <div className="editor-stack">
          <h3 ref={editorHeading} tabIndex={-1} className="editor-heading">
            Chords
          </h3>
          <ChordEditor
            project={project}
            clip={clip}
            track={track}
            pattern={pattern}
            edit={edit}
            previewAt={previewAt}
          />
        </div>
      )}
    </fieldset>
  );
}
