import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_EDIT_BARS, MAX_PROMPT_LENGTH } from '../shared/ai-edit.js';
import type { EditRequest } from '../shared/ai-edit.js';
import { isProtected, rangeChords, rangeNotes } from '../shared/range-edits.js';
import type { RangeNote } from '../shared/range-edits.js';
import type { Project, ProjectTrack } from '../shared/project.js';
import { askVersions, FIRST_VERSIONS, MAX_VERSIONS } from './ai-versions.js';
import type { Proposal, Question } from './ai-versions.js';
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

/** Ask for new notes in the loop, and compare them before they become an edit. */
export function AiPanel({
  ai,
  audio,
  track,
  loopBars,
  setLoopBars,
}: {
  ai: AiEditing;
  audio: Pick<TimelineAudio, 'looping' | 'playLoop' | 'stop'>;
  track: ProjectTrack;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
}) {
  const { current, proposals, chosen } = ai;
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState('');
  // Follows the track of the editor until the user picks tracks here.
  const [picked, setPicked] = useState<readonly string[]>();
  const [chords, setChords] = useState(false);
  const [asking, setAsking] = useState(false);
  const last = useRef<{ question: Question; next: number }>(undefined);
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

  async function ask(question: Question, first: number, known: readonly Proposal[]) {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const amount = known.length ? 1 : FIRST_VERSIONS;
    setAsking(true);
    setStatus(known.length ? 'Writing another version…' : 'Writing proposals…');
    try {
      const fresh = await askVersions(
        current,
        question,
        Array.from({ length: amount }, (_, index) => first + index),
        known,
        (request) => ai.ask(request, signal),
      );
      if (signal.aborted) return;
      last.current = { question, next: first + amount };
      if (fresh.length) {
        ai.propose([...known, ...fresh], fresh[0].variation);
        setStatus('');
      } else setStatus('The new version is the same as one of these. Ask again for another.');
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

  if (chosen) {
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
        <h3>
          Bars {start}–{end}
        </h3>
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
          <button type="button" className="button-primary" disabled={asking} onClick={ai.accept}>
            Accept version {number}
          </button>
          <button
            type="button"
            disabled={asking}
            onClick={() => {
              setStatus('');
              ai.reject();
            }}
          >
            {proposals.length > 1 ? 'Reject all' : 'Reject'}
          </button>
          <button
            type="button"
            disabled={asking || proposals.length >= MAX_VERSIONS}
            onClick={() => {
              if (last.current) void ask(last.current.question, last.current.next, proposals);
            }}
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
                <h4>Version {index + 1}</h4>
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

  return (
    <form
      className="ai-panel"
      onSubmit={(event) => {
        event.preventDefault();
        void ask({ scope: { ...range, trackIds, chords }, prompt }, 0, []);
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
          (ai.outdated && 'The project changed, so the proposals were dropped. Ask again.')}
      </p>
      {clashing.length > 0 && (
        <p>
          {clashing.map(({ name }) => name).join(', ')} will keep the old notes, which may not fit
          the new chords.
        </p>
      )}
      <p className="ai-note">Your own and locked notes always stay.</p>
      <p className="ai-note">
        Test generator. It understands words such as busier, sparse, higher, lower and bass, and is
        not AI.
      </p>
    </form>
  );
}
