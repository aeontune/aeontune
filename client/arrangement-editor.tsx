import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, FormEvent, PointerEvent } from 'react';
import type {
  Clip,
  Pattern,
  PatternType,
  Project,
  ProjectTrack,
  TrackEditor,
} from '../shared/project.js';
import { barPosition, editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { defaultPreset, presets } from './instruments.js';
import type { TimelineAudio } from './playback.js';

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

const EDITORS: Record<TrackEditor, string> = {
  drums: 'Drum sequencer',
  piano: 'Piano roll',
  mono: 'Mono sequencer',
  chords: 'Chords',
};
const PATTERN_COLORS = [34, 207, 159, 273, 353, 57, 188, 306, 12, 226, 130, 324, 76, 254, 172, 43];
export function trackEditor(track: ProjectTrack): TrackEditor {
  return (
    track.editor ??
    (track.channel === 9
      ? 'drums'
      : track.presetId === 'acid'
        ? 'mono'
        : track.role === 'chords'
          ? 'chords'
          : 'piano')
  );
}

const PatternArtwork = memo(function PatternArtwork({
  pattern,
  clip,
  number,
}: {
  pattern: Pattern;
  clip: Clip;
  number: number;
}) {
  const size = clip.durationTicks;
  const preview = new Map<string, { left: number; top: number; width: number }>();
  for (const note of pattern.notes) {
    if (note.startTick >= size) continue;
    const column = Math.floor((note.startTick / size) * 72);
    const pitch = (note.pitch + clip.transpose) % 12;
    const key = `${column}-${pitch}`;
    const width = (Math.min(note.durationTicks, size - note.startTick) / size) * 100;
    if ((preview.get(key)?.width ?? -1) < width)
      preview.set(key, { left: (note.startTick / size) * 100, top: (11 - pitch) * 8.3, width });
  }
  return (
    <span className="pattern-art" aria-hidden="true">
      <small>{number}</small>
      {[...preview].map(([key, { left, top, width }]) => (
        <i key={key} style={{ left: `${left}%`, top: `${top}%`, width: `${width}%` }} />
      ))}
    </span>
  );
});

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
  select: (clipId: string | undefined, trackId?: string) => void;
  edit: EditProject;
  openNotes: (clipId: string | undefined, track: ProjectTrack) => void;
} & LoopControls) {
  const [slot, setSlot] = useState<{ trackId: string; tick: number }>();
  const patternSelect = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (slot) patternSelect.current?.focus();
  }, [slot]);
  const [dropTarget, setDropTarget] = useState<string>();
  const [marker, setMarker] = useState<{
    id: string;
    label: string;
    tick: number;
    existing: boolean;
  }>();
  const [lengthPreview, setLengthPreview] = useState<{ id: string; length: number }>();
  const [endPreview, setEndPreview] = useState<number>();
  const [addingTrack, setAddingTrack] = useState(false);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [viewport, setViewport] = useState({ start: 0, end: 24 });
  const region = useRef<HTMLDivElement>(null);
  const bar = project.ppq * 4;
  const barCount = Math.ceil(project.durationTicks / bar);
  const songEnd = Math.ceil((project.songEndTick ?? project.durationTicks) / bar);
  const canvasBars = barCount + 8;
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
    { length: Math.max(0, Math.min(canvasBars, viewport.end) - viewport.start) },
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
  const patternIndexes = new Map(project.patterns.map(({ id }, index) => [id, index + 1]));
  const inView = ({ startTick, durationTicks }: { startTick: number; durationTicks: number }) =>
    startTick < viewport.end * bar && startTick + durationTicks > viewport.start * bar;
  const widthTicks = canvasBars * bar;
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

  function setBoundary(edge: 'start' | 'end' | 'song', value: number) {
    if (edge === 'song') {
      const next = Math.max(1, Math.min(canvasBars, value)) * bar;
      if (next !== (project.songEndTick ?? project.durationTicks))
        edit({ type: 'set-song-end', tick: next });
      return;
    }
    const next =
      edge === 'start'
        ? { ...loopBars, start: Math.max(1, Math.min(loopBars.end, value)) }
        : { ...loopBars, end: Math.max(loopBars.start, Math.min(songEnd, value)) };
    if (next.start !== loopBars.start || next.end !== loopBars.end) setLoopBars(next);
  }
  function boundary(edge: 'start' | 'end' | 'song', value: number, label: string) {
    const start = edge === 'start';
    function barAt(event: PointerEvent<HTMLButtonElement>) {
      const left = event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
      const column = (event.clientX - left) / BAR_WIDTH;
      return start ? Math.floor(column) + 1 : Math.ceil(column);
    }
    return (
      <button
        type="button"
        className={`timeline-marker marker-${edge}`}
        aria-label={`${label} at bar ${value}`}
        style={{ left: (value - (start ? 1 : 0)) * BAR_WIDTH }}
        title="Drag or use Left and Right"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const next = barAt(event);
          if (edge === 'song') setEndPreview(Math.max(1, Math.min(canvasBars, next)));
          else setBoundary(edge, next);
        }}
        onPointerUp={(event) => {
          if (edge !== 'song') return;
          if (endPreview !== undefined) setBoundary(edge, barAt(event));
          setEndPreview(undefined);
        }}
        onPointerCancel={() => setEndPreview(undefined)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setBoundary(edge, value + (event.key === 'ArrowRight' ? 1 : -1));
        }}
      >
        {label}
      </button>
    );
  }
  function resize(clip: Clip, pattern: Pattern, length: number) {
    const durationTicks = Math.min(project.durationTicks - clip.startTick, Math.max(bar, length));
    if (durationTicks === clip.durationTicks) return;
    if (
      pattern.notes.some((note) => note.startTick + note.durationTicks > durationTicks) &&
      !window.confirm('Notes outside the new clip length will be removed or shortened. Continue?')
    )
      return;
    edit({ type: 'resize-clip', clipId: clip.id, durationTicks });
  }
  function moveClip(clip: Clip, target: ProjectTrack, startTick: number) {
    const pattern = project.patterns.find(({ id }) => id === clip.patternId);
    if (
      !pattern ||
      target.locked ||
      !compatible(project, pattern, target) ||
      startTick < 0 ||
      startTick + clip.durationTicks > project.durationTicks
    )
      return;
    if (target.id === clip.trackId && startTick === clip.startTick) return;
    if (
      edit({
        type: 'update-clip',
        clipId: clip.id,
        placement: { ...clip, trackId: target.id, startTick },
      })
    )
      select(clip.id, target.id);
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
      destination.channel === 9 ? 'drums' : trackEditor(destination) === 'mono' ? 'mono' : 'piano';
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
      openNotes(clip.id, destination);
    }
  }
  function drop(event: DragEvent<HTMLDivElement>, track: ProjectTrack) {
    event.preventDefault();
    setDropTarget(undefined);
    const clip = project.clips.find(({ id }) => id === event.dataTransfer.getData(clipDragType));
    if (!clip) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const column = Math.max(
      0,
      Math.min(barCount - 1, Math.floor((event.clientX - bounds.left) / BAR_WIDTH)),
    );
    moveClip(clip, track, column * bar);
  }
  const picked = project.clips.find((item) => item.id === clipId);
  let duplicateAt = picked ? picked.startTick + picked.durationTicks : 0;
  if (picked) {
    for (const item of [...(lanes.get(picked.trackId) ?? [])].sort(
      (a, b) => a.startTick - b.startTick,
    )) {
      if (item.startTick >= duplicateAt + picked.durationTicks) break;
      duplicateAt = Math.max(duplicateAt, item.startTick + item.durationTicks);
    }
  }
  const pickedTrack = picked && project.tracks.find((track) => track.id === picked.trackId);

  return (
    <>
      {addingTrack && (
        <AddTrack project={project} edit={edit} close={() => setAddingTrack(false)} />
      )}
      {marker && (
        <form
          className="editor-form pattern-placement"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              edit({
                type: 'set-section-marker',
                id: marker.id,
                label: marker.label,
                tick: marker.tick,
              })
            )
              setMarker(undefined);
          }}
        >
          <div className="fields">
            <label>
              Section name{' '}
              <input
                required
                maxLength={100}
                value={marker.label}
                onChange={(event) => setMarker({ ...marker, label: event.target.value })}
              />
            </label>
            <label>
              First bar{' '}
              <input
                type="number"
                min={1}
                max={barCount}
                required
                value={Math.floor(marker.tick / bar) + 1}
                onChange={(event) =>
                  setMarker({ ...marker, tick: (Number(event.target.value) - 1) * bar })
                }
              />
            </label>
          </div>
          <div className="editor-actions">
            <button type="submit">Save section</button>
            {marker.existing && (
              <button
                type="button"
                onClick={() => {
                  if (edit({ type: 'remove-section-marker', id: marker.id })) setMarker(undefined);
                }}
              >
                Remove section
              </button>
            )}
            <button type="button" onClick={() => setMarker(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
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
              '--timeline-width': `${canvasBars * BAR_WIDTH}px`,
              '--bar-width': `${BAR_WIDTH}px`,
            } as CSSProperties
          }
        >
          <div className="lane-row section-marker-row">
            <div className="lane-label track-title">
              <strong>Sections</strong>
              <button
                type="button"
                aria-label="Add section marker"
                onClick={() =>
                  setMarker({
                    id: editorId('section'),
                    label: '',
                    tick: Math.min(playhead - 1, barCount - 1) * bar,
                    existing: false,
                  })
                }
              >
                +
              </button>
            </div>
            <div className="section-marker-lane">
              {project.sections
                .filter(
                  (item) =>
                    Math.floor(item.startTick / bar) >= viewport.start - 2 &&
                    Math.floor(item.startTick / bar) < viewport.end,
                )
                .map((item) => (
                  <button
                    type="button"
                    className="section-marker"
                    key={item.id}
                    style={{ left: (item.startTick / bar) * BAR_WIDTH }}
                    onClick={() =>
                      setMarker({
                        id: item.id,
                        label: item.label,
                        tick: item.startTick,
                        existing: true,
                      })
                    }
                  >
                    {item.label}
                  </button>
                ))}
            </div>
          </div>
          <div className="lane-row end-marker-row">
            <span className="lane-label">Song end</span>
            <div className="section-marker-lane">
              {boundary('song', endPreview ?? songEnd, 'End')}
            </div>
          </div>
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
              {boundary('start', loopBars.start, 'Loop start')}
              {boundary('end', loopBars.end, 'Loop end')}
            </div>
          </div>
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
                          <select
                            className="track-editor-select"
                            aria-label={track.name + ' editor'}
                            disabled={track.locked}
                            value={trackEditor(track)}
                            onChange={(event) => {
                              if (
                                edit({
                                  type: 'set-track-editor',
                                  trackId: track.id,
                                  editor: event.target.value as TrackEditor,
                                })
                              )
                                select(undefined, track.id);
                            }}
                          >
                            {Object.entries(EDITORS).map(([id, label]) => (
                              <option key={id} value={id}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <div className="track-actions">
                            <button
                              type="button"
                              aria-label={`Arm automation recording for ${track.name}`}
                              title="Arm recording"
                              aria-pressed={audio.armed(track.id) && !track.locked}
                              disabled={track.locked}
                              onClick={() => {
                                openAutomation(track.id);
                                audio.toggleRecord(track);
                              }}
                            >
                              <span className="record-dot" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-expanded={expanded.has(track.id)}
                              aria-label={`Add automation for ${track.name}`}
                              title="Show track automation"
                              onClick={() => toggleAutomation(track.id)}
                            >
                              <strong
                                aria-hidden="true"
                                data-writing={audio.armed(track.id) && !track.locked}
                              >
                                W
                              </strong>
                            </button>
                          </div>
                        </div>
                        <div
                          className="lane-clips timeline-track"
                          data-track-id={track.id}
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
                              {items.map(({ item, style }) => {
                                const pattern = project.patterns.find(
                                  ({ id }) => id === item.patternId,
                                );
                                if (!pattern) return null;
                                const number = patternIndexes.get(pattern.id) ?? 1;
                                const readonly =
                                  track.locked || pattern.notes.some(({ locked }) => locked);
                                const preview =
                                  lengthPreview?.id === item.id
                                    ? lengthPreview.length
                                    : item.durationTicks;
                                const resizeAt = (event: PointerEvent<HTMLButtonElement>) => {
                                  const left =
                                    event.currentTarget
                                      .closest('.timeline-track')
                                      ?.getBoundingClientRect().left ?? 0;
                                  const end = Math.round((event.clientX - left) / BAR_WIDTH) * bar;
                                  return Math.min(
                                    project.durationTicks - item.startTick,
                                    Math.max(
                                      Math.min(bar, item.durationTicks),
                                      end - item.startTick,
                                    ),
                                  );
                                };
                                return (
                                  <div
                                    key={item.id}
                                    className="lane-clip-frame"
                                    style={
                                      {
                                        ...style,
                                        width: `${(preview / widthTicks) * 100}%`,
                                        '--pattern-color': `hsl(${PATTERN_COLORS[(number - 1) % PATTERN_COLORS.length]} 52% ${80 - Math.min(28, Math.floor((number - 1) / PATTERN_COLORS.length) * 7)}%)`,
                                      } as CSSProperties
                                    }
                                  >
                                    <button
                                      type="button"
                                      className="lane-clip"
                                      aria-pressed={clipId === item.id}
                                      aria-label={`Select ${track.name} clip at ${barPosition(item.startTick, project.ppq)}`}
                                      draggable={!readonly}
                                      onDragStart={(event) => {
                                        event.dataTransfer.effectAllowed = 'move';
                                        event.dataTransfer.setData(clipDragType, item.id);
                                      }}
                                      onDragEnd={() => setDropTarget(undefined)}
                                      onClick={() => openNotes(item.id, track)}
                                      onKeyDown={(event) => {
                                        if (!event.altKey || readonly) return;
                                        const direction =
                                          event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                                            ? -1
                                            : 1;
                                        if (
                                          event.key === 'ArrowLeft' ||
                                          event.key === 'ArrowRight'
                                        ) {
                                          event.preventDefault();
                                          moveClip(item, track, item.startTick + direction * bar);
                                        } else if (
                                          event.key === 'ArrowUp' ||
                                          event.key === 'ArrowDown'
                                        ) {
                                          event.preventDefault();
                                          const tracks = groups.flatMap((group) => group.tracks);
                                          const index = tracks.findIndex(
                                            (candidate) => candidate.id === track.id,
                                          );
                                          for (
                                            let next = index + direction;
                                            next >= 0 && next < tracks.length;
                                            next += direction
                                          ) {
                                            if (
                                              !tracks[next].locked &&
                                              compatible(project, pattern, tracks[next])
                                            ) {
                                              moveClip(item, tracks[next], item.startTick);
                                              break;
                                            }
                                          }
                                        }
                                      }}
                                    >
                                      <PatternArtwork
                                        pattern={pattern}
                                        clip={item}
                                        number={number}
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={readonly}
                                      className="clip-touch-move"
                                      aria-label={`Drag ${track.name} clip`}
                                      onPointerDown={(event) =>
                                        event.currentTarget.setPointerCapture(event.pointerId)
                                      }
                                      onPointerMove={(event) => {
                                        if (!event.currentTarget.hasPointerCapture(event.pointerId))
                                          return;
                                        const lane = document
                                          .elementFromPoint(event.clientX, event.clientY)
                                          ?.closest<HTMLElement>('.timeline-track');
                                        setDropTarget(lane?.dataset.trackId);
                                      }}
                                      onPointerUp={(event) => {
                                        const lane = document
                                          .elementFromPoint(event.clientX, event.clientY)
                                          ?.closest<HTMLElement>('.timeline-track');
                                        const target = project.tracks.find(
                                          (track) => track.id === lane?.dataset.trackId,
                                        );
                                        if (lane && target)
                                          moveClip(
                                            item,
                                            target,
                                            Math.floor(
                                              (event.clientX - lane.getBoundingClientRect().left) /
                                                BAR_WIDTH,
                                            ) * bar,
                                          );
                                        setDropTarget(undefined);
                                      }}
                                      onPointerCancel={() => setDropTarget(undefined)}
                                    >
                                      ⠿
                                    </button>
                                    <button
                                      type="button"
                                      disabled={readonly}
                                      className="clip-resize"
                                      draggable={false}
                                      aria-label={`Resize ${track.name} clip at ${barPosition(item.startTick, project.ppq)}`}
                                      onPointerDown={(event) =>
                                        event.currentTarget.setPointerCapture(event.pointerId)
                                      }
                                      onPointerMove={(event) => {
                                        if (event.currentTarget.hasPointerCapture(event.pointerId))
                                          setLengthPreview({
                                            id: item.id,
                                            length: resizeAt(event),
                                          });
                                      }}
                                      onPointerUp={(event) => {
                                        if (lengthPreview?.id === item.id)
                                          resize(item, pattern, resizeAt(event));
                                        setLengthPreview(undefined);
                                      }}
                                      onPointerCancel={() => setLengthPreview(undefined)}
                                      onKeyDown={(event) => {
                                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                                          return;
                                        event.preventDefault();
                                        resize(
                                          item,
                                          pattern,
                                          item.durationTicks +
                                            (event.key === 'ArrowLeft' ? -bar : bar),
                                        );
                                      }}
                                    >
                                      ⋮
                                    </button>
                                  </div>
                                );
                              })}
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
      {picked && pickedTrack && !pickedTrack.locked && (
        <div className="editor-actions clip-actions">
          <strong>
            {pickedTrack.name} · {barPosition(picked.startTick, project.ppq)}
          </strong>
          <button
            type="button"
            disabled={duplicateAt + picked.durationTicks > project.durationTicks}
            title="Duplicate into the first available space after this clip"
            onClick={() => {
              const next = edit({
                type: 'duplicate-clip',
                clipId: picked.id,
                startTick: duplicateAt,
              });
              const created = next?.clips.at(-1);
              if (created) select(created.id, created.trackId);
            }}
          >
            Duplicate pattern
          </button>
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  'Remove this clip from the timeline? Its pattern stays available.',
                ) &&
                edit({ type: 'delete-clip', clipId: picked.id })
              )
                select(undefined, picked.trackId);
            }}
          >
            Remove clip
          </button>
        </div>
      )}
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
      editor: channel === 9 ? 'drums' : sound === 'acid' ? 'mono' : 'piano',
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
  select: (clipId: string | undefined, trackId?: string) => void;
  openNotes: (clipId: string | undefined, track: ProjectTrack) => void;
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
    </div>
  );
}
