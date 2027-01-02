import { Activity, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrangementEditor } from './arrangement-editor.js';
import { trackColor, trackEditor } from './track-controls.js';
import {
  newPattern,
  PatternBar,
  PreviewButton,
  randomBar,
  SaveWavButton,
} from './pattern-banks.js';
import { ChordEditor } from './chord-editor.js';
import type { EditProject } from './editor-controls.js';
import { DrumGrid, MonoSequencer, PianoRoll } from './note-editors.js';
import { LyricsField } from './lyrics-field.js';
import { StudioWorkspace } from './studio-workspace.js';
import type { TimelineAudio } from './playback.js';
import { patternCells } from '../shared/pattern-workflow.js';
import { AcidEditor } from './acid-editor.js';
import { Icon } from './icons.js';
import { barsLabel, randomNotesEdit, wholeBars } from './random-notes.js';
import type { AiEditing } from './ai-panel.js';
import { AssistantSidebar } from './assistant/assistant-sidebar.js';
import type { AssistantState } from './assistant/assistant-sidebar.js';
import { DrumEditor } from './drum-editor.js';
import type { Pattern, Project, ProjectTrack } from '../shared/project.js';
import { loopName, patternLoop, SAMPLER_ID, trackLoops } from '../shared/sampler.js';
import { Dropdown } from './dropdown.js';
import { AudioEditor } from './audio-track/audio-editor.js';
import { LyricsPanel } from './song-lyrics/lyrics-panel.js';
import { useSongLyrics } from './song-lyrics/use-song-lyrics.js';

