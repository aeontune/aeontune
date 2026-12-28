import { useRef, useState } from 'react';
import { ArrangementEditor, trackEditor } from './arrangement-editor.js';
import { ChordEditor } from './chord-editor.js';
import type { EditProject } from './editor-controls.js';
import { DrumSequencer, MonoSequencer, PianoRoll } from './note-editors.js';
import { StudioWorkspace } from './studio-workspace.js';
import type { TimelineAudio } from './playback.js';
import type { Project, ProjectTrack } from '../shared/project.js';

export function ProjectEditor({
  audio,
  project,
  loopBars,
  setLoopBars,
  playhead,
  edit,
  undo,
  redo,
  status,
  busy,
}: {
  audio: TimelineAudio;
  project: Project;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  playhead: number;
  edit: EditProject;
  undo?: () => void;
  redo?: () => void;
  status: string;
  busy: boolean;
}) {
  const [trackId, setTrackId] = useState('');
  const [clipId, setClipId] = useState<string>();
  const selectedClip = project.clips.find(({ id }) => id === clipId);
  const track = project.tracks.find(({ id }) => id === (selectedClip?.trackId ?? trackId));
  const clip = selectedClip;
  const pattern = project.patterns.find(({ id }) => id === clip?.patternId);
  const heading = useRef<HTMLHeadingElement>(null);

  function select(id?: string, destination?: string) {
    setTrackId(destination ?? project.clips.find((item) => item.id === id)?.trackId ?? '');
    setClipId(id);
  }

  function openNotes(id: string | undefined, destination: ProjectTrack) {
    select(id, destination.id);
    requestAnimationFrame(() => heading.current?.focus());
  }

  const editor = track && trackEditor(track);
  const Editor = editor === 'drums' ? DrumSequencer : editor === 'mono' ? MonoSequencer : PianoRoll;
  return (
    <fieldset className="project-editor" disabled={busy}>
      <legend>Project editor</legend>
      <div className="editor-actions editor-tools" role="group" aria-label="Project history">
        <button type="button" disabled={!undo} onClick={undo}>
          Undo
        </button>
        <button type="button" disabled={!redo} onClick={redo}>
          Redo
        </button>
      </div>
      <StudioWorkspace
        timeline={
          <>
            <ArrangementEditor
              audio={audio}
              project={project}
              loopBars={loopBars}
              setLoopBars={setLoopBars}
              playhead={playhead}
              clip={clip}
              edit={edit}
              select={select}
              openNotes={openNotes}
            />
            <p className="editor-status" role="status">
              {status}
            </p>
          </>
        }
        panels={{
          ...(project.tracks.length > 0 && { mixer: { title: 'Mixer', content: audio.mixer } }),
          ...(track && {
            editor: {
              title: 'Note editor',
              content: (
                <div className="editor-stack">
                  <h3 ref={heading} tabIndex={-1} className="editor-heading">
                    {track.name} ·{' '}
                    {editor === 'drums'
                      ? 'Drum sequencer'
                      : editor === 'mono'
                        ? 'Mono sequencer'
                        : editor === 'chords'
                          ? 'Chords'
                          : 'Piano roll'}
                  </h3>
                  {editor === 'chords' ? (
                    <ChordEditor
                      project={project}
                      clip={clip}
                      track={track}
                      pattern={pattern}
                      edit={edit}
                    />
                  ) : clip && pattern ? (
                    <Editor
                      key={clip.id}
                      clip={clip}
                      track={track}
                      pattern={pattern}
                      ppq={project.ppq}
                      edit={edit}
                      audition={(pitch: number) => audio.audition(track, pitch)}
                    />
                  ) : (
                    <p>Add a pattern to this track to enter notes.</p>
                  )}
                </div>
              ),
            },
          }),
        }}
      />
    </fieldset>
  );
}
