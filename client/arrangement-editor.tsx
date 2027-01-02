import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, PointerEvent } from 'react';
import type {
  Clip,
  Pattern,
  PatternType,
  Project,
  ProjectGroup,
  ProjectTrack,
  TrackEditor,
} from '../shared/project.js';
import { groupTracks } from '../shared/track-groups.js';
import { isLocked, isTrack, lanePoints } from './channel-owner.js';
import type { ChannelOwner } from './channel-owner.js';
import { barPosition, editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { Icon } from './icons.js';
import { PatternLane } from './pattern-banks.js';
import {
  TrackWorkflow,
  emptyTrack,
  newTrack,
  NameField,
  TrackGroup,
  TrackSound,
  TrackColor,
  trackColor,
  patternColor,
  trackEditor,
} from './track-controls.js';
import { useDragScroll } from './drag-scroll.js';
import { useTimelineZoom } from './timeline-zoom.js';
import { TimelineOverview } from './timeline-overview.js';
import { AutomationCurve } from './automation-curve.js';
import { trackLanes } from './lane-values.js';
import type { TimelineAudio } from './playback.js';
import { Dropdown } from './dropdown.js';
import { markerTick, PlayMarker } from './play-marker.js';
import { AudioLane } from './audio-track/audio-lane.js';
import { LyricsLane } from './song-lyrics/lyrics-lane.js';
import type { SongLyrics } from './song-lyrics/use-song-lyrics.js';
import { SECTION_ROLES } from '../shared/project.js';
import { patternLoopName } from '../shared/sampler.js';
import { roleOfName, SECTION_ROLE_NAMES } from '../shared/section-roles.js';
import type { SectionRole } from '../shared/section-roles.js';

/** Width in pixels that is drawn outside each side of the view */
const OVERSCAN = 256;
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
  // An audio track plays recordings and has no place for a pattern.
  if (track.kind === 'audio') return false;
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

const PatternArtwork = memo(function PatternArtwork({
  pattern,
  clip,
  number,
  loop,
}: {
  pattern: Pattern;
  clip: Clip;
  number: number;
  /** The loop of a slice sampler that has several */
  loop?: string;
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
      <small>{loop ? `${number} ${loop}` : number}</small>
      {[...preview].map(([key, { left, top, width }]) => (
        <i key={key} style={{ left: `${left}%`, top: `${top}%`, width: `${width}%` }} />
      ))}
    </span>
  );
});

interface LoopControls {
  /** The bar that the note editor shows from a track in the pattern workflow */
  selectedBar?: number;
  selectBar: (trackId: string, column?: number) => void;
  /** The track that the note editor shows */
  activeTrack?: string;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  playhead: number;
  lyrics: SongLyrics;
}
function Timeline({
  audio,
  lyrics,
  loopBars,
  setLoopBars,
  playhead,
  selectedBar,
  selectBar,
  activeTrack,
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
  const patternSelect = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (slot) patternSelect.current?.focus();
  }, [slot]);
  const [dropTarget, setDropTarget] = useState<string>();
  const [marker, setMarker] = useState<{
    id: string;
    label: string;
    tick: number;
    /** Chosen by the user, or the role that an existing section has */
    role?: SectionRole;
    existing: boolean;
  }>();
  // The name of a new section tells its role until the user chooses one.
  const markerRole = marker && (marker.role ?? roleOfName(marker.label) ?? 'a');
  const [lengthPreview, setLengthPreview] = useState<{ id: string; length: number }>();
  const [endPreview, setEndPreview] = useState<number>();
  const [expanded, setExpanded] = useState(new Set<string>());
  // Groups whose tracks are out of the way
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  // Narrow screens keep the track menus closed. Wide screens always show them.
  const [settingsOpen, setSettingsOpen] = useState<string>();
  const [viewport, setViewport] = useState({ start: 0, end: 24 });
  const region = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const { barWidth, zoom, showBars } = useTimelineZoom(region);
  const panning = useDragScroll(
    (target) =>
      !target.closest(
        '.lane-label, .timeline-marker, .play-marker-grip, .section-marker, .section-resize, .clip-resize, .clip-touch-move, .clip-fade, .curve-point, .lyric-block',
      ),
    'x',
  );
  const [menu, setMenu] = useState<{ id: string; x: number; y: number }>();
  const menuRef = useRef<HTMLDivElement>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | undefined>(undefined);
  const suppressClipClick = useRef(-Infinity);
  const [sectionPreview, setSectionPreview] = useState<{ id: string; durationTicks: number }>();
  const [sectionMove, setSectionMove] = useState<{ id: string; tick: number }>();
  const sectionGrip = useRef<{ x: number; moved: boolean } | undefined>(undefined);
  const moveStart = useRef<{ x: number; y: number; offset: number } | undefined>(undefined);

  function cancelHold() {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = undefined;
  }

  useEffect(() => () => cancelHold(), []);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target))
        setMenu(undefined);
    };
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(undefined);
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);
  function showMenu(id: string, x: number, y: number) {
    setMenu({
      id,
      x: Math.max(4, Math.min(x, innerWidth - 220)),
      y: Math.max(4, Math.min(y, innerHeight - 115)),
    });
  }
  const bar = project.ppq * 4;
  const barCount = Math.ceil(project.durationTicks / bar);
  const songEnd = Math.ceil((project.songEndTick ?? project.durationTicks) / bar);
  const canvasBars = barCount + 8;
  // Narrow bars leave out numbers so that the others have room.
  const numberStep = [1, 2, 4, 8].find((step) => step * barWidth >= 32) ?? 8;
  useLayoutEffect(() => {
    const element = region.current;
    if (!element) return;
    function update() {
      if (!element) return;
      const start = Math.max(0, Math.floor((element.scrollLeft - OVERSCAN) / barWidth));
      const end = Math.ceil((element.scrollLeft + element.clientWidth + OVERSCAN) / barWidth);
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
  }, [barWidth]);
  const columns = Array.from(
    { length: Math.max(0, Math.min(canvasBars, viewport.end) - viewport.start) },
    (_, index) => index + viewport.start,
  );
  // Every view shows the tracks in the order of the project, which the instrument rack arranges.
  const { tracks, groups = [] } = project;
  const lanes = useMemo(() => {
    const clips = new Map(project.tracks.map(({ id }) => [id, [] as Clip[]]));
    for (const clip of project.clips) clips.get(clip.trackId)?.push(clip);
    return clips;
  }, [project.tracks, project.clips]);
  const patternIndexes = new Map(project.patterns.map(({ id }, index) => [id, index + 1]));
  const inView = ({ startTick, durationTicks }: { startTick: number; durationTicks: number }) =>
    startTick < viewport.end * bar && startTick + durationTicks > viewport.start * bar;
  const widthTicks = canvasBars * bar;
  /**
   * How many lanes that the sound of a track plays have points. Its curve button shows that it has
   * automation.
   */
  const lanesOf = (track: ChannelOwner) =>
    trackLanes(track).filter((lane) => lanePoints(track, lane)?.length).length;
  const laneCount = (lanes: number) => (lanes === 1 ? '1 lane' : `${lanes} lanes`);
  function curve(track: ChannelOwner) {
    const { parameter, label, points, base, bypassed, steps, format, store } = audio.lane(track);
    return (
      <AutomationCurve
        key={parameter}
        label={`${track.name} ${label}`}
        points={points}
        base={base}
        bypassed={bypassed}
        locked={isLocked(track)}
        ppq={project.ppq}
        duration={project.durationTicks}
        ticksPerPixel={bar / barWidth}
        view={{ start: viewport.start * bar, end: viewport.end * bar }}
        steps={steps}
        format={format}
        commit={(next) => {
          const automation = {
            ...track.automation,
            [parameter]: next.length ? store(next) : undefined,
          };
          if (isTrack(track))
            return edit({ type: 'set-track-automation', trackId: track.id, automation });
          return edit({ type: 'set-group', groupId: track.id, changes: { automation } });
        }}
      />
    );
  }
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

  /** The buttons that arm the lanes of a track or a group and show them */
  function actions(track: ChannelOwner) {
    const locked = isLocked(track);
    const count = lanesOf(track);
    return (
      <div className="track-actions">
        <button
          type="button"
          aria-label={`Activate ${track.name} for recording`}
          title="Make this the active recording track"
          aria-pressed={audio.recordingTrack === track.id}
          className="track-activation"
          disabled={locked}
          onClick={() => audio.activateTrack(track)}
        >
          Active
        </button>
        <button
          type="button"
          className="icon-button"
          aria-expanded={expanded.has(track.id)}
          aria-label={
            count
              ? `Automation for ${track.name}, ${laneCount(count)}`
              : `Add automation for ${track.name}`
          }
          title={count ? `Show track automation · ${laneCount(count)}` : 'Show track automation'}
          onClick={() => toggleAutomation(track.id)}
        >
          <svg
            className="curve-icon"
            viewBox="0 0 24 18"
            aria-hidden="true"
            data-writing={audio.armed(track.id) && !locked}
            data-lanes={count || undefined}
          >
            <path d="M5 12.8L10 6.2M13.8 5.6L18.4 10.4" />
            <circle cx="3.5" cy="14.5" r="2.2" />
            <circle cx="12" cy="4" r="2.2" />
            <circle cx="20" cy="12" r="2.2" />
          </svg>
        </button>
      </div>
    );
  }

  function recordingControls(track: ChannelOwner) {
    if (audio.recordingTrack !== track.id || isLocked(track)) return null;
    const wav = audio.audioTracks.recording === track.id;
    return (
      <div className="track-record-options">
        {isTrack(track) &&
          (track.kind === 'audio' ? (
            <Fragment>
              <Dropdown
                label="WAV loop recording mode"
                value={audio.audioTracks.mode}
                options={[
                  { value: 'new-take', label: 'New take' },
                  { value: 'layer', label: 'Layer' },
                ]}
                onChange={audio.audioTracks.setMode}
                disabled={wav}
              />
              <button
                type="button"
                aria-pressed={wav}
                disabled={audio.audioTracks.busy === track.id}
                onClick={() =>
                  wav ? audio.audioTracks.finish() : void audio.audioTracks.record(track)
                }
              >
                <span className="record-dot" aria-hidden="true" />
                WAV Rec
              </button>
            </Fragment>
          ) : (
            audio.noteControls(track)
          ))}
        <button
          type="button"
          aria-pressed={audio.armed(track.id)}
          onClick={() => {
            openAutomation(track.id);
            audio.toggleRecord(track);
          }}
        >
          <span className="record-dot" aria-hidden="true" />
          Automation Rec
        </button>
      </div>
    );
  }

  function settingsToggle(track: ChannelOwner, title: string) {
    return (
      <button
        type="button"
        className="icon-button track-settings-toggle"
        aria-expanded={settingsOpen === track.id}
        aria-controls={`settings-${track.id}`}
        aria-label={`Settings for ${track.name}`}
        title={title}
        onClick={() => setSettingsOpen(settingsOpen === track.id ? undefined : track.id)}
      >
        <Icon name="chevron" />
      </button>
    );
  }
  /** The curve of a track or a group below its row */
  const automationRow = (track: ChannelOwner) =>
    expanded.has(track.id) && (
      <div className="lane-row automation-lane">
        <div className="lane-label">{audio.automation(track)}</div>
        <div className="lane-clips">{curve(track)}</div>
      </div>
    );

  /** The channel of a group, above its tracks. Its lane shows where they play. */
  function groupRow(group: ProjectGroup) {
    const members = groupTracks(tracks, group.id);
    const shut = folded.has(group.id);
    const locked = members.some((track) => track.locked);
    return (
      <Fragment key={group.id}>
        <div className="lane-row">
          <div
            className="lane-label track-heading group-heading"
            data-open={settingsOpen === group.id || undefined}
            data-armed={audio.armed(group.id) || undefined}
          >
            <button
              type="button"
              className="track-name"
              aria-expanded={!shut}
              title={shut ? 'Show the tracks of the group' : 'Hide the tracks of the group'}
              onClick={() =>
                setFolded((previous) => {
                  const next = new Set(previous);
                  if (!next.delete(group.id)) next.add(group.id);
                  return next;
                })
              }
            >
              <Icon name="chevron" />
              <span>{group.name}</span>
              <small>
                {members.length}
                <span> {members.length === 1 ? 'track' : 'tracks'}</span>
              </small>
            </button>
            {settingsToggle(group, 'Group settings')}
            {actions(group)}
            {recordingControls(group)}
            <div className="track-settings" id={`settings-${group.id}`}>
              <NameField
                key={group.name}
                name={group.name}
                save={(name) => edit({ type: 'set-group', groupId: group.id, changes: { name } })}
              />
              <button
                type="button"
                className="track-delete"
                disabled={locked}
                title={
                  locked
                    ? 'Unlock the tracks of the group to delete it'
                    : 'Delete the group. Its tracks stay and play without it. Undo brings it back.'
                }
                onClick={() => {
                  if (edit({ type: 'delete-group', groupId: group.id })) setSettingsOpen(undefined);
                }}
              >
                <Icon name="remove" />
                Delete group
              </button>
            </div>
          </div>
          <div className="lane-clips group-lane" aria-hidden="true">
            {members.flatMap((track, row) =>
              [
                ...(lanes.get(track.id) ?? []),
                ...(project.audioClips ?? []).filter(({ trackId }) => trackId === track.id),
              ]
                .filter(inView)
                .map(({ id, startTick, durationTicks }) => (
                  <i
                    key={id}
                    style={{
                      left: (startTick / bar) * barWidth,
                      width: (durationTicks / bar) * barWidth,
                      top: `${(row / members.length) * 100}%`,
                      height: `${100 / members.length}%`,
                      background: trackColor(project, track),
                    }}
                  />
                )),
            )}
          </div>
        </div>
        {automationRow(group)}
      </Fragment>
    );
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
  function moveSection(section: Project['sections'][number], tick: number) {
    if (tick !== section.startTick)
      edit({ type: 'set-section-marker', id: section.id, label: section.label, tick });
  }
  function boundary(edge: 'start' | 'end' | 'song', value: number, label: string) {
    const start = edge === 'start';
    function barAt(event: PointerEvent<HTMLButtonElement>) {
      const left = event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
      const column = (event.clientX - left) / barWidth;
      // The end pin stands after its bar line, and the pin of the loop end before it.
      return start
        ? Math.floor(column) + 1
        : edge === 'song'
          ? Math.floor(column)
          : Math.ceil(column);
    }
    return (
      <button
        type="button"
        className={`timeline-marker marker-${edge}`}
        aria-label={`${label} at bar ${value}`}
        style={{ left: (value - (start ? 1 : 0)) * barWidth }}
        title={`${label}: drag, or use Left and Right`}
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
        {edge === 'start' ? 'L' : edge === 'end' ? 'R' : 'E'}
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
  const picked = project.clips.find((item) => item.id === menu?.id);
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
      <header className="panel-bar">
        <h3>Arrangement</h3>
      </header>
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
                role: markerRole,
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
            <label>
              Role
              <Dropdown
                value={markerRole}
                options={SECTION_ROLES.map((role) => ({
                  value: role,
                  label: SECTION_ROLE_NAMES[role],
                }))}
                onChange={(role) => setMarker({ ...marker, role })}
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
        {...panning}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const viewport = event.currentTarget;
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            viewport.scrollLeft = event.key === 'Home' ? 0 : viewport.scrollWidth;
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            viewport.scrollLeft += event.key === 'ArrowLeft' ? -barWidth : barWidth;
          } else if (event.key === '+' || event.key === '-') {
            event.preventDefault();
            zoom(event.key === '+' ? 2 : 0.5);
          }
        }}
      >
        <div
          className="arrangement-lanes"
          style={
            {
              '--timeline-width': `${canvasBars * barWidth}px`,
              '--bar-width': `${barWidth}px`,
            } as CSSProperties
          }
        >
          <PlayMarker
            audio={audio}
            ruler={ruler}
            barWidth={barWidth}
            ppq={project.ppq}
            duration={project.durationTicks}
          />
          <div className="lane-row ruler-row">
            <div className="lane-label track-title">
              <strong>Track</strong>
              <div className="button-group">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Add section marker"
                  title="Add section marker"
                  onClick={() =>
                    setMarker({
                      id: editorId('section'),
                      label: '',
                      tick: Math.min(playhead - 1, barCount - 1) * bar,
                      existing: false,
                    })
                  }
                >
                  <Icon name="flag" />
                </button>
                <button
                  type="button"
                  className="icon-button add-track-button"
                  title="Add a track"
                  aria-label="Add a track"
                  onClick={() => {
                    // The new track opens on its settings, where it gets its instrument.
                    const track = newTrack(project);
                    if (edit({ type: 'add-track', track })) setSettingsOpen(track.id);
                  }}
                >
                  <Icon name="plus" />
                </button>
              </div>
            </div>
            <div
              ref={ruler}
              className="lane-ruler"
              // A click on the ruler moves the play marker there. A drag still pans the timeline.
              onClick={(event) => {
                if ((event.target as Element).closest('button')) return;
                const { left } = event.currentTarget.getBoundingClientRect();
                audio.seek(
                  markerTick(event.clientX - left, barWidth, project.ppq, project.durationTicks),
                );
              }}
            >
              {columns.map((column) => (
                <span
                  key={column}
                  className="timeline-bar"
                  style={{ left: column * barWidth }}
                  data-loop={column + 1 >= loopBars.start && column + 1 <= loopBars.end}
                  data-pin={column + 1 === loopBars.start || column === (endPreview ?? songEnd)}
                  data-outside={column >= (endPreview ?? songEnd) || undefined}
                  data-numbered={column % numberStep === 0 || undefined}
                  aria-current={column + 1 === playhead ? 'location' : undefined}
                >
                  {column % numberStep === 0 && column + 1}
                </span>
              ))}
              {project.sections.filter(inView).map((item) => {
                const next = Math.min(
                  project.durationTicks,
                  ...project.sections
                    .filter((section) => section.startTick > item.startTick)
                    .map((section) => section.startTick),
                );
                const limit = next - item.startTick;
                const change = (durationTicks: number) => {
                  const duration = Math.max(Math.min(bar, limit), Math.min(limit, durationTicks));
                  if (duration !== item.durationTicks)
                    edit({ type: 'resize-section', id: item.id, durationTicks: duration });
                };
                const current =
                  sectionPreview?.id === item.id
                    ? sectionPreview.durationTicks
                    : item.durationTicks;
                function atPointer(event: PointerEvent<HTMLButtonElement>) {
                  const lane = event.currentTarget.closest('.lane-ruler');
                  const x = event.clientX - (lane?.getBoundingClientRect().left ?? 0);
                  return Math.max(
                    Math.min(bar, limit),
                    Math.min(limit, Math.round(x / barWidth) * bar - item.startTick),
                  );
                }
                const first = Math.max(
                  0,
                  ...project.sections
                    .filter((section) => section.startTick < item.startTick)
                    .map((section) => section.startTick + bar),
                );
                const last = Math.max(item.startTick, next - bar);
                const within = (tick: number) => Math.max(first, Math.min(last, tick));
                const startTick = sectionMove?.id === item.id ? sectionMove.tick : item.startTick;
                return (
                  <div
                    key={item.id}
                    className="section-span"
                    style={{
                      left: (startTick / bar) * barWidth,
                      width: (Math.min(current, next - startTick) / bar) * barWidth,
                    }}
                  >
                    <button
                      type="button"
                      className="section-marker"
                      title={`${item.label}: drag to move, click to edit`}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        sectionGrip.current = { x: event.clientX, moved: false };
                      }}
                      onPointerMove={(event) => {
                        const grip = sectionGrip.current;
                        if (!grip || !event.currentTarget.hasPointerCapture(event.pointerId))
                          return;
                        const distance = event.clientX - grip.x;
                        if (Math.abs(distance) > 5) grip.moved = true;
                        if (grip.moved)
                          setSectionMove({
                            id: item.id,
                            tick: within(item.startTick + Math.round(distance / barWidth) * bar),
                          });
                      }}
                      onPointerUp={() => {
                        if (sectionMove?.id === item.id) moveSection(item, sectionMove.tick);
                        setSectionMove(undefined);
                      }}
                      onPointerCancel={() => {
                        sectionGrip.current = undefined;
                        setSectionMove(undefined);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                        event.preventDefault();
                        moveSection(
                          item,
                          within(item.startTick + (event.key === 'ArrowRight' ? bar : -bar)),
                        );
                      }}
                      onClick={() => {
                        const moved = sectionGrip.current?.moved;
                        sectionGrip.current = undefined;
                        if (moved) return;
                        setMarker({
                          id: item.id,
                          label: item.label,
                          tick: item.startTick,
                          role: item.role,
                          existing: true,
                        });
                      }}
                    >
                      {item.label}
                    </button>
                    <button
                      type="button"
                      className="section-resize"
                      aria-label={`Resize section ${item.label}`}
                      onPointerDown={(event) =>
                        event.currentTarget.setPointerCapture(event.pointerId)
                      }
                      onPointerMove={(event) => {
                        if (event.currentTarget.hasPointerCapture(event.pointerId))
                          setSectionPreview({ id: item.id, durationTicks: atPointer(event) });
                      }}
                      onPointerUp={(event) => {
                        if (sectionPreview?.id === item.id) change(atPointer(event));
                        setSectionPreview(undefined);
                      }}
                      onPointerCancel={() => setSectionPreview(undefined)}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                        event.preventDefault();
                        change(item.durationTicks + (event.key === 'ArrowRight' ? bar : -bar));
                      }}
                    >
                      ⋮
                    </button>
                  </div>
                );
              })}
              {boundary('start', loopBars.start, 'Loop start')}
              {boundary('end', loopBars.end, 'Loop end')}
              {boundary('song', endPreview ?? songEnd, 'End')}
            </div>
          </div>
          <LyricsLane
            project={project}
            lyrics={lyrics}
            columns={columns}
            barWidth={barWidth}
            view={{ start: viewport.start * bar, end: viewport.end * bar }}
          />
          {tracks.map((track, index) => {
            const group = groups.find(({ id }) => id === track.groupId);
            const header =
              group && tracks[index - 1]?.groupId !== group.id ? groupRow(group) : undefined;
            if (group && folded.has(group.id)) return header;
            const clips = lanes.get(track.id) ?? [];
            const visible = clips.filter(inView);
            return (
              <Fragment key={track.id}>
                {header}
                <div className="lane-row">
                  <div
                    className="lane-label track-heading"
                    style={{ '--track-color': trackColor(project, track) } as CSSProperties}
                    data-active={activeTrack === track.id || undefined}
                    data-member={group ? '' : undefined}
                    data-open={settingsOpen === track.id || undefined}
                    data-armed={(audio.armed(track.id) && !track.locked) || undefined}
                  >
                    <button
                      type="button"
                      className="track-name"
                      title={`Edit ${track.name}`}
                      aria-pressed={activeTrack === track.id}
                      onClick={() => selectBar(track.id)}
                    >
                      {track.name}
                      {track.locked && ' · Locked'}
                    </button>
                    {settingsToggle(track, 'Track settings')}
                    {actions(track)}
                    {recordingControls(track)}
                    <div className="track-settings" id={`settings-${track.id}`}>
                      <TrackSound track={track} edit={edit} empty={emptyTrack(project, track)} />
                      <NameField
                        key={track.name}
                        name={track.name}
                        disabled={track.locked}
                        save={(name) => edit({ type: 'rename-track', trackId: track.id, name })}
                      />
                      {/* An audio track has no notes, so no editor and no patterns. */}
                      {track.kind !== 'audio' && (
                        <>
                          <Dropdown
                            className="track-editor-select"
                            label={track.name + ' editor'}
                            disabled={track.locked}
                            value={trackEditor(track)}
                            options={(Object.keys(EDITORS) as TrackEditor[]).map((id) => ({
                              value: id,
                              label: EDITORS[id],
                            }))}
                            onChange={(editor) => {
                              if (edit({ type: 'set-track-editor', trackId: track.id, editor }))
                                select(undefined, track.id);
                            }}
                          />
                          <TrackWorkflow track={track} edit={edit} />
                        </>
                      )}
                      <TrackGroup project={project} track={track} edit={edit} />
                      <TrackColor project={project} track={track} edit={edit} />
                      <button
                        type="button"
                        className="track-delete"
                        disabled={track.locked}
                        title={
                          track.locked
                            ? 'Unlock the track to delete it'
                            : 'Delete the track with its clips. Undo brings it back.'
                        }
                        onClick={() => {
                          if (edit({ type: 'delete-track', trackId: track.id }))
                            setSettingsOpen(undefined);
                        }}
                      >
                        <Icon name="remove" />
                        Delete track
                      </button>
                    </div>
                  </div>
                  {track.kind === 'audio' ? (
                    <AudioLane
                      project={project}
                      track={track}
                      columns={columns}
                      barWidth={barWidth}
                      view={{ start: viewport.start * bar, end: viewport.end * bar }}
                      audio={audio.audioTracks}
                      edit={edit}
                      open={() => select(undefined, track.id)}
                    />
                  ) : track.workflow === 'pattern' ? (
                    <div
                      className="lane-clips pattern-lane"
                      style={{ '--track-color': trackColor(project, track) } as CSSProperties}
                    >
                      <PatternLane
                        project={project}
                        track={track}
                        columns={columns}
                        width={barWidth}
                        playhead={playhead}
                        selected={activeTrack === track.id ? selectedBar : undefined}
                        select={selectBar}
                        edit={edit}
                      />
                    </div>
                  ) : (
                    <div
                      className="lane-clips timeline-track"
                      data-track-id={track.id}
                      data-drop={dropTarget === track.id}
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
                              style={{ left: column * barWidth }}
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
                            const loop = patternLoopName(project, track, pattern);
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
                              const end = Math.round((event.clientX - left) / barWidth) * bar;
                              return Math.min(
                                project.durationTicks - item.startTick,
                                Math.max(Math.min(bar, item.durationTicks), end - item.startTick),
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
                                    '--pattern-color': patternColor(project, track, number),
                                  } as CSSProperties
                                }
                              >
                                <button
                                  type="button"
                                  className="lane-clip"
                                  aria-pressed={clipId === item.id}
                                  title={loop}
                                  aria-label={`Select ${track.name} clip at ${barPosition(item.startTick, project.ppq)}${loop ? `, loop ${loop}` : ''}`}
                                  onClick={() => {
                                    if (performance.now() - suppressClipClick.current > 400)
                                      openNotes(item.id, track);
                                  }}
                                  onContextMenu={(event) => {
                                    event.preventDefault();
                                    cancelHold();
                                    const bounds = event.currentTarget.getBoundingClientRect();
                                    showMenu(
                                      item.id,
                                      event.clientX || bounds.left,
                                      event.clientY || bounds.bottom,
                                    );
                                  }}
                                  onPointerDown={(event) => {
                                    if (event.pointerType !== 'touch') return;
                                    const { clientX: x, clientY: y } = event;
                                    cancelHold();
                                    hold.current = {
                                      x,
                                      y,
                                      timer: window.setTimeout(() => {
                                        suppressClipClick.current = performance.now();
                                        showMenu(item.id, x, y);
                                        hold.current = undefined;
                                      }, 500),
                                    };
                                  }}
                                  onPointerMove={(event) => {
                                    if (
                                      hold.current &&
                                      Math.hypot(
                                        event.clientX - hold.current.x,
                                        event.clientY - hold.current.y,
                                      ) > 6
                                    )
                                      cancelHold();
                                  }}
                                  onPointerUp={cancelHold}
                                  onPointerCancel={cancelHold}
                                  onKeyDown={(event) => {
                                    if (
                                      (event.shiftKey && event.key === 'F10') ||
                                      event.key === 'ContextMenu'
                                    ) {
                                      event.preventDefault();
                                      const bounds = event.currentTarget.getBoundingClientRect();
                                      showMenu(item.id, bounds.left, bounds.bottom);
                                      return;
                                    }
                                    if (!event.altKey || readonly) return;
                                    const direction =
                                      event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
                                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                                      event.preventDefault();
                                      moveClip(item, track, item.startTick + direction * bar);
                                    } else if (
                                      event.key === 'ArrowUp' ||
                                      event.key === 'ArrowDown'
                                    ) {
                                      event.preventDefault();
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
                                    loop={loop}
                                  />
                                </button>
                                <button
                                  type="button"
                                  disabled={readonly}
                                  className="clip-touch-move"
                                  aria-label={`Drag ${track.name} clip`}
                                  onPointerDown={(event) => {
                                    if (event.button !== 0) return;
                                    const lane = event.currentTarget.closest('.timeline-track');
                                    if (!lane) return;
                                    moveStart.current = {
                                      x: event.clientX,
                                      y: event.clientY,
                                      offset:
                                        event.clientX -
                                        lane.getBoundingClientRect().left -
                                        (item.startTick / bar) * barWidth,
                                    };
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                  }}
                                  onPointerMove={(event) => {
                                    if (
                                      !moveStart.current ||
                                      !event.currentTarget.hasPointerCapture(event.pointerId)
                                    )
                                      return;
                                    const lane = document
                                      .elementFromPoint(event.clientX, event.clientY)
                                      ?.closest<HTMLElement>('.timeline-track');
                                    setDropTarget(lane?.dataset.trackId);
                                  }}
                                  onPointerUp={(event) => {
                                    const start = moveStart.current;
                                    moveStart.current = undefined;
                                    setDropTarget(undefined);
                                    if (
                                      !start ||
                                      Math.hypot(event.clientX - start.x, event.clientY - start.y) <
                                        5
                                    )
                                      return;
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
                                          (event.clientX -
                                            lane.getBoundingClientRect().left -
                                            start.offset) /
                                            barWidth +
                                            0.5,
                                        ) * bar,
                                      );
                                    setDropTarget(undefined);
                                  }}
                                  onPointerCancel={() => {
                                    moveStart.current = undefined;
                                    setDropTarget(undefined);
                                  }}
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
                                      item.durationTicks + (event.key === 'ArrowLeft' ? -bar : bar),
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
                        <span className="lane-overflow">More clips overlap in this range.</span>
                      )}
                    </div>
                  )}
                </div>
                {automationRow(track)}
              </Fragment>
            );
          })}
          {groups.filter(({ id }) => !groupTracks(tracks, id).length).map(groupRow)}
        </div>
      </div>
      {menu && picked && pickedTrack && (
        <div
          ref={menuRef}
          role="dialog"
          aria-label="Clip actions"
          className="clip-context-menu"
          style={{ left: menu.x, top: menu.y }}
        >
          <button
            type="button"
            disabled={
              pickedTrack.locked || duplicateAt + picked.durationTicks > project.durationTicks
            }
            onClick={() => {
              const next = edit({
                type: 'duplicate-clip',
                clipId: picked.id,
                startTick: duplicateAt,
              });
              const created = next?.clips.at(-1);
              if (created) select(created.id, created.trackId);
              setMenu(undefined);
            }}
          >
            Duplicate pattern
          </button>
          <button
            type="button"
            disabled={pickedTrack.locked}
            onClick={() => {
              if (
                window.confirm(
                  'Remove this clip from the timeline? Its pattern stays available.',
                ) &&
                edit({ type: 'delete-clip', clipId: picked.id }) &&
                picked.id === clipId
              )
                select(undefined, picked.trackId);
              setMenu(undefined);
            }}
          >
            Remove clip
          </button>
        </div>
      )}
      <TimelineOverview
        region={region}
        project={project}
        bars={canvasBars}
        barWidth={barWidth}
        playhead={playhead}
        songEnd={songEnd}
        show={showBars}
      />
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
                <Dropdown<string>
                  name="pattern"
                  ref={patternSelect}
                  options={[
                    { value: '', label: 'New empty pattern' },
                    ...project.patterns.flatMap((pattern, i) => {
                      if (!compatible(project, pattern, destination)) return [];
                      const loop = patternLoopName(project, destination, pattern);
                      return [
                        {
                          value: pattern.id,
                          label: `Pattern ${i + 1}${loop ? ` · ${loop}` : ''} (${pattern.notes.length} notes)`,
                        },
                      ];
                    }),
                  ]}
                />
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

export function ArrangementEditor({
  audio,
  lyrics,
  loopBars,
  setLoopBars,
  playhead,
  selectedBar,
  selectBar,
  activeTrack,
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
    <section className="arrangement-panel" aria-label="Arrangement">
      <Timeline
        audio={audio}
        lyrics={lyrics}
        loopBars={loopBars}
        setLoopBars={setLoopBars}
        playhead={playhead}
        selectedBar={selectedBar}
        selectBar={selectBar}
        activeTrack={activeTrack}
        project={project}
        clipId={clip?.id}
        select={select}
        edit={edit}
        openNotes={openNotes}
      />
      {!project.tracks.length && <p>Add a track to start arranging.</p>}
    </section>
  );
}
