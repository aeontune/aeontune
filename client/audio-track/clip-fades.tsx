import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import {
  compiledLevel,
  longestFade,
  secondsPerTick,
  withFittingFades,
} from '../../shared/clip-level.js';
import type { AudioClipLevel } from '../../shared/clip-level.js';
import type { AudioAsset, AudioClip, Project } from '../../shared/project.js';

/** A narrower clip has no room for the handles. The Note editor panel still sets its fades. */
const MIN_WIDTH = 76;
const HANDLE = 14;
/** The grip and the edges of a clip, which the handles of short fades stand beside */
const LEFT = 27;
const RIGHT = 17;

type Edge = 'in' | 'out';
const FADE = { in: 'fadeInTicks', out: 'fadeOutTicks' } as const;

export const fadeText = (project: Project, ticks: number) =>
  ticks ? `${Number((ticks * secondsPerTick(project)).toFixed(2))} s` : 'none';

/** The fade after a key, or nothing for another key. Left and Right move the handle on the clip. */
export function fadeAfterKey(
  { key, shiftKey }: Pick<KeyboardEvent, 'key' | 'shiftKey'>,
  edge: Edge,
  ticks: number,
  longest: number,
  ppq: number,
) {
  const step = shiftKey ? ppq / 48 : ppq / 4;
  const inwards = edge === 'in' ? 'ArrowRight' : 'ArrowLeft';
  const outwards = edge === 'in' ? 'ArrowLeft' : 'ArrowRight';
  const next =
    key === 'ArrowUp' || key === inwards
      ? ticks + step
      : key === 'ArrowDown' || key === outwards
        ? ticks - step
        : key === 'Home'
          ? 0
          : key === 'End'
            ? longest
            : undefined;
  return next === undefined ? undefined : Math.max(0, Math.min(longest, next));
}

/**
 * The fades of a clip, drawn over it, with a handle for each at its upper corner. A handle is
 * dragged to where the fade ends inside the clip. A fade stops where the other one begins.
 */
export function ClipFades({
  project,
  clip,
  asset,
  width,
  locked,
  commit,
}: {
  project: Project;
  clip: AudioClip;
  asset: AudioAsset;
  /** The width of the clip on the page in pixels */
  width: number;
  locked: boolean;
  commit: (level: AudioClipLevel) => void;
}) {
  const drag = useRef<{ x: number; ticks: number; next: number }>(undefined);
  const [draft, setDraft] = useState<AudioClipLevel>();
  const shown = withFittingFades({ ...clip, ...draft });
  const { fadeIn = 0, fadeOut = 0, fadeEnd = 0 } = compiledLevel(project, asset, shown);
  const length = clip.durationTicks;

  function handle(edge: Edge) {
    const field = FADE[edge];
    const ticks = shown[field] ?? 0;
    const longest = longestFade(clip, edge);
    const inset = (ticks / length) * width - HANDLE / 2;
    const place =
      edge === 'in'
        ? Math.max(LEFT, Math.min(width - RIGHT - 2 * HANDLE, inset))
        : Math.max(RIGHT, Math.min(width - LEFT - 2 * HANDLE, inset));
    const name = edge === 'in' ? 'Fade in' : 'Fade out';
    const end = () => {
      drag.current = undefined;
      setDraft(undefined);
    };
    return (
      <button
        type="button"
        role="slider"
        className="clip-fade"
        disabled={locked}
        style={edge === 'in' ? { left: place } : { right: place }}
        aria-label={`${name} of ${asset.name}`}
        aria-valuemin={0}
        aria-valuemax={longest}
        aria-valuenow={ticks}
        aria-valuetext={fadeText(project, ticks)}
        title={`${name}: ${fadeText(project, ticks)}. Drag it, or use the arrow keys. Home removes it.`}
        onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, ticks, next: ticks };
        }}
        onPointerMove={(event) => {
          const from = drag.current;
          if (!from) return;
          const moved = (event.clientX - from.x) * (edge === 'in' ? 1 : -1);
          from.next = Math.max(
            0,
            Math.min(longest, Math.round(from.ticks + (moved / width) * length)),
          );
          setDraft({ [field]: from.next });
        }}
        onPointerUp={() => {
          const from = drag.current;
          end();
          if (from && from.next !== from.ticks) commit({ [field]: from.next });
        }}
        onPointerCancel={end}
        // A drag that something else took over leaves the fade as it was.
        onLostPointerCapture={end}
        onKeyDown={(event) => {
          const next = fadeAfterKey(event, edge, ticks, longest, project.ppq);
          if (next === undefined) return;
          event.preventDefault();
          if (next !== ticks) commit({ [field]: next });
        }}
      />
    );
  }

  return (
    <>
      {(fadeIn > 0 || fadeOut > 0) && (
        <svg
          className="clip-fades"
          viewBox={`0 0 ${length} 100`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {fadeIn > 0 && (
            <>
              <path d={`M0 0H${fadeIn}L0 100Z`} />
              <line x1={0} y1={100} x2={fadeIn} y2={0} />
            </>
          )}
          {fadeOut > 0 && (
            <>
              <path d={`M${fadeEnd - fadeOut} 0H${length}V100H${fadeEnd}Z`} />
              <line x1={fadeEnd - fadeOut} y1={0} x2={fadeEnd} y2={100} />
            </>
          )}
        </svg>
      )}
      {width >= MIN_WIDTH && (
        <>
          {handle('in')}
          {handle('out')}
        </>
      )}
    </>
  );
}
