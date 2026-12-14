import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, FormEvent, PointerEvent } from 'react';
import type { Clip, Pattern, PatternType, Project, ProjectTrack } from '../shared/project.js';
import { barPosition, editorId, readNumber } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { defaultPreset, presets } from './instruments.js';
import type { TimelineAudio } from './playback.js';
import { TimingFields, useEditorTiming } from './editor-timing.js';

const BAR_WIDTH = 64;
const OVERSCAN = 4;
const VISIBLE_CLIP_LIMIT = 64;

function layout<T extends { startTick: number; durationTicks: number }>(
  items: readonly T[],
  from: number,
  size: number,
) {
  const lines: { end: number; items: { item: T; style: { left: string; width: string } }[] }[] = [];
  for (const item of [...items]
    .sort((a, b) => a.startTick - b.startTick)
    .slice(0, VISIBLE_CLIP_LIMIT)) {
    const left = Math.max(item.startTick, from);
    const end = Math.min(item.startTick + item.durationTicks, from + size);
    const style = {
      left: `${((left - from) / size) * 100}%`,
      width: `${((end - left) / size) * 100}%`,
    };
    const previous = lines.find((line) => line.end <= left);
    if (previous) {
      previous.end = end;
      previous.items.push({ item, style });
    } else {
      lines.push({ end, items: [{ item, style }] });
    }
  }
  return lines;
}

function compatible(project: Project, pattern: Pattern, track: ProjectTrack) {
  const sources = project.clips.filter((clip) => clip.patternId === pattern.id);
  return pattern.type
    ? (pattern.type === 'drums') === (track.channel === 9)
    : !sources.length ||
        sources.some(
          (clip) =>
            (project.tracks.find(({ id }) => id === clip.trackId)?.channel === 9) ===
            (track.channel === 9),
        );
}

const clipDragType = 'application/x-aeontune-clip';

