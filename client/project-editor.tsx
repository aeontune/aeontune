import { useRef, useState } from 'react';
import { ArrangementEditor } from './arrangement-editor.js';
import { trackEditor } from './track-controls.js';
import { PatternArranger } from './pattern-arranger.js';
import { ChordEditor } from './chord-editor.js';
import type { EditProject } from './editor-controls.js';
import { DrumSequencer, MonoSequencer, PianoRoll } from './note-editors.js';
import { StudioWorkspace } from './studio-workspace.js';
import type { TimelineAudio } from './playback.js';
import { patternBank } from '../shared/pattern-workflow.js';
import { WORKFLOWS } from '../shared/project.js';
import type { Pattern, Project, ProjectTrack } from '../shared/project.js';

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
  // The chosen pattern of each track in the pattern workflow
  const [choices, setChoices] = useState(new Map<string, string>());
  const workflow = project.workflow ?? 'timeline';
  const patterns = workflow === 'pattern';
  const selectedClip = project.clips.find(({ id }) => id === clipId);
  const track = patterns
    ? (project.tracks.find(({ id }) => id === trackId) ?? project.tracks[0])
    : project.tracks.find(({ id }) => id === (selectedClip?.trackId ?? trackId));
  const clip = patterns ? undefined : selectedClip;
  const pattern = patterns
    ? track && chosen(track.id)
    : project.patterns.find(({ id }) => id === clip?.patternId);
  const heading = useRef<HTMLHeadingElement>(null);

  function chosen(id: string): Pattern | undefined {
    const bank = patternBank(project, id);
    return bank.find((item) => item.id === choices.get(id)) ?? bank[0];
  }

  function choose(id: string, patternId?: string) {
    setTrackId(id);
    setClipId(undefined);
    if (patternId !== undefined) setChoices((previous) => new Map(previous).set(id, patternId));
  }

  function select(id?: string, destination?: string) {
    setTrackId(destination ?? project.clips.find((item) => item.id === id)?.trackId ?? '');
    setClipId(id);
  }

  function openNotes(id: string | undefined, destination: ProjectTrack) {
    select(id, destination.id);
    requestAnimationFrame(() => heading.current?.focus());
  }

  // Chord events have a place on the timeline, so patterns use the piano roll instead.
  const trackType = track && trackEditor(track);
  const editor = patterns && trackType === 'chords' ? 'piano' : trackType;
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
        <fieldset className="workflow-switch">
          <legend>Workflow</legend>
          {WORKFLOWS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="workflow"
                checked={workflow === value}
                onChange={() => edit({ type: 'set-workflow', workflow: value })}
              />
              {value === 'pattern' ? 'Patterns' : 'Timeline'}
            </label>
          ))}
        </fieldset>
      </div>
      <StudioWorkspace
        timeline={
          <>
            {patterns ? (
              <PatternArranger
                audio={audio}
                project={project}
                loopBars={loopBars}
                setLoopBars={setLoopBars}
                playhead={playhead}
                track={track}
                selected={chosen}
                select={choose}
                edit={edit}
              />
            ) : (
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
            )}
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
                  ) : pattern ? (
                    <Editor
                      key={clip?.id ?? pattern.id}
                      target={clip ? { clipId: clip.id } : { patternId: pattern.id }}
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
