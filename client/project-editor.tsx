import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrangementEditor } from './arrangement-editor.js';
import { trackColor, trackEditor } from './track-controls.js';
import { PatternBank, PreviewButton } from './pattern-banks.js';
import { ChordEditor } from './chord-editor.js';
import type { EditProject } from './editor-controls.js';
import { DrumSequencer, MonoSequencer, PianoRoll } from './note-editors.js';
import { StudioWorkspace } from './studio-workspace.js';
import type { TimelineAudio } from './playback.js';
import { patternBank } from '../shared/pattern-workflow.js';
import type { Pattern, Project, ProjectTrack } from '../shared/project.js';

export function ProjectEditor({
  audio,
  project,
  loopBars,
  setLoopBars,
  playhead,
  edit,
  status,
  busy,
}: {
  audio: TimelineAudio;
  project: Project;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  playhead: number;
  edit: EditProject;
  status: string;
  busy: boolean;
}) {
  const [trackId, setTrackId] = useState('');
  const [clipId, setClipId] = useState<string>();
  // The chosen pattern of each track in the pattern workflow
  const [choices, setChoices] = useState(new Map<string, string>());
  const selectedClip = project.clips.find(({ id }) => id === clipId);
  const track =
    project.tracks.find(({ id }) => id === (selectedClip?.trackId ?? trackId)) ??
    project.tracks.find(({ workflow }) => workflow === 'pattern') ??
    project.tracks[0];
  const patterns = track?.workflow === 'pattern';
  const clip = patterns ? undefined : selectedClip;
  const pattern = patterns
    ? chosen(track.id)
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
    const next = patternId ?? chosen(id)?.id;
    const workflow = project.tracks.find((item) => item.id === id)?.workflow;
    if (audio.previewing)
      audio.preview(
        next !== undefined && workflow === 'pattern' ? { trackId: id, patternId: next } : undefined,
      );
  }

  function hear(on: boolean) {
    audio.preview(
      on && track && pattern ? { trackId: track.id, patternId: pattern.id } : undefined,
    );
  }

  function select(id?: string, destination?: string) {
    if (audio.previewing) audio.preview(undefined);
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
      <StudioWorkspace
        timeline={
          <>
            <ArrangementEditor
              audio={audio}
              project={project}
              loopBars={loopBars}
              setLoopBars={setLoopBars}
              playhead={playhead}
              bankPattern={chosen}
              selectPattern={choose}
              activeTrack={track?.id}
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
                <div
                  className="editor-stack"
                  style={{ '--track-color': trackColor(project, track) } as CSSProperties}
                >
                  <div className="editor-bar">
                    <select
                      aria-label="Track to edit"
                      value={track.id}
                      onChange={(event) => choose(event.target.value)}
                    >
                      {project.tracks.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                    {patterns ? (
                      <PatternBank
                        project={project}
                        track={track}
                        pattern={pattern}
                        select={choose}
                        previewing={audio.previewing}
                        preview={hear}
                        edit={edit}
                      />
                    ) : (
                      pattern && <PreviewButton on={audio.previewing} preview={hear} />
                    )}
                    <h3 ref={heading} tabIndex={-1} className="editor-heading">
                      {editor === 'drums'
                        ? 'Drum sequencer'
                        : editor === 'mono'
                          ? 'Mono sequencer'
                          : editor === 'chords'
                            ? 'Chords'
                            : 'Piano roll'}
                    </h3>
                  </div>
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
                    <p>
                      {patterns
                        ? 'Add a pattern to this track to enter notes.'
                        : 'Select a clip of this track on the timeline to edit its notes.'}
                    </p>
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