export function ProjectEditor({
  audio,
  ai,
  assistant,
  project,
  loopBars,
  setLoopBars,
  playhead,
  edit,
  status,
  busy,
}: {
  audio: TimelineAudio;
  /** Missing where the server offers no AI edits */
  ai?: AiEditing;
  /** The sidebar for prompts, which is there with or without AI edits */
  assistant: AssistantState;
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
  const lyrics = useSongLyrics(project, edit, audio);
  // The last selected bar of each track in the pattern workflow
  const [bars, setBars] = useState(new Map<string, number>());
  const selectedClip = project.clips.find(({ id }) => id === clipId);
  const track =
    project.tracks.find(({ id }) => id === (selectedClip?.trackId ?? trackId)) ??
    project.tracks.find(({ workflow }) => workflow === 'pattern') ??
    project.tracks[0];
  // An audio track has recordings in place of notes, so it has none of the note editors.
  const recordings = track?.kind === 'audio';
  const patterns = !recordings && track?.workflow === 'pattern';
  const clip = patterns ? undefined : selectedClip;
  const column = patterns ? selectedBar(track.id) : 0;
  // An empty bar shows an empty pattern. Its first note adds the pattern to the song.
  const draft = useMemo(
    () => track && { ...newPattern(project, track), id: 'draft' },
    [project, track],
  );
  const pattern = patterns
    ? (patternAt(track.id, column) ?? draft)
    : project.patterns.find(({ id }) => id === clip?.patternId);
  // Drums and mono lines open as steps. The grid is for notes between them.
  const [freeNotes, setFreeNotes] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  function patternAt(id: string, column: number): Pattern | undefined {
    const patternId = patternCells(project, id)[column]?.patternId;
    return project.patterns.find((item) => item.id === patternId);
  }

  /** The bar inside its pattern that the selected bar of the timeline plays */
  function patternBar(id: string, { lengthTicks }: Pattern) {
    const start = patternCells(project, id)[column]?.start ?? column;
    return (column - start) % Math.ceil(lengthTicks / (project.ppq * 4));
  }

  function selectedBar(id: string) {
    const cells = patternCells(project, id);
    const column = bars.get(id) ?? Math.max(0, cells.findIndex(Boolean));
    return Math.min(column, cells.length - 1);
  }

  function choose(id: string, column = selectedBar(id)) {
    setTrackId(id);
    setClipId(undefined);
    setBars((previous) => new Map(previous).set(id, column));
    if (!audio.previewing) return;
    const workflow = project.tracks.find((item) => item.id === id)?.workflow;
    const next = workflow === 'pattern' ? patternAt(id, column) : undefined;
    audio.preview(next && { trackId: id, patternId: next.id });
  }

  /** Notes on an empty bar make a new pattern there. */
  const editNotes: EditProject = (change) => {
    if (!track || !patterns || change.type !== 'edit-notes' || change.patternId !== 'draft')
      return edit(change);
    const added = newPattern(project, track);
    const notes = change.changes.flatMap((item) =>
      item.type === 'add'
        ? [{ ...item.fields, id: item.id, origin: 'user' as const, locked: false }]
        : [],
    );
    return edit({
      type: 'place-pattern',
      trackId: track.id,
      startTick: column * project.ppq * 4,
      patternId: added.id,
      pattern: { ...added, notes },
    });
  };

  /** Give the selected empty bar a pattern without notes, for a recording into it. */
  function addPattern() {
    if (!track) return undefined;
    const added = newPattern(project, track);
    const placed = edit({
      type: 'place-pattern',
      trackId: track.id,
      startTick: column * project.ppq * 4,
      patternId: added.id,
      pattern: added,
    });
    return placed && { project: placed, patternId: added.id };
  }

  function playedTick() {
    const recorded = pattern && audio.recordedTick(pattern.id);
    if (recorded !== undefined) return recorded;
    const tick = audio.position();
    if (tick === undefined || !track || !pattern) return undefined;
    if (audio.previewing) return tick % pattern.lengthTicks;
    const played = project.clips.find(
      (item) =>
        item.trackId === track.id &&
        item.patternId === pattern.id &&
        tick >= item.startTick &&
        tick < item.startTick + item.durationTicks,
    );
    if (!played) return undefined;
    const offset = tick - played.startTick;
    return played.repeat || offset < pattern.lengthTicks ? offset % pattern.lengthTicks : undefined;
  }

  function hear(on: boolean) {
    audio.preview(
      on && track && pattern ? { trackId: track.id, patternId: pattern.id } : undefined,
    );
  }

  function saveWav() {
    if (track && pattern) audio.saveWav({ trackId: track.id, patternId: pattern.id });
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
  // Random notes go to the selected clip, or to the loop where the track has no clip selected.
  // A bar of the pattern workflow and the step editors have dice of their own.
  const barTicks = project.ppq * 4;
  const randomBars =
    track &&
    !patterns &&
    !recordings &&
    track.presetId !== SAMPLER_ID &&
    (editor === 'piano' || editor === 'chords')
      ? wholeBars(
          project,
          clip ?? {
            startTick: (loopBars.start - 1) * barTicks,
            durationTicks: (loopBars.end - loopBars.start + 1) * barTicks,
          },
        )
      : undefined;
  const randomLabel =
    randomBars &&
    `Random notes for ${clip ? 'this clip' : 'the loop'}, ${barsLabel(project, randomBars)}`;

  /** Replace the generated notes of the bars. Notes that the user wrote or locked stay. */
  function writeRandom() {
    if (!track || !randomBars) return;
    const next = edit(randomNotesEdit(project, track, randomBars));
    if (!next) return;
    const written = next.clips.find(
      (item) => item.trackId === track.id && item.startTick === randomBars.startTick,
    );
    setTrackId(track.id);
    setClipId(written?.id);
    if (audio.previewing)
      audio.preview(written && { trackId: track.id, patternId: written.patternId });
  }
  const Editor = editor === 'drums' ? DrumGrid : editor === 'mono' ? MonoSequencer : PianoRoll;
  const editorKey = clip?.id ?? `${track?.id}-${column}`;
  const noteProps = (pattern: Pattern) => ({
    target: clip ? { clipId: clip.id } : { patternId: pattern.id },
    track,
    pattern,
    ppq: project.ppq,
    edit: editNotes,
    audition: (pitch: number) => audio.audition(track, pitch, patternLoop(track, pattern)),
  });
  const stepProps = (pattern: Pattern) => ({
    ...noteProps(pattern),
    playing: audio.playing,
    playedTick,
    bar: patterns ? patternBar(track.id, pattern) : 0,
  });
  return (
    <fieldset className="project-editor" disabled={busy}>
      <legend>Project editor</legend>
      <StudioWorkspace
        timeline={
          <>
            {audio.patternPlay}
            {/* The arrangement keeps its zoom and its open lanes while patterns are played live. */}
            <Activity mode={audio.patternPlay ? 'hidden' : 'visible'}>
              <ArrangementEditor
                audio={audio}
                lyrics={lyrics}
                project={project}
                loopBars={loopBars}
                setLoopBars={setLoopBars}
                playhead={playhead}
                selectedBar={patterns ? column : undefined}
                selectBar={choose}
                activeTrack={track?.id}
                clip={clip}
                edit={edit}
                select={select}
                openNotes={openNotes}
              />
            </Activity>
            <p className="editor-status" role="status">
              {status}
            </p>
          </>
        }
        panels={{
          ...(project.tracks.length > 0 && {
            ...(!audio.patternPlay && { rack: { title: 'Instruments', content: audio.rack } }),
            mixer: { title: 'Mixer', content: audio.mixer },
          }),
          ...(track &&
            !audio.patternPlay && {
              editor: {
                title: 'Note editor',
                content: (
                  <div
                    className="editor-stack"
                    style={{ '--track-color': trackColor(project, track) } as CSSProperties}
                  >
                    <div className="editor-bar">
                      <Dropdown
                        label="Track to edit"
                        value={track.id}
                        options={project.tracks.map(({ id, name }) => ({ value: id, label: name }))}
                        onChange={choose}
                      />
                      {recordings ? null : patterns ? (
                        <PatternBar
                          project={project}
                          track={track}
                          column={column}
                          previewing={audio.previewing}
                          preview={hear}
                          saving={audio.savingWav}
                          save={saveWav}
                          select={choose}
                          edit={edit}
                        />
                      ) : (
                        pattern && (
                          <>
                            <PreviewButton on={audio.previewing} preview={hear} />
                            <SaveWavButton
                              track={track}
                              disabled={!pattern.notes.length || audio.savingWav}
                              save={saveWav}
                            />
                          </>
                        )
                      )}
                      {!recordings &&
                        pattern &&
                        audio.patternRec(
                          track,
                          pattern.id === 'draft' ? undefined : pattern,
                          addPattern,
                        )}
                      {pattern && pattern.id !== 'draft' && !!track.moreLoops?.length && (
                        <Dropdown<string>
                          label="Loop of the pattern"
                          title="The loop that this pattern plays. A pattern that you have not changed takes the notes of the new one."
                          value={patternLoop(track, pattern)}
                          disabled={track.locked || pattern.notes.some(({ locked }) => locked)}
                          options={[...trackLoops(track)].map(([id, loop], place) => ({
                            value: id,
                            label: `${place + 1}. ${loopName(loop, project.audio)}`,
                          }))}
                          onChange={(loopId) =>
                            edit({
                              type: 'set-pattern-loop',
                              ...(clip ? { clipId: clip.id } : { patternId: pattern.id }),
                              ...(loopId && { loopId }),
                            })
                          }
                        />
                      )}
                      {randomLabel && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={randomLabel}
                          title={randomLabel}
                          disabled={track.locked}
                          onClick={writeRandom}
                        >
                          <Icon name="random" />
                        </button>
                      )}
                      <h3 ref={heading} tabIndex={-1} className="editor-heading">
                        {recordings
                          ? 'Audio clips'
                          : editor === 'drums'
                            ? 'Drum sequencer'
                            : editor === 'mono'
                              ? track.presetId === 'acid'
                                ? 'Hiisi sequencer'
                                : 'Mono sequencer'
                              : editor === 'chords'
                                ? 'Chords'
                                : track.presetId === SAMPLER_ID
                                  ? 'Slices'
                                  : 'Piano roll'}
                      </h3>
                      {!recordings && (editor === 'drums' || editor === 'mono') && pattern && (
                        <button
                          type="button"
                          aria-pressed={freeNotes}
                          title="Move and resize notes freely on a grid"
                          onClick={() => setFreeNotes(!freeNotes)}
                        >
                          Note grid
                        </button>
                      )}
                    </div>
                    {pattern && !recordings && editor !== 'drums' && editor !== 'chords' && (
                      <LyricsField
                        key={`words-${editorKey}`}
                        track={track}
                        pattern={pattern}
                        target={noteProps(pattern).target}
                        edit={editNotes}
                      />
                    )}
                    {recordings ? (
                      <AudioEditor
                        project={project}
                        track={track}
                        audio={audio.audioTracks}
                        edit={edit}
                      />
                    ) : editor === 'chords' ? (
                      <ChordEditor
                        project={project}
                        clip={clip}
                        track={track}
                        pattern={pattern}
                        edit={edit}
                      />
                    ) : pattern && editor === 'drums' && !freeNotes ? (
                      <DrumEditor key={editorKey} {...stepProps(pattern)} />
                    ) : pattern && editor === 'mono' && !freeNotes ? (
                      <AcidEditor
                        key={editorKey}
                        {...stepProps(pattern)}
                        random={() => randomBar(project, track)}
                      />
                    ) : pattern ? (
                      <Editor key={editorKey} {...noteProps(pattern)} />
                    ) : (
                      <p>Select a clip of this track on the timeline to edit its notes.</p>
                    )}
                  </div>
                ),
              },
            }),
          ...(!audio.patternPlay && {
            lyrics: {
              title: 'Lyrics',
              content: <LyricsPanel project={project} lyrics={lyrics} audio={audio} edit={edit} />,
            },
          }),
        }}
      />
      <AssistantSidebar
        assistant={assistant}
        ai={ai}
        audio={audio}
        projectTitle={project.title}
        track={track}
        loopBars={loopBars}
        setLoopBars={setLoopBars}
      />
    </fieldset>
  );
}
