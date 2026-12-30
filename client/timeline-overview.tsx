import { memo, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, RefObject } from 'react';
import type { Project } from '../shared/project.js';
import { MAX_BAR_WIDTH, MIN_BAR_WIDTH, timelineLanes } from './timeline-zoom.js';
import { trackColor } from './track-controls.js';

/** Every clip of the song as one block in the color of its track */
const SongPicture = memo(function SongPicture({
  project,
  bars,
}: {
  project: Project;
  bars: number;
}) {
  const bar = project.ppq * 4;
  const rows = new Map(project.tracks.map((track, index) => [track.id, { track, index }]));
  return (
    <svg
      viewBox={`0 0 ${bars} ${Math.max(1, project.tracks.length)}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {[...project.clips, ...(project.audioClips ?? [])].map((clip) => {
        const row = rows.get(clip.trackId);
        return (
          row && (
            <rect
              key={clip.id}
              x={clip.startTick / bar}
              y={row.index + 0.12}
              width={clip.durationTicks / bar}
              height={0.76}
              fill={trackColor(project, row.track)}
            />
          )
        );
      })}
    </svg>
  );
});

/**
 * The whole song in small, with a window around the visible bars. Drag the window to scroll and
 * its edges to zoom.
 */
export function TimelineOverview({
  region,
  project,
  bars,
  barWidth,
  playhead,
  songEnd,
  show,
}: {
  region: RefObject<HTMLDivElement | null>;
  project: Project;
  bars: number;
  barWidth: number;
  playhead: number;
  songEnd: number;
  /** Show a number of bars, and keep one edge of the view in place */
  show: (visible: number, keep: { edge: 'left' | 'right'; bar: number }) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ start: 0, bars });
  // The distance in bars from the pointer to what it drags
  const grab = useRef(0);

  useEffect(() => {
    const element = region.current;
    if (!element) return;
    function update() {
      const { width } = timelineLanes(element!);
      setView({ start: element!.scrollLeft / barWidth, bars: width / barWidth });
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, [region, barWidth]);

  const start = Math.min(view.start, bars);
  const end = Math.min(bars, view.start + view.bars);
  const percent = (bar: number) => `${(bar / bars) * 100}%`;

  function barAt(event: PointerEvent) {
    const { left, width } = track.current!.getBoundingClientRect();
    return ((event.clientX - left) / width) * bars;
  }
  function scrollTo(bar: number) {
    if (region.current) region.current.scrollLeft = bar * barWidth;
  }
  function zoomTo(edge: 'left' | 'right', bar: number) {
    const span = view.bars * barWidth;
    const visible = Math.max(
      span / MAX_BAR_WIDTH,
      Math.min(span / MIN_BAR_WIDTH, edge === 'left' ? end - bar : bar - start),
    );
    show(visible, edge === 'left' ? { edge: 'right', bar: end } : { edge: 'left', bar: start });
  }

  function edge(side: 'left' | 'right', bar: number) {
    return (
      <button
        type="button"
        className="overview-edge"
        data-side={side}
        aria-label={side === 'left' ? 'First visible bar' : 'Last visible bar'}
        title="Drag to zoom, or use Left and Right"
        style={{ left: percent(bar) }}
        onPointerDown={(event) => {
          event.stopPropagation();
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          grab.current = barAt(event) - bar;
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            zoomTo(side, barAt(event) - grab.current);
        }}
        onKeyDown={(event) => {
          const direction = arrow(event);
          if (direction) zoomTo(side, bar + direction * Math.max(1, view.bars / 8));
        }}
      />
    );
  }

  return (
    <div className="timeline-overview" role="group" aria-label="Song overview and zoom">
      <div
        ref={track}
        className="overview-track"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const bar = barAt(event);
          // Outside the window, the view jumps under the pointer first.
          const inside = bar >= start && bar <= end;
          grab.current = inside ? bar - start : view.bars / 2;
          if (!inside) scrollTo(bar - grab.current);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            scrollTo(barAt(event) - grab.current);
        }}
      >
        <SongPicture project={project} bars={bars} />
        <span className="overview-outside" style={{ left: percent(songEnd) }} />
        <span className="overview-playhead" style={{ left: percent(playhead - 1) }} />
        <button
          type="button"
          className="overview-window"
          aria-label={`Visible bars ${Math.floor(start) + 1} to ${Math.ceil(end)}`}
          title="Drag to scroll, or use Left and Right"
          style={{ left: percent(start), width: percent(end - start) }}
          onKeyDown={(event) => {
            const direction = arrow(event);
            if (direction) scrollTo(start + direction * Math.max(1, view.bars / 8));
          }}
        />
        {edge('left', start)}
        {edge('right', end)}
      </div>
    </div>
  );
}

function arrow(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return 0;
  event.preventDefault();
  return event.key === 'ArrowLeft' ? -1 : 1;
}
