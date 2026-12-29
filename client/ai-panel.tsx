import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createEditRequest,
  MAX_EDIT_BARS,
  MAX_PROMPT_LENGTH,
  parseEditProposal,
  planEdit,
} from '../shared/ai-edit.js';
import type { EditScope, PlannedEdit } from '../shared/ai-edit.js';
import { isProtected, rangeChords, rangeNotes } from '../shared/range-edits.js';
import type { ChordFields, RangeNote } from '../shared/range-edits.js';
import type { Project, ProjectTrack } from '../shared/project.js';
import { accountRequest } from './api.js';
import { PITCH_NAMES } from './editor-controls.js';

/** A proposal that is not part of the project yet */
export interface Proposal {
  plan: PlannedEdit;
  /** The project as it would be after accepting */
  project: Project;
}

export interface AiEditing {
  /** The project without the proposal */
  current: Project;
  proposal: Proposal | undefined;
  /** Whether an edit of the project has made the last proposal useless */
  outdated: boolean;
  /** Whether the studio shows and plays the proposal in place of the project */
  shown: boolean;
  propose: (plan: PlannedEdit) => void;
  show: (proposal: boolean) => void;
  accept: () => void;
  reject: () => void;
}

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

const CHORD_SIGNS: Record<string, string> = {
  major: '',
  minor: 'm',
  diminished: 'dim',
  augmented: 'aug',
};
const chordNames = (chords: readonly ChordFields[]) =>
  chords
    .map(({ root, quality }) => PITCH_NAMES[root] + (CHORD_SIGNS[quality] ?? quality))
    .join(' ') || 'none';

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

