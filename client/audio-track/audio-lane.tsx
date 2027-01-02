import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { audioFrames, movedAudioClip, trimAudioClip } from '../../shared/audio-clips.js';
import type { AudioClipPlacement } from '../../shared/project-edits.js';
import type { AudioAsset, AudioClip, Project, ProjectTrack } from '../../shared/project.js';
import { barPosition, editorId } from '../editor-controls.js';
import { dbToGain, withFittingFades } from '../../shared/clip-level.js';
import { trackColor } from '../track-controls.js';
import type { EditProject } from '../editor-controls.js';
import { ClipFades } from './clip-fades.js';
import { AUDIO_FILE_ACCEPT } from './import.js';
import type { AudioTracks } from './use-audio-tracks.js';

/** The widest drawing of a clip in pixels. A longer clip stretches its drawing. */
const MAX_WAVE_COLUMNS = 2048;

/** Clips that overlap stand below each other, as the clips of patterns do. */
export function clipLines<T extends { startTick: number; durationTicks: number }>(
  clips: readonly T[],
): T[][] {
  const lines: { end: number; items: T[] }[] = [];
  for (const clip of [...clips].sort((a, b) => a.startTick - b.startTick)) {
    const line = lines.find(({ end }) => end <= clip.startTick);
    if (line) {
      line.end = clip.startTick + clip.durationTicks;
      line.items.push(clip);
    } else lines.push({ end: clip.startTick + clip.durationTicks, items: [clip] });
  }
  return lines.map(({ items }) => items);
}

/** The outline of the part of a recording that a clip plays */
export function Waveform({
  audio,
  asset,
  fromFrame,
  toFrame,
  width,
  gain = 1,
}: {
  audio: AudioTracks;
  asset: AudioAsset;
  fromFrame: number;
  toFrame: number;
  /** The width of the clip on the page in pixels */
  width: number;
  /** The gain of the clip, which the drawing shows */
  gain?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = audio.state(asset.id);
  const columns = Math.max(1, Math.min(MAX_WAVE_COLUMNS, Math.round(width)));
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const height = 40;
    element.width = columns;
    element.height = height;
    context.clearRect(0, 0, columns, height);
    context.fillStyle = getComputedStyle(element).color;
    const peaks = audio.outline(asset, fromFrame, toFrame, columns);
    const middle = height / 2;
    peaks.forEach((peak, column) => {
      // A silent stretch still shows a line, so that the clip does not look empty.
      const reach = Math.max(0.5, Math.min(1, peak * gain) * middle);
      context.fillRect(column, middle - reach, 1, reach * 2);
    });
    // The state is here because the fine outline arrives with the decoded recording.
  }, [audio, asset, fromFrame, toFrame, columns, gain, state]);
  return <canvas ref={canvas} className="audio-wave" aria-hidden="true" />;
}

