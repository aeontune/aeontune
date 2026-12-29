import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createEditRequest,
  MAX_EDIT_BARS,
  MAX_PROMPT_LENGTH,
  parseEditProposal,
  planEdit,
} from '../shared/ai-edit.js';
import type { PlannedEdit } from '../shared/ai-edit.js';
import { isProtected, rangeNotes } from '../shared/range-edits.js';
import type { RangeNote, TrackRange } from '../shared/range-edits.js';
import type { Project, ProjectTrack } from '../shared/project.js';
import { accountRequest } from './api.js';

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
    <div className="ai-changes">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {draw(removed, 'removed')}
        {draw(added, 'added')}
        {draw(kept, 'kept')}
      </svg>
      <p className="ai-legend" aria-hidden="true">
        <span data-kind="added">New</span>
        <span data-kind="removed">Replaced</span>
        <span data-kind="kept">Kept</span>
      </p>
    </div>
  );
}

/** Ask for new notes for one track in the loop, and compare them before they become an edit. */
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
  const [asking, setAsking] = useState(false);
  const last = useRef<{ range: TrackRange; prompt: string; variation: number }>(undefined);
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
  const problem = track.locked
    ? `${track.name} is locked.`
    : bars > MAX_EDIT_BARS
      ? `Choose at most ${MAX_EDIT_BARS} bars.`
      : '';

  async function ask(next: NonNullable<typeof last.current>) {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setAsking(true);
    setStatus('Writing a proposal…');
    try {
      const request = createEditRequest(current, next.range, next.prompt, next.variation);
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
      ai.propose(planEdit(current, next.range, answer));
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

  const changes = useMemo(
    () =>
      proposal && {
        before: rangeNotes(current, proposal.plan.change),
        after: rangeNotes(proposal.project, proposal.plan.change),
      },
    [current, proposal],
  );

  if (proposal && changes) {
    const { plan } = proposal;
    const { change } = plan;
    const start = change.startTick / bar + 1;
    const name = current.tracks.find(({ id }) => id === change.trackId)?.name;
    return (
      <div className="ai-panel">
        <h3>
          {name}, bars {start}–{start + change.durationTicks / bar - 1}
        </h3>
        <p>{plan.summary}</p>
        {(changes.before.length > 0 || changes.after.length > 0) && (
          <NoteChanges {...changes} length={change.durationTicks} />
        )}
        <p role="status">
          {count(plan.added, 'new note')}, {plan.removed} replaced
          {plan.kept > 0 && `, ${plan.kept} of your own or locked kept`}.
          {plan.skipped > 0 &&
            ` ${count(plan.skipped, 'proposed note')} left out to avoid overlaps.`}
        </p>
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
          range: {
            trackId: track.id,
            startTick: (loopBars.start - 1) * bar,
            durationTicks: bars * bar,
          },
          prompt,
          variation: 0,
        });
      }}
    >
      <p>
        New notes for <strong>{track.name}</strong>. Your own and locked notes stay. Choose another
        track by its name.
      </p>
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
      <p className="ai-note">
        Test generator in local development. It understands words such as busier, sparse, higher and
        lower, and is not AI.
      </p>
    </form>
  );
}
