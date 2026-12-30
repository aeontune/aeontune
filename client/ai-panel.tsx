import { useMemo } from 'react';
import type { EditRequest } from '../shared/ai-edit.js';
import { isProtected, rangeChords, rangeNotes } from '../shared/range-edits.js';
import type { RangeNote } from '../shared/range-edits.js';
import type { Project } from '../shared/project.js';
import { MAX_VERSIONS } from './ai-versions.js';
import type { Proposal } from './ai-versions.js';
import { chordNames } from './editor-controls.js';
import { Icon } from './icons.js';
import type { TimelineAudio } from './playback.js';

export interface AiEditing {
  /** The project without any proposal */
  current: Project;
  /** Versions of the same edit. Only one of them can be accepted. */
  proposals: readonly Proposal[];
  /** The version that was shown last, and that Accept takes */
  chosen: Proposal | undefined;
  /** Whether an edit of the project has made the last proposals useless */
  outdated: boolean;
  /** Whether the studio shows and plays the chosen version in place of the project */
  shown: boolean;
  /** Send one request to the server */
  ask: (request: EditRequest, signal: AbortSignal) => Promise<unknown>;
  propose: (proposals: readonly Proposal[], variation: number) => void;
  /** Show a version, or the current project without a number */
  show: (variation?: number) => void;
  accept: () => void;
  reject: () => void;
}

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

function NoteChanges({
  before,
  after,
  length,
}: Record<'before' | 'after', RangeNote[]> & { length: number }) {
  const kept = before.filter(isProtected);
  const removed = before.filter((note) => !isProtected(note));
  const added = after.filter((note) => !isProtected(note));
  const pitches = [...before, ...after].map(({ pitch }) => pitch);
  const top = Math.max(...pitches) + 1;
  const rows = top - Math.min(...pitches) + 1;
  const draw = (notes: RangeNote[], kind: string) =>
    notes.map((note, index) => (
      <rect
        key={`${kind}-${index}`}
        data-kind={kind}
        x={(note.startTick / length) * 100}
        y={((top - note.pitch - 0.9) / rows) * 100}
        width={(note.durationTicks / length) * 100}
        height={80 / rows}
      />
    ));
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {draw(removed, 'removed')}
      {draw(added, 'added')}
      {draw(kept, 'kept')}
    </svg>
  );
}

/** What one version changes */
function Changes({ current, proposal }: { current: Project; proposal: Proposal }) {
  const { tracks, chords, length } = useMemo(() => {
    const { change, tracks } = proposal.plan;
    const { startTick, durationTicks } = change;
    return {
      length: durationTicks,
      tracks: tracks.map((counts) => {
        const { trackId } = counts;
        const bars = { trackId, startTick, durationTicks };
        return {
          ...counts,
          name: current.tracks.find(({ id }) => id === trackId)?.name,
          before: rangeNotes(current, bars),
          after: rangeNotes(proposal.project, bars),
        };
      }),
      chords: change.chords && chordNames(rangeChords(proposal.project, change)),
    };
  }, [current, proposal]);
  return (
    <>
      <p>{proposal.plan.summary}</p>
      {chords && (
        <p>
          Chords <strong>{chords}</strong>
        </p>
      )}
      <ul className="ai-changes">
        {tracks.map(({ trackId, name, before, after, added, removed, kept, skipped }) => (
          <li key={trackId}>
            <p>
              <strong>{name}</strong> {count(added, 'new note')}, {removed} replaced
              {kept > 0 && `, ${kept} of your own or locked kept`}.
              {skipped > 0 && ` ${count(skipped, 'proposed note')} left out to avoid overlaps.`}
            </p>
            {(before.length > 0 || after.length > 0) && (
              <NoteChanges before={before} after={after} length={length} />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function HearButton({
  name,
  on,
  hear,
  stop,
}: {
  name: string;
  on: boolean;
  hear: () => void;
  stop: () => void;
}) {
  const label = on ? 'Stop' : `Hear ${name}`;
  return (
    <button
      type="button"
      className="icon-button preview-button"
      aria-label={label}
      title={label}
      data-on={on || undefined}
      onClick={on ? stop : hear}
    >
      <Icon name={on ? 'stop' : 'play'} />
    </button>
  );
}

/** The versions of one edit side by side: show and play one, accept it, reject all or ask again. */
export function ProposalVersions({
  ai,
  audio,
  loopBars,
  setLoopBars,
  chosen,
  asking,
  status,
  accept,
  reject,
  another,
}: {
  ai: AiEditing;
  audio: Pick<TimelineAudio, 'looping' | 'playLoop' | 'stop'>;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  chosen: Proposal;
  /** Whether a request for another version runs */
  asking: boolean;
  status: string;
  accept: () => void;
  reject: () => void;
  another: () => void;
}) {
  const { current, proposals } = ai;
  const bar = current.ppq * 4;
  const { change } = chosen.plan;
  const start = change.startTick / bar + 1;
  const end = start + change.durationTicks / bar - 1;
  // The user can move the loop after asking.
  const heard = audio.looping && loopBars.start === start && loopBars.end === end;
  /** Play the bars of the proposals. Switching while they play keeps the place in the loop. */
  const hear = (variation?: number) => {
    ai.show(variation);
    if (loopBars.start !== start || loopBars.end !== end) setLoopBars({ start, end });
    audio.playLoop();
  };
  const number = proposals.indexOf(chosen) + 1;
  return (
    <div className="ai-panel">
      <h4>
        Bars {start}–{end}
      </h4>
      <div className="ai-actions">
        <HearButton
          name="current notes"
          on={heard && !ai.shown}
          hear={() => hear()}
          stop={audio.stop}
        />
        <div className="button-group" role="group" aria-label="Show and play">
          <button type="button" aria-pressed={!ai.shown} onClick={() => ai.show()}>
            Current
          </button>
          {proposals.map((proposal, index) => (
            <button
              key={proposal.variation}
              type="button"
              aria-label={`Version ${index + 1}`}
              aria-pressed={ai.shown && proposal === chosen}
              onClick={() => ai.show(proposal.variation)}
            >
              {index + 1}
            </button>
          ))}
        </div>
        <button type="button" className="button-primary" disabled={asking} onClick={accept}>
          Accept version {number}
        </button>
        <button type="button" disabled={asking} onClick={reject}>
          {proposals.length > 1 ? 'Reject all' : 'Reject'}
        </button>
        <button
          type="button"
          disabled={asking || proposals.length >= MAX_VERSIONS}
          onClick={another}
        >
          Another version
        </button>
      </div>
      <p role="status">{status}</p>
      {change.chords && (
        <p>
          Chords now <strong>{chordNames(rangeChords(current, change))}</strong>
        </p>
      )}
      <ol className="ai-versions">
        {proposals.map((proposal, index) => (
          <li key={proposal.variation} data-chosen={proposal === chosen || undefined}>
            <div className="ai-version-title">
              <HearButton
                name={`version ${index + 1}`}
                on={heard && ai.shown && proposal === chosen}
                hear={() => hear(proposal.variation)}
                stop={audio.stop}
              />
              <h5>Version {index + 1}</h5>
            </div>
            <Changes current={current} proposal={proposal} />
          </li>
        ))}
      </ol>
      <p className="ai-legend" aria-hidden="true">
        <span data-kind="added">New</span>
        <span data-kind="removed">Replaced</span>
        <span data-kind="kept">Kept</span>
      </p>
    </div>
  );
}