interface LoopControls {
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  playhead: number;
}
function Timeline({
  audio,
  loopBars,
  setLoopBars,
  playhead,
  project,
  clipId,
  select,
  edit,
  openNotes,
}: {
  audio: TimelineAudio;
  project: Project;
  clipId: string | undefined;
  select: (clipId: string, trackId?: string) => void;
  edit: EditProject;
  openNotes: (clipId: string, track: ProjectTrack, type?: PatternType) => void;
} & LoopControls) {
  const [slot, setSlot] = useState<{ trackId: string; tick: number }>();
  const patternSelect = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (slot) patternSelect.current?.focus();
  }, [slot]);
  const [dropTarget, setDropTarget] = useState<string>();
  const [addingTrack, setAddingTrack] = useState(false);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [viewport, setViewport] = useState({ start: 0, end: 24 });
  const region = useRef<HTMLDivElement>(null);
  const bar = project.ppq * 4;
  const barCount = Math.ceil(project.durationTicks / bar);
  useEffect(() => {
    const element = region.current;
    if (!element) return;
    function update() {
      if (!element) return;
      const start = Math.max(0, Math.floor(element.scrollLeft / BAR_WIDTH) - OVERSCAN);
      const end = Math.ceil((element.scrollLeft + element.clientWidth) / BAR_WIDTH) + OVERSCAN;
      setViewport((current) =>
        current.start === start && current.end === end ? current : { start, end },
      );
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, []);
  const columns = Array.from(
    { length: Math.max(0, Math.min(barCount, viewport.end) - viewport.start) },
    (_, index) => index + viewport.start,
  );
  const groups = [
    { label: 'Drums', tracks: project.tracks.filter(({ channel }) => channel === 9) },
    { label: 'Instruments', tracks: project.tracks.filter(({ channel }) => channel !== 9) },
  ];
  const lanes = useMemo(() => {
    const clips = new Map(project.tracks.map(({ id }) => [id, [] as Clip[]]));
    for (const clip of project.clips) clips.get(clip.trackId)?.push(clip);
    return clips;
  }, [project.tracks, project.clips]);
  const patternIndexes = new Map(
    project.patterns.map(({ id, notes }, index) => [
      id,
      { number: index + 1, notes: notes.length },
    ]),
  );
  const inView = ({ startTick, durationTicks }: { startTick: number; durationTicks: number }) =>
    startTick < viewport.end * bar && startTick + durationTicks > viewport.start * bar;
  const widthTicks = barCount * bar;
  const sections = layout(project.sections.filter(inView), 0, widthTicks);
  function openAutomation(id: string) {
    setExpanded((previous) => new Set(previous).add(id));
  }
  function toggleAutomation(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function moveLoopBoundary(event: PointerEvent<HTMLSpanElement>, edge: 'start' | 'end') {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const ruler = event.currentTarget.closest('.lane-ruler')?.getBoundingClientRect();
    if (!ruler) return;
    const offset = (event.clientX - ruler.left) / BAR_WIDTH;
    const bar = edge === 'start' ? Math.floor(offset) + 1 : Math.ceil(offset);
    const next =
      edge === 'start'
        ? { ...loopBars, start: Math.max(1, Math.min(loopBars.end, bar)) }
        : { ...loopBars, end: Math.max(loopBars.start, Math.min(barCount, bar)) };
    if (next.start !== loopBars.start || next.end !== loopBars.end) setLoopBars(next);
  }
  const destination = slot && project.tracks.find(({ id }) => id === slot.trackId);
  function place(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!slot || !destination || destination.locked) return;
    const { tick } = slot;
    const form = new FormData(event.currentTarget);
    const previous = project.patterns.find(({ id }) => id === form.get('pattern'));
    if (previous && !compatible(project, previous, destination)) return;
    const type: PatternType =
      destination.channel === 9 ? 'drums' : form.get('type') === 'mono' ? 'mono' : 'piano';
    const durationTicks = Math.min(previous?.lengthTicks ?? bar, project.durationTicks - tick);
    const pattern: Pattern = previous ?? {
      id: editorId('pattern'),
      lengthTicks: durationTicks,
      notes: [],
      type,
    };
    const clip: Clip = {
      id: editorId('clip'),
      trackId: destination.id,
      patternId: pattern.id,
      startTick: tick,
      durationTicks,
      repeat: false,
      transpose: 0,
    };
    if (edit({ type: 'add-clip', clip, pattern: previous ? undefined : pattern })) {
      setSlot(undefined);
      openNotes(clip.id, destination, pattern.type);
    }
  }
  function drop(event: DragEvent<HTMLDivElement>, track: ProjectTrack) {
    event.preventDefault();
    setDropTarget(undefined);
    const clip = project.clips.find(({ id }) => id === event.dataTransfer.getData(clipDragType));
    const pattern = clip && project.patterns.find(({ id }) => id === clip.patternId);
    if (!clip || !pattern || track.locked || !compatible(project, pattern, track)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const column = Math.max(
      0,
      Math.min(barCount - 1, Math.floor((event.clientX - bounds.left) / BAR_WIDTH)),
    );
    const startTick = column * bar;
    if (startTick + clip.durationTicks > project.durationTicks) return;
    const placement = { ...clip, trackId: track.id, startTick };
    if (edit({ type: 'update-clip', clipId: clip.id, placement })) select(clip.id, track.id);
  }

  return (
    <>
      {addingTrack && (
        <AddTrack project={project} edit={edit} close={() => setAddingTrack(false)} />
      )}
      <div className="timeline-loop">
        <label>
          Loop start · Bar {loopBars.start}
          <input
            type="range"
            min={1}
            max={loopBars.end}
            value={loopBars.start}
            onChange={(event) => setLoopBars({ ...loopBars, start: event.target.valueAsNumber })}
          />
        </label>
        <label>
          Loop end · Bar {loopBars.end}
          <input
            type="range"
            min={loopBars.start}
            max={barCount}
            value={loopBars.end}
            onChange={(event) => setLoopBars({ ...loopBars, end: event.target.valueAsNumber })}
          />
        </label>
      </div>
      <div
        ref={region}
        className="editor-scroll timeline-scroll"
        tabIndex={0}
        role="region"
        aria-label="Arrangement timeline"
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const viewport = event.currentTarget;
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            viewport.scrollLeft = event.key === 'Home' ? 0 : viewport.scrollWidth;
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            viewport.scrollLeft += event.key === 'ArrowLeft' ? -BAR_WIDTH : BAR_WIDTH;
          }
        }}
      >
        <div
          className="arrangement-lanes"
          style={
            {
              '--timeline-width': `${barCount * BAR_WIDTH}px`,
              '--bar-width': `${BAR_WIDTH}px`,
            } as CSSProperties
          }
        >
          <div className="lane-row">
            <div className="lane-label track-title">
              <strong>Track</strong>
              <button
                type="button"
                className="add-track-button"
                aria-label="Add a track"
                aria-expanded={addingTrack}
                onClick={() => setAddingTrack(!addingTrack)}
              >
                +
              </button>
            </div>
            <div className="lane-ruler">
              {columns.map((column) => (
                <span
                  key={column}
                  className="timeline-bar"
                  style={{ left: column * BAR_WIDTH }}
                  data-loop={column + 1 >= loopBars.start && column + 1 <= loopBars.end}
                  aria-current={column + 1 === playhead ? 'location' : undefined}
                >
                  {column + 1}
                </span>
              ))}
              {(['start', 'end'] as const).map((edge) => (
                <span
                  aria-hidden="true"
                  key={edge}
                  className={`loop-handle loop-handle-${edge}`}
                  style={{ left: (loopBars[edge] - (edge === 'start' ? 1 : 0)) * BAR_WIDTH }}
                  onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                  onPointerMove={(event) => moveLoopBoundary(event, edge)}
                />
              ))}
            </div>
          </div>
          {sections.length > 0 && (
            <div className="lane-row">
              <span className="lane-label">Sections</span>
              <div className="lane-clips">
                {sections.map(({ items }, index) => (
                  <div className="lane-line" key={index}>
                    {items.map(({ item, style }) => (
                      <span className="lane-section" title={item.label} style={style} key={item.id}>
                        {item.label}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
          {groups
            .filter((group) => group.tracks.length)
            .map((group) => (
              <Fragment key={group.label}>
                <div className="lane-row track-group-row">
                  <div className="lane-label track-group">
                    <strong>{group.label}</strong>
                    {group.label === 'Drums' && audio.drumKit}
                  </div>
                  <div aria-hidden="true" />
                </div>
                {group.tracks.map((track) => {
                  const clips = lanes.get(track.id) ?? [];
                  const visible = clips.filter(inView);
                  return (
                    <Fragment key={track.id}>
                      <div className="lane-row">
                        <div className="lane-label track-heading">
                          <TrackName track={track} edit={edit} />
                          <select
                            aria-label={track.name + ' sound'}
                            disabled={track.locked}
                            value={
                              track.channel === 9
                                ? track.presetId === 'tr-909'
                                  ? 'tr-909'
                                  : track.presetId === 'tr-808'
                                    ? 'tr-808'
                                    : 'kit'
                                : defaultPreset(track.role, track.presetId)
                            }
                            onChange={(event) =>
                              edit({
                                type: 'set-track-sound',
                                trackId: track.id,
                                presetId: event.target.value,
                              })
                            }
                          >
                            {track.channel === 9 ? (
                              <>
                                <option value="kit">Project kit</option>
                                <option value="tr-808">TR-808</option>
                                <option value="tr-909">TR-909</option>
                              </>
                            ) : (
                              Object.entries(presets).map(([id, sound]) => (
                                <option key={id} value={id}>
                                  {sound.label}
                                </option>
                              ))
                            )}
                          </select>
                          <div className="track-actions">
                            <button
                              type="button"
                              aria-label={`Arm automation recording for ${track.name}`}
                              aria-pressed={audio.armed(track.id) && !track.locked}
                              disabled={track.locked}
                              onClick={() => {
                                openAutomation(track.id);
                                audio.toggleRecord(track);
                              }}
                            >
                              Rec
                            </button>
                            <button
                              type="button"
                              aria-expanded={expanded.has(track.id)}
                              aria-label={`Add automation for ${track.name}`}
                              onClick={() => toggleAutomation(track.id)}
                            >
                              Add automation
                            </button>
                          </div>
                        </div>
                        <div
                          className="lane-clips timeline-track"
                          data-drop={dropTarget === track.id}
                          onDragOver={(event) => {
                            if (!track.locked && event.dataTransfer.types.includes(clipDragType)) {
                              event.preventDefault();
                              event.dataTransfer.dropEffect = 'move';
                              setDropTarget(track.id);
                            }
                          }}
                          onDrop={(event) => drop(event, track)}
                        >
                          <div className="timeline-slots">
                            {columns.map((column) => {
                              const tick = column * bar;
                              const empty = !visible.some(
                                (clip) =>
                                  clip.startTick < tick + bar &&
                                  clip.startTick + clip.durationTicks > tick,
                              );
                              return empty && tick < project.durationTicks && !track.locked ? (
                                <button
                                  type="button"
                                  key={tick}
                                  style={{ left: column * BAR_WIDTH }}
                                  aria-label={`Add pattern on ${track.name} at bar ${tick / bar + 1}`}
                                  onClick={() => setSlot({ trackId: track.id, tick })}
                                >
                                  +
                                </button>
                              ) : null;
                            })}
                          </div>
                          {layout(visible, 0, widthTicks).map(({ items }, index) => (
                            <div className="lane-line" key={index}>
                              {items
                                .filter(({ item }) => inView(item))
                                .map(({ item, style }) => (
                                  <button
                                    key={item.id}
                                    type="button"
                                    className="lane-clip"
                                    data-track-kind={track.channel === 9 ? 'drums' : 'melody'}
                                    style={style}
                                    aria-pressed={clipId === item.id}
                                    aria-label={`Select ${track.name} clip at ${barPosition(item.startTick, project.ppq)}`}
                                    draggable={
                                      !track.locked &&
                                      !project.patterns
                                        .find(({ id }) => id === item.patternId)
                                        ?.notes.some(({ locked }) => locked)
                                    }
                                    onDragStart={(event) => {
                                      event.dataTransfer.effectAllowed = 'move';
                                      event.dataTransfer.setData(clipDragType, item.id);
                                    }}
                                    onDragEnd={() => setDropTarget(undefined)}
                                    onClick={() =>
                                      openNotes(
                                        item.id,
                                        track,
                                        project.patterns.find(({ id }) => id === item.patternId)
                                          ?.type,
                                      )
                                    }
                                  >
                                    Pattern {patternIndexes.get(item.patternId)?.number} ·{' '}
                                    {patternIndexes.get(item.patternId)?.notes} notes
                                  </button>
                                ))}
                            </div>
                          ))}
                          {visible.length > VISIBLE_CLIP_LIMIT && (
                            <span className="lane-overflow">
                              Use the clip selector to reach additional overlapping clips.
                            </span>
                          )}
                        </div>
                      </div>
                      {expanded.has(track.id) && (
                        <div className="lane-row automation-lane">
                          <div className="lane-label">{audio.automation(track)}</div>
                          <div className="lane-clips" aria-hidden="true" />
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </Fragment>
            ))}
        </div>
      </div>
      {slot && destination && (
        <form
          className="editor-form pattern-placement"
          onSubmit={place}
          key={destination.id + slot.tick}
        >
          <fieldset disabled={destination.locked}>
            <legend>
              {destination.name} · Bar {slot.tick / bar + 1}
            </legend>
            <div className="fields">
              <label>
                Pattern
                <select name="pattern" ref={patternSelect}>
                  <option value="">New empty pattern</option>
                  {project.patterns.map(
                    (pattern, i) =>
                      compatible(project, pattern, destination) && (
                        <option value={pattern.id} key={pattern.id}>
                          Pattern {i + 1} ({pattern.notes.length} notes)
                        </option>
                      ),
                  )}
                </select>
              </label>
              {destination.channel !== 9 && (
                <label>
                  New pattern editor
                  <select
                    name="type"
                    defaultValue={destination.presetId === 'acid' ? 'mono' : 'piano'}
                  >
                    <option value="piano">Piano roll</option>
                    <option value="mono">Mono sequencer</option>
                  </select>
                </label>
              )}
            </div>
            <div className="editor-actions">
              <button type="submit" className="button-primary">
                Place pattern
              </button>
              <button type="button" onClick={() => setSlot(undefined)}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </>
  );
}

function TrackName({ track, edit }: { track: ProjectTrack; edit: EditProject }) {
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);
  return editing && !track.locked ? (
    <input
      ref={input}
      aria-label="Track name"
      defaultValue={track.name}
      maxLength={100}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (name && name !== track.name) edit({ type: 'rename-track', trackId: track.id, name });
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') setEditing(false);
      }}
    />
  ) : (
    <button
      className="track-name"
      type="button"
      disabled={track.locked}
      onClick={() => setEditing(true)}
    >
      {track.name}
      {track.locked && ' · Locked'}
    </button>
  );
}

function AddTrack({
  project,
  edit,
  close,
}: {
  project: Project;
  edit: EditProject;
  close: () => void;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameInput.current?.focus();
  }, []);
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const sound = String(data.get('sound'));
    const channel = sound.startsWith('tr-')
      ? 9
      : (Array.from({ length: 16 }, (_, index) => index).find(
          (index) => index !== 9 && !project.tracks.some((track) => track.channel === index),
        ) ?? 0);
    const track: ProjectTrack = {
      id: editorId('track'),
      name:
        String(data.get('name')).trim() ||
        (channel === 9 ? 'Drums' : presets[sound as keyof typeof presets].label),
      kind: 'midi',
      channel,
      role: channel === 9 ? 'drums' : 'instrument',
      presetId: sound,
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
      locked: false,
    };
    if (edit({ type: 'add-track', track })) close();
  }

  return (
    <div className="editor-panel add-track-panel">
      <form className="editor-form" onSubmit={add}>
        <div className="fields">
          <label>
            Track name
            <input ref={nameInput} name="name" maxLength={100} placeholder="Use instrument name" />
          </label>
          <label>
            Instrument
            <select name="sound">
              <option value="tr-808">TR-808 drums</option>
              <option value="tr-909">TR-909 drums</option>
              {Object.entries(presets).map(([id, sound]) => (
                <option key={id} value={id}>
                  {sound.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="editor-actions">
          <button type="submit">Add track</button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function ClipForm({ project, clip, edit }: { project: Project; clip: Clip; edit: EditProject }) {
  const pattern = project.patterns.find(({ id }) => id === clip.patternId);
  const timing = useEditorTiming(clip.startTick, clip.durationTicks, project.ppq);
  const protectedClip =
    project.tracks.some(({ id, locked }) => id === clip.trackId && locked) ||
    pattern?.notes.some(({ locked }) => locked);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    edit({
      type: 'update-clip',
      clipId: clip.id,
      placement: {
        trackId: String(data.get('track')),
        startTick: timing.startTick,
        durationTicks: timing.durationTicks,
        transpose: readNumber(data, 'transpose'),
        repeat: data.has('repeat'),
      },
    });
  }

  return (
    <form className="editor-form" onSubmit={submit}>
      <fieldset disabled={protectedClip}>
        <div className="fields">
          <label>
            Destination track
            <select name="track" defaultValue={clip.trackId}>
              {project.tracks.map((track) => (
                <option
                  key={track.id}
                  value={track.id}
                  disabled={track.locked || (!!pattern && !compatible(project, pattern, track))}
                >
                  {track.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Transpose (semitones)
            <input
              name="transpose"
              type="number"
              required
              min={-127}
              max={127}
              defaultValue={clip.transpose}
            />
          </label>
          <label className="editor-checkbox">
            <input type="checkbox" name="repeat" defaultChecked={clip.repeat} /> Repeat pattern
          </label>
        </div>
        <TimingFields timing={timing} limit={project.durationTicks} />
        <div className="editor-actions">
          <button type="submit">Update clip</button>
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  'Remove this clip from the arrangement? Its pattern stays available.',
                )
              )
                edit({ type: 'delete-clip', clipId: clip.id });
            }}
          >
            Remove clip
          </button>
        </div>
      </fieldset>
      {protectedClip && (
        <p>Unlock the track and protected notes to move, resize or remove this clip.</p>
      )}
    </form>
  );
}

export function ArrangementEditor({
  audio,
  loopBars,
  setLoopBars,
  playhead,
  project,
  clip,
  edit,
  select,
  openNotes,
}: {
  audio: TimelineAudio;
  project: Project;
  clip?: Clip;
  edit: EditProject;
  select: (clipId: string, trackId?: string) => void;
  openNotes: (clipId: string, track: ProjectTrack, type?: PatternType) => void;
} & LoopControls) {
  return (
    <div className="editor-stack">
      <Timeline
        audio={audio}
        loopBars={loopBars}
        setLoopBars={setLoopBars}
        playhead={playhead}
        project={project}
        clipId={clip?.id}
        select={select}
        edit={edit}
        openNotes={openNotes}
      />
      {!project.tracks.length && <p>Add a track to start arranging.</p>}
      {clip && (
        <details className="editor-panel">
          <summary>Clip settings</summary>
          <ClipForm
            key={`${clip.id}-${project.revisionId}`}
            project={project}
            clip={clip}
            edit={edit}
          />
        </details>
      )}
    </div>
  );
}