/** Ask for new notes in the loop, and compare them before they become an edit. */
export function AiPanel({
  ai,
  track,
  loopBars,
  setLoopBars,
}: {
  ai: AiEditing;
  track: ProjectTrack;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
}) {
  const { current, proposal } = ai;
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState('');
  // Follows the track of the editor until the user picks tracks here.
  const [picked, setPicked] = useState<readonly string[]>();
  const [chords, setChords] = useState(false);
  const [asking, setAsking] = useState(false);
  const last = useRef<{ scope: EditScope; prompt: string; variation: number }>(undefined);
  const running = useRef<AbortController>(undefined);
  useEffect(() => () => running.current?.abort(), []);

  const bar = current.ppq * 4;
  const bars = loopBars.end - loopBars.start + 1;
  const sections = current.sections.map(({ id, label, startTick, durationTicks }) => ({
    id,
    label,
    start: Math.floor(startTick / bar) + 1,
    end: Math.ceil((startTick + durationTicks) / bar),
  }));
  const section = sections.find(
    ({ start, end }) => start === loopBars.start && end === loopBars.end,
  );
  const range = { startTick: (loopBars.start - 1) * bar, durationTicks: bars * bar };
  const open = current.tracks.filter(({ locked }) => !locked).map(({ id }) => id);
  const trackIds = open.filter((id) => (picked ?? [track.id]).includes(id));
  const problem =
    bars > MAX_EDIT_BARS
      ? `Choose at most ${MAX_EDIT_BARS} bars.`
      : trackIds.length || chords
        ? ''
        : 'Choose a track that is not locked.';
  const clashing =
    chords && !problem
      ? current.tracks.filter(
          ({ id, channel }) =>
            channel !== 9 &&
            !trackIds.includes(id) &&
            range.startTick + range.durationTicks <= current.durationTicks &&
            rangeNotes(current, { trackId: id, ...range }).length > 0,
        )
      : [];

  async function ask(next: NonNullable<typeof last.current>) {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setAsking(true);
    setStatus('Writing a proposal…');
    try {
      const request = createEditRequest(current, next.scope, next.prompt, next.variation);
      const response = await accountRequest('/api/v1/edit', {
        method: 'POST',
        // Only the local mock answers, and it has no accounts.
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal,
      }).catch(() => {
        throw new Error('Could not get a proposal. Try again.');
      });
      const answer = parseEditProposal(await response.json(), request);
      if (signal.aborted) return;
      ai.propose(planEdit(current, next.scope, answer));
      last.current = next;
      setStatus('');
    } catch (error) {
      if (!signal.aborted)
        setStatus(error instanceof Error ? error.message : 'Could not get a proposal.');
    } finally {
      if (running.current === controller) setAsking(false);
    }
  }

  function cancel() {
    running.current?.abort();
    setAsking(false);
    setStatus('');
  }

  const changes = useMemo(() => {
    if (!proposal) return undefined;
    const { change, tracks } = proposal.plan;
    const { startTick, durationTicks } = change;
    return {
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
      chords: change.chords && {
        before: chordNames(rangeChords(current, change)),
        after: chordNames(rangeChords(proposal.project, change)),
      },
    };
  }, [current, proposal]);

  if (proposal && changes) {
    const { plan } = proposal;
    const { change } = plan;
    const start = change.startTick / bar + 1;
    return (
      <div className="ai-panel">
        <h3>
          Bars {start}–{start + change.durationTicks / bar - 1}
        </h3>
        <p role="status">{plan.summary}</p>
        {changes.chords && (
          <dl className="ai-chords">
            <dt>Chords now</dt>
            <dd>{changes.chords.before}</dd>
            <dt>Proposed</dt>
            <dd>{changes.chords.after}</dd>
          </dl>
        )}
        <ul className="ai-changes">
          {changes.tracks.map(({ trackId, name, before, after, added, removed, kept, skipped }) => (
            <li key={trackId}>
              <p>
                <strong>{name}</strong> {count(added, 'new note')}, {removed} replaced
                {kept > 0 && `, ${kept} of your own or locked kept`}.
                {skipped > 0 && ` ${count(skipped, 'proposed note')} left out to avoid overlaps.`}
              </p>
              {(before.length > 0 || after.length > 0) && (
                <NoteChanges before={before} after={after} length={change.durationTicks} />
              )}
            </li>
          ))}
        </ul>
        {changes.tracks.length > 0 && (
          <p className="ai-legend" aria-hidden="true">
            <span data-kind="added">New</span>
            <span data-kind="removed">Replaced</span>
            <span data-kind="kept">Kept</span>
          </p>
        )}
        <div className="ai-actions">
          <div className="button-group" role="group" aria-label="Show and play">
            <button type="button" aria-pressed={!ai.shown} onClick={() => ai.show(false)}>
              Current
            </button>
            <button type="button" aria-pressed={ai.shown} onClick={() => ai.show(true)}>
              Proposal
            </button>
          </div>
          <button type="button" className="button-primary" disabled={asking} onClick={ai.accept}>
            Accept
          </button>
          <button type="button" disabled={asking} onClick={ai.reject}>
            Reject
          </button>
          <button
            type="button"
            disabled={asking}
            onClick={() => {
              const previous = last.current;
              if (previous) void ask({ ...previous, variation: previous.variation + 1 });
            }}
          >
            Another version
          </button>
        </div>
        {status && <p role="status">{status}</p>}
      </div>
    );
  }

  return (
    <form
      className="ai-panel"
      onSubmit={(event) => {
        event.preventDefault();
        void ask({
          scope: { ...range, trackIds, chords },
          prompt,
          variation: 0,
        });
      }}
    >
      <fieldset className="ai-scope" disabled={asking}>
        <legend>What can change</legend>
        {current.tracks.map(({ id, name, locked }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={trackIds.includes(id)}
              disabled={locked}
              onChange={(event) =>
                setPicked(
                  event.target.checked
                    ? [...trackIds, id]
                    : trackIds.filter((trackId) => trackId !== id),
                )
              }
            />
            {name}
            {locked && ' (locked)'}
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            checked={chords}
            onChange={(event) => setChords(event.target.checked)}
          />
          Chord progression
        </label>
        {trackIds.length < open.length && (
          <button type="button" onClick={() => setPicked(open)}>
            All tracks
          </button>
        )}
      </fieldset>
      <div className="ai-fields">
        <label>
          Bars
          <select
            value={section?.id ?? ''}
            disabled={asking}
            onChange={(event) => {
              const next = sections.find(({ id }) => id === event.target.value);
              if (next) setLoopBars({ start: next.start, end: next.end });
            }}
          >
            {!section && (
              <option value="">
                Loop, {loopBars.start}–{loopBars.end}
              </option>
            )}
            {sections.map(({ id, label, start, end }) => (
              <option key={id} value={id}>
                {label}, {start}–{end}
              </option>
            ))}
          </select>
        </label>
        <label className="ai-prompt">
          What should change?
          <input
            value={prompt}
            maxLength={MAX_PROMPT_LENGTH}
            required
            disabled={asking}
            placeholder="A busier bass line"
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>
        {asking ? (
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        ) : (
          <button type="submit" className="button-primary" disabled={!!problem || !prompt.trim()}>
            Propose
          </button>
        )}
      </div>
      <p role="status">
        {problem ||
          status ||
          (ai.outdated && 'The project changed, so the proposal was dropped. Ask again.')}
      </p>
      {clashing.length > 0 && (
        <p>
          {clashing.map(({ name }) => name).join(', ')} will keep the old notes, which may not fit
          the new chords.
        </p>
      )}
      <p className="ai-note">Your own and locked notes always stay.</p>
      <p className="ai-note">
        Test generator in local development. It understands words such as busier, sparse, higher,
        lower and bass, and is not AI.
      </p>
    </form>
  );
}
