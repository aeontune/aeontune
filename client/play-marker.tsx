import { useEffect, useRef } from 'react';
import type { CSSProperties, RefObject } from 'react';
import type { TimelineAudio } from './playback.js';

/** Narrower beats than this are too close to tell apart, so the marker goes to bars. */
const MIN_BEAT_WIDTH = 6;

/** The step of the play marker on a timeline: a beat, or a bar when the beats are narrow */
export const markerStep = (barWidth: number, ppq: number) =>
  barWidth / 4 >= MIN_BEAT_WIDTH ? ppq : ppq * 4;

/** The tick of the song under a place of the ruler, on a beat or a bar and inside the song */
export function markerTick(x: number, barWidth: number, ppq: number, duration: number) {
  const step = markerStep(barWidth, ppq);
  const last = Math.floor(Math.max(0, duration - 1) / step) * step;
  const tick = Math.round(((x / barWidth) * ppq * 4) / step) * step;
  return Math.max(0, Math.min(last, tick));
}

/** A place in the song as its bar and beat, counted from 1 */
export function barAndBeat(tick: number, ppq: number) {
  return `Bar ${Math.floor(tick / (ppq * 4)) + 1}, beat ${(Math.floor(tick / ppq) % 4) + 1}`;
}

type Audio = Pick<TimelineAudio, 'position' | 'cursor' | 'seek' | 'playing' | 'previewing'>;

/**
 * The play marker of the timeline: a line over the lanes at the tick that plays, or where the
 * song starts to play, with a grip in the ruler. Drag the grip, or use the arrow keys, to move it.
 */
export function PlayMarker({
  audio,
  ruler,
  barWidth,
  ppq,
  duration,
}: {
  audio: Audio;
  /** The ruler, whose left edge is the start of the song */
  ruler: RefObject<HTMLElement | null>;
  barWidth: number;
  ppq: number;
  duration: number;
}) {
  const line = useRef<HTMLDivElement>(null);
  const latest = useRef(audio);
  useEffect(() => {
    latest.current = audio;
  });
  const bar = ppq * 4;
  // A pattern that plays alone is not a place in the song.
  const shown = (from: Audio) => (from.previewing ? undefined : from.position()) ?? from.cursor;
  const place = (tick: number) => `${(tick / bar) * barWidth}px`;
  const tick = shown(audio);

  // The line follows the audio clock between the renders of the timeline.
  const moving = audio.playing && !audio.previewing;
  useEffect(() => {
    if (!moving) return;
    let frame = requestAnimationFrame(function draw() {
      line.current?.style.setProperty('--at', place(shown(latest.current)));
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [moving, barWidth, bar]);

  const step = markerStep(barWidth, ppq);
  const move = (next: number) => {
    const last = Math.floor(Math.max(0, duration - 1) / step) * step;
    const to = Math.max(0, Math.min(last, next));
    if (to !== shown(latest.current)) latest.current.seek(to);
  };
  const atPointer = (clientX: number) =>
    markerTick(
      clientX - (ruler.current?.getBoundingClientRect().left ?? 0),
      barWidth,
      ppq,
      duration,
    );

  return (
    <div ref={line} className="play-marker" style={{ '--at': place(tick) } as CSSProperties}>
      <button
        type="button"
        className="play-marker-grip"
        role="slider"
        aria-label="Play position"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, duration - 1)}
        aria-valuenow={tick}
        aria-valuetext={barAndBeat(tick, ppq)}
        title="Play position: drag, or use Left and Right"
        onPointerDown={(event) => {
          if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            move(atPointer(event.clientX));
        }}
        onKeyDown={(event) => {
          const from = Math.floor(shown(latest.current) / step) * step;
          const jump = event.shiftKey ? bar : step;
          const to =
            event.key === 'ArrowLeft'
              ? from - jump
              : event.key === 'ArrowRight'
                ? from + jump
                : event.key === 'PageUp'
                  ? from - bar
                  : event.key === 'PageDown'
                    ? from + bar
                    : event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? duration
                        : undefined;
          if (to === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          move(to);
        }}
      />
    </div>
  );
}
