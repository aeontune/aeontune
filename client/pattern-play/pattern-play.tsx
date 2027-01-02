import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import type { PatternPlay, Slot, SlotState } from '../../shared/pattern-play.js';
import { patternBank, patternNumbers } from '../../shared/pattern-workflow.js';
import type { TrackMix } from '../../shared/project-edits.js';
import type { Project, ProjectTrack } from '../../shared/project.js';
import { patternLoopName } from '../../shared/sampler.js';
import { Icon } from '../icons.js';
import { patternColor, trackColor } from '../track-controls.js';
import { beatsLabel, lengthLabel, placeLabel, slotName } from './labels.js';

/**
 * All that a performance does, by the IDs of tracks and patterns, which stay the same. The buttons
 * use these, and so can a controller.
 */
export interface LiveActions {
  /** Start everything that is staged. */
  play: () => void;
  /** Play a pattern, or Empty with null, when the cycle of the track ends. */
  launch: (trackId: string, slot: Slot) => void;
  /** Take back what waits on a track. */
  cancel: (trackId: string) => void;
  /** End the loop of a track now. */
  stop: (trackId: string) => void;
  stopAll: () => void;
  /** Change the channel of a track for this performance. */
  mix: (trackId: string, mix: Partial<TrackMix>) => void;
}

interface Live {
  play: PatternPlay;
  actions: LiveActions;
  /** The tick of the transport that is heard, or -1 before it runs */
  tick: () => number;
  running: boolean;
}

/** What only a switch changes, and not each tick */
const switched = ({ playing, next }: SlotState) =>
  JSON.stringify([playing && [playing.slot, playing.length], next]);

/** The launch grid: a column of slots for each track that has patterns */
export function PatternPlayView({
  project,
  exit,
  ...live
}: Live & {
  /** The project with the mix of the performance */
  project: Project;
  exit: () => void;
}) {
  const tracks = project.tracks.filter(({ kind }) => kind !== 'audio');
  return (
    <section className="pattern-play" aria-labelledby="pattern-play-heading">
      <header className="panel-bar">
        <h3 id="pattern-play-heading">Pattern Play</h3>
        <button type="button" onClick={exit}>
          Back to the arrangement
        </button>
      </header>
      <p className="pattern-play-hint">
        {live.running
          ? 'A chosen pattern starts when the one that plays ends. The mix lasts until you leave.'
          : 'Choose a pattern for each track, then press play to start them together.'}
      </p>
      <div className="pattern-play-grid" role="region" aria-label="Patterns to play" tabIndex={0}>
        {tracks.map((track) => (
          <PatternColumn key={track.id} project={project} track={track} {...live} />
        ))}
      </div>
    </section>
  );
}

function PatternColumn({
  project,
  track,
  play,
  actions,
  tick,
  running,
}: Live & { project: Project; track: ProjectTrack }) {
  const slots = useMemo(() => {
    const bank = patternBank(project, track.id);
    // The same numbers as on the clips: a timeline track counts through the whole project.
    const numbers =
      track.workflow === 'pattern'
        ? patternNumbers(bank)
        : new Map(project.patterns.map(({ id }, index) => [id, index + 1]));
    return bank
      .map((pattern) => ({
        id: pattern.id,
        number: numbers.get(pattern.id)!,
        length: pattern.lengthTicks,
        loop: patternLoopName(project, track, pattern),
      }))
      .sort((a, b) => a.number - b.number);
  }, [project, track]);
  // A choice draws the column again, and so does the moment at which a track switches.
  useSyncExternalStore(play.subscribe, play.version);
  const [, redraw] = useState('');
  const column = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLSpanElement>(null);
  const wait = useRef<HTMLSpanElement>(null);
  const { ppq } = project;
  const state = play.state(track.id, tick());

  useEffect(() => {
    let frame = 0;
    const paint = () => {
      const now = tick();
      const state = play.state(track.id, now);
      const { playing, next } = state;
      column.current?.style.setProperty(
        '--progress',
        playing ? (playing.position / playing.length).toFixed(4) : '0',
      );
      const text = (element: HTMLElement | null, value: string) => {
        if (element && element.textContent !== value) element.textContent = value;
      };
      text(place.current, playing ? placeLabel(playing, ppq) : '');
      text(wait.current, next ? (now < 0 ? 'on play' : beatsLabel(next.at - now, ppq)) : '');
      redraw(switched(state));
      if (running) frame = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frame);
  });

  const nameOf = (slot: Slot) => slotName(slots.find(({ id }) => id === slot)?.number);
  const { playing, next } = state;

  function slot(id: Slot, name: string, length: number, color?: string, loop?: string) {
    const plays = playing?.slot === id;
    const waits = next?.slot === id;
    const status = plays ? 'playing' : waits ? 'queued' : 'stopped';
    return (
      <button
        key={id ?? 'empty'}
        type="button"
        className="pattern-slot"
        data-state={status}
        aria-label={`${name}, ${lengthLabel(length, ppq)}, ${status}`}
        title={waits ? 'Take back' : undefined}
        style={color ? ({ '--pattern-color': color } as CSSProperties) : undefined}
        onClick={() => (waits ? actions.cancel(track.id) : actions.launch(track.id, id))}
      >
        <strong>{name}</strong>
        <small>{loop ?? lengthLabel(length, ppq)}</small>
        {plays && <span className="pattern-slot-progress" aria-hidden="true" />}
      </button>
    );
  }

  return (
    <div
      ref={column}
      className="pattern-column"
      role="group"
      aria-label={track.name}
      style={{ '--track-color': trackColor(project, track) } as CSSProperties}
    >
      <div className="pattern-column-head">
        <strong title={track.name}>{track.name}</strong>
        <div className="mix-switches">
          {(
            [
              ['Mute', 'muted'],
              ['Solo', 'solo'],
            ] as const
          ).map(([label, key]) => (
            <button
              key={key}
              type="button"
              className="icon-button"
              aria-label={`${label} ${track.name}`}
              title={label}
              data-switch={label.toLowerCase()}
              aria-pressed={track[key]}
              onClick={() => actions.mix(track.id, { [key]: !track[key] })}
            >
              {label[0]}
            </button>
          ))}
          <button
            type="button"
            className="icon-button"
            aria-label={`Stop ${track.name}`}
            title="Stop this track now"
            disabled={!playing && !next}
            onClick={() => actions.stop(track.id)}
          >
            <Icon name="stop" />
          </button>
        </div>
        <dl className="pattern-column-state">
          <div data-state={playing ? 'playing' : undefined}>
            <dt>Playing</dt>
            <dd>
              <span>{playing ? nameOf(playing.slot) : 'Stopped'}</span> <span ref={place} />
            </dd>
          </div>
          <div data-state={next ? 'queued' : undefined}>
            <dt>Next</dt>
            <dd>
              <span>{next ? nameOf(next.slot) : '–'}</span> <span ref={wait} />
            </dd>
            {next && (
              <button
                type="button"
                className="icon-button"
                aria-label={`Take back ${nameOf(next.slot)} on ${track.name}`}
                title="Take back"
                onClick={() => actions.cancel(track.id)}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        </dl>
      </div>
      <div className="pattern-slots">
        {slot(null, slotName(undefined), ppq * 4)}
        {slots.map(({ id, number, length, loop }) =>
          slot(id, slotName(number), length, patternColor(project, track, number), loop),
        )}
      </div>
    </div>
  );
}