const seconds = (value: number) =>
  value >= 60
    ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`
    : `${value.toFixed(1)} s`;

export function clipSeconds(project: Project, asset: AudioAsset, clip: AudioClip) {
  return seconds(
    Math.min(audioFrames(project, asset, clip.durationTicks), asset.frames - clip.offsetFrames) /
      asset.sampleRate,
  );
}

/**
 * The lane of an audio track on the timeline: its clips with their waveforms. An empty bar
 * imports a file there, a file dropped on the lane lands on the bar under it, and a clip moves by
 * its grip, also to another audio track, and is cut at either end by its edges. Clips snap to
 * beats. The handles at the upper corners of a clip set its fades. Several files at once get an
 * audio track each.
 */
export function AudioLane({
  project,
  track,
  columns,
  barWidth,
  view,
  audio,
  edit,
  open,
}: {
  project: Project;
  track: ProjectTrack;
  /** The bars in view, from 0 */
  columns: readonly number[];
  barWidth: number;
  /** The ticks in view */
  view: { start: number; end: number };
  audio: AudioTracks;
  edit: EditProject;
  /** Show the track in the editor panel */
  open: () => void;
}) {
  const bar = project.ppq * 4;
  const beat = project.ppq;
  const pixels = (ticks: number) => (ticks / bar) * barWidth;
  const assets = new Map((project.audio ?? []).map((asset) => [asset.id, asset]));
  const clips = (project.audioClips ?? []).filter(({ trackId }) => trackId === track.id);
  const visible = clips.filter(
    ({ startTick, durationTicks }) =>
      startTick < view.end && startTick + durationTicks > view.start,
  );
  const [drag, setDrag] = useState<{ id: string; placement: AudioClipPlacement }>();
  const [dropping, setDropping] = useState(false);
  const [selected, setSelected] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const pickTick = useRef(0);
  const grip = useRef<{ x: number; offset: number } | undefined>(undefined);
  const recording = audio.recording === track.id;

  const tickAt = (lane: Element, clientX: number, snap: number = beat) =>
    Math.round((((clientX - lane.getBoundingClientRect().left) / barWidth) * bar) / snap) * snap;

  function commit(clip: AudioClip, placement: AudioClipPlacement) {
    if (
      placement.trackId === clip.trackId &&
      placement.startTick === clip.startTick &&
      placement.durationTicks === clip.durationTicks &&
      placement.offsetFrames === clip.offsetFrames
    )
      return;
    edit({ type: 'update-audio-clip', clipId: clip.id, placement });
  }

  function trimHandle(clip: AudioClip, asset: AudioAsset, edge: 'start' | 'end') {
    const at = (event: PointerEvent<HTMLButtonElement>) => {
      const lane = event.currentTarget.closest('.audio-lane');
      return lane && trimAudioClip(project, clip, asset, edge, tickAt(lane, event.clientX));
    };
    const step = (direction: number) =>
      commit(
        clip,
        trimAudioClip(
          project,
          clip,
          asset,
          edge,
          (edge === 'start' ? clip.startTick : clip.startTick + clip.durationTicks) +
            direction * beat,
        ),
      );
    return (
      <button
        type="button"
        disabled={track.locked}
        // Both edges are handles of the timeline, which does not scroll under them.
        className={edge === 'start' ? 'clip-resize clip-trim-start' : 'clip-resize'}
        draggable={false}
        aria-label={`${edge === 'start' ? 'Start' : 'End'} of ${asset.name} at ${barPosition(clip.startTick, project.ppq)}`}
        title={`Drag to cut the ${edge} of the clip, or use Left and Right`}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const placement = at(event);
          if (placement) setDrag({ id: clip.id, placement });
        }}
        onPointerUp={(event) => {
          const placement = drag?.id === clip.id ? at(event) : undefined;
          setDrag(undefined);
          if (placement) commit(clip, placement);
        }}
        onPointerCancel={() => setDrag(undefined)}
        // A drag that something else took over leaves the clip as it was.
        onLostPointerCapture={() => setDrag(undefined)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          step(event.key === 'ArrowLeft' ? -1 : 1);
        }}
      >
        ⋮
      </button>
    );
  }

  return (
    <div
      className="lane-clips timeline-track audio-lane"
      data-track-id={track.id}
      data-drop={dropping}
      data-recording={recording || undefined}
      onDragOver={(event) => {
        if (track.locked || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        setDropping(false);
        const files = [...event.dataTransfer.files];
        if (track.locked || !files.length) return;
        event.preventDefault();
        const tick = Math.max(0, tickAt(event.currentTarget, event.clientX, bar));
        open();
        void audio.importFiles(track, files, Math.floor(tick / bar) * bar);
      }}
    >
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={AUDIO_FILE_ACCEPT}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          void audio.importFiles(track, files, pickTick.current);
        }}
      />
      <div className="timeline-slots">
        {columns.map((column) => {
          const tick = column * bar;
          const empty = !visible.some(
            (clip) => clip.startTick < tick + bar && clip.startTick + clip.durationTicks > tick,
          );
          return empty && tick < project.durationTicks && !track.locked ? (
            <button
              type="button"
              key={tick}
              style={{ left: column * barWidth }}
              aria-label={`Import audio on ${track.name} at bar ${column + 1}`}
              title="Import MP3 or WAV files here. Several files get an audio track each."
              onClick={() => {
                pickTick.current = tick;
                open();
                picker.current?.click();
              }}
            >
              +
            </button>
          ) : null;
        })}
      </div>
      {clipLines(visible).map((line, index) => (
        <div className="lane-line" key={index}>
          {line.map((clip) => {
            const asset = assets.get(clip.audioId);
            if (!asset) return null;
            const shown = drag?.id === clip.id ? { ...clip, ...drag.placement } : clip;
            const state = audio.state(asset.id);
            const width = pixels(shown.durationTicks);
            const move = (tick: number, trackId = clip.trackId) =>
              commit(clip, movedAudioClip(project, clip, trackId, tick));
            return (
              <div
                key={clip.id}
                className="lane-clip-frame audio-clip"
                data-state={state}
                style={
                  {
                    left: pixels(shown.startTick),
                    width,
                    '--pattern-color': trackColor(project, track),
                  } as CSSProperties
                }
              >
                <button
                  type="button"
                  className="lane-clip"
                  aria-pressed={selected === clip.id}
                  aria-label={`${asset.name} on ${track.name} at ${barPosition(clip.startTick, project.ppq)}${state === 'missing' ? ', its sound is not in this browser' : ''}`}
                  title={
                    state === 'missing'
                      ? `${asset.name}: its sound is not in this browser`
                      : `${asset.name}. Alt and the arrows move it, Delete removes it.`
                  }
                  onClick={() => {
                    setSelected(clip.id);
                    open();
                  }}
                  onKeyDown={(event) => {
                    if (track.locked) return;
                    if (event.key === 'Delete' || event.key === 'Backspace') {
                      event.preventDefault();
                      edit({ type: 'delete-audio-clip', clipId: clip.id });
                    } else if (
                      event.altKey &&
                      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
                    ) {
                      event.preventDefault();
                      move(clip.startTick + (event.key === 'ArrowLeft' ? -beat : beat));
                    }
                  }}
                >
                  <Waveform
                    audio={audio}
                    asset={asset}
                    fromFrame={shown.offsetFrames}
                    toFrame={shown.offsetFrames + audioFrames(project, asset, shown.durationTicks)}
                    width={width}
                    gain={dbToGain(clip.gainDb ?? 0)}
                  />
                  <small>
                    {asset.name}
                    {state === 'missing' && ' · Missing'}
                    {state === 'loading' && ' · Loading'}
                  </small>
                </button>
                <button
                  type="button"
                  disabled={track.locked}
                  className="clip-touch-move"
                  aria-label={`Drag ${asset.name}`}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    const lane = event.currentTarget.closest('.audio-lane');
                    if (!lane) return;
                    grip.current = {
                      x: event.clientX,
                      offset:
                        event.clientX - lane.getBoundingClientRect().left - pixels(clip.startTick),
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => {
                    const start = grip.current;
                    const lane = event.currentTarget.closest('.audio-lane');
                    if (!start || !lane || Math.abs(event.clientX - start.x) < 4) return;
                    setDrag({
                      id: clip.id,
                      placement: movedAudioClip(
                        project,
                        clip,
                        clip.trackId,
                        tickAt(lane, event.clientX - start.offset),
                      ),
                    });
                  }}
                  onPointerUp={(event) => {
                    const start = grip.current;
                    grip.current = undefined;
                    setDrag(undefined);
                    // The lane under the pointer takes the clip, if it is an audio track.
                    const lane = document
                      .elementFromPoint(event.clientX, event.clientY)
                      ?.closest<HTMLElement>('.audio-lane');
                    const target = project.tracks.find(({ id }) => id === lane?.dataset.trackId);
                    if (!start || !lane || !target || target.locked) return;
                    if (Math.abs(event.clientX - start.x) < 4 && target.id === clip.trackId) return;
                    move(tickAt(lane, event.clientX - start.offset), target.id);
                  }}
                  onPointerCancel={() => {
                    grip.current = undefined;
                    setDrag(undefined);
                  }}
                  onLostPointerCapture={() => {
                    grip.current = undefined;
                    setDrag(undefined);
                  }}
                >
                  ⠿
                </button>
                <ClipFades
                  project={project}
                  clip={withFittingFades(shown)}
                  asset={asset}
                  width={width}
                  locked={track.locked}
                  commit={(level) => edit({ type: 'set-audio-clip-level', clipId: clip.id, level })}
                />
                {trimHandle(clip, asset, 'start')}
                {trimHandle(clip, asset, 'end')}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** A copy of a clip right after it, or nothing where the project has no room for it */
export function duplicateAudioClip(project: Project, clip: AudioClip) {
  const startTick = clip.startTick + clip.durationTicks;
  if (startTick >= project.durationTicks) return undefined;
  return {
    type: 'add-audio-clip' as const,
    clip: withFittingFades({
      ...clip,
      id: editorId('audio-clip'),
      takeGroupId: undefined,
      takeEnabled: undefined,
      startTick,
      durationTicks: Math.min(clip.durationTicks, project.durationTicks - startTick),
    }),
  };
}
