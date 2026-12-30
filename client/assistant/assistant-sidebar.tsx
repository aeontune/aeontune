import { useEffect, useId, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { MAX_EDIT_BARS, MAX_PROMPT_LENGTH } from '../../shared/ai-edit.js';
import type { ProjectTrack } from '../../shared/project.js';
import { rangeNotes } from '../../shared/range-edits.js';
import { ProposalVersions } from '../ai-panel.js';
import type { AiEditing } from '../ai-panel.js';
import { askVersions, FIRST_VERSIONS } from '../ai-versions.js';
import type { Proposal, Question } from '../ai-versions.js';
import { Icon } from '../icons.js';
import type { TimelineAudio } from '../playback.js';
import { ResizeEdge } from '../resize-edge.js';
import {
  activeChat,
  addTurn,
  describeScope,
  openTurn,
  OUTCOME_LABELS,
  settleStale,
  settleTurn,
  startChat,
} from './chat-history.js';
import type { Chat, ChatHistory, ChatTurn } from './chat-history.js';
import { Dropdown } from '../dropdown.js';
import { SAMPLER_ID } from '../../shared/sampler.js';

/** The sidebar becomes a drawer over the studio up to this width. */
const DRAWER = '(max-width: 900px)';

export interface AssistantState {
  open: boolean;
  close: () => void;
  history: ChatHistory;
  setHistory: Dispatch<SetStateAction<ChatHistory>>;
}

/**
 * A sidebar for asking for changes to the song. The thread shows each prompt with what became of
 * it, the composer at the bottom sends the next one, and the earlier chats of this visit are one
 * button away. It stays in place while it is closed, so a request keeps running.
 */
export function AssistantSidebar({
  assistant: { open, close, history, setHistory },
  ai,
  audio,
  projectTitle,
  track,
  loopBars,
  setLoopBars,
}: {
  assistant: AssistantState;
  /** Missing where the server offers no AI edits */
  ai?: AiEditing;
  audio: Pick<TimelineAudio, 'looping' | 'playLoop' | 'stop'>;
  projectTitle: string;
  /** The track of the note editor, which a prompt changes unless others are picked */
  track?: ProjectTrack;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
}) {
  const [listing, setListing] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState('');
  // Follows the track of the editor until the user picks tracks here.
  const [picked, setPicked] = useState<readonly string[]>();
  const [chords, setChords] = useState(false);
  const [asking, setAsking] = useState(false);
  const last = useRef<{ question: Question; next: number }>(undefined);
  const running = useRef<AbortController>(undefined);
  const root = useRef<HTMLElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const promptField = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  useEffect(() => () => running.current?.abort(), []);

  const chat = activeChat(history);
  const pending = openTurn(history);
  const proposed = !!ai?.chosen && ai.proposals.length > 0;
  // An earlier chat can be on show while the versions of another one wait for an answer.
  const elsewhere =
    pending && !chat?.turns.includes(pending)
      ? history.chats.find(({ turns }) => turns.includes(pending))
      : undefined;

  // Versions that the project dropped and requests that stopped get their outcome.
  useEffect(() => {
    setHistory((previous) => settleStale(previous, { proposals: proposed, asking }));
  }, [proposed, asking, history, setHistory]);

  // The studio keeps room for the sidebar between the top and the bottom of its own box.
  useEffect(() => {
    const element = root.current;
    const studio = element?.closest<HTMLElement>('.studio-layout');
    if (!element || !studio || !open) return;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { top, bottom } = studio.getBoundingClientRect();
        element.style.setProperty('--assistant-top', Math.max(0, top) + 'px');
        element.style.setProperty(
          '--assistant-bottom',
          Math.max(0, window.innerHeight - bottom) + 'px',
        );
      });
    };
    const observer = new ResizeObserver(fit);
    observer.observe(studio);
    window.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    fit();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
    };
  }, [open]);

  useEffect(() => {
    if (open) (promptField.current ?? root.current)?.focus({ preventScroll: true });
  }, [open]);

  // The buttons of the versions go away with the answer, so the prompt takes the focus back.
  const settled = useRef(false);
  useEffect(() => {
    if (!pending && settled.current) promptField.current?.focus({ preventScroll: true });
    settled.current = false;
  }, [pending]);

  const turnCount = chat?.turns.length ?? 0;
  // The latest prompt starts at the top of the thread, so its versions and buttons are in view.
  useEffect(() => {
    const box = thread.current;
    const latest = box?.querySelector<HTMLElement>('.assistant-turn:last-of-type');
    if (box && latest)
      box.scrollTop += latest.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
  }, [turnCount, proposed, listing]);

  const current = ai?.current;
  const bar = current ? current.ppq * 4 : 1;
  const bars = loopBars.end - loopBars.start + 1;
  const sections = (current?.sections ?? []).map(({ id, label, startTick, durationTicks }) => ({
    id,
    label,
    start: Math.floor(startTick / bar) + 1,
    end: Math.ceil((startTick + durationTicks) / bar),
  }));
  const section = sections.find(
    ({ start, end }) => start === loopBars.start && end === loopBars.end,
  );
  const range = { startTick: (loopBars.start - 1) * bar, durationTicks: bars * bar };
  // An audio track has no notes for an edit to change, and its recordings are never sent.
  // The keys of a slice sampler are slices, which the assistant knows nothing about.
  const noted = (current?.tracks ?? []).filter(
    ({ kind, presetId }) => kind !== 'audio' && presetId !== SAMPLER_ID,
  );
  const unlocked = noted.filter(({ locked }) => !locked).map(({ id }) => id);
  const trackIds = unlocked.filter((id) => (picked ?? (track ? [track.id] : [])).includes(id));
  const problem =
    bars > MAX_EDIT_BARS
      ? `Choose at most ${MAX_EDIT_BARS} bars.`
      : trackIds.length || chords
        ? ''
        : 'Choose a track that is not locked.';
  const clashing =
    current && chords && !problem
      ? noted.filter(
          ({ id, channel }) =>
            channel !== 9 &&
            !trackIds.includes(id) &&
            range.startTick + range.durationTicks <= current.durationTicks &&
            rangeNotes(current, { trackId: id, ...range }).length > 0,
        )
      : [];

  async function ask(
    question: Question,
    first: number,
    known: readonly Proposal[],
    turnId: number,
  ) {
    if (!ai) return;
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const amount = known.length ? 1 : FIRST_VERSIONS;
    setAsking(true);
    setStatus(known.length ? 'Writing another version…' : 'Writing proposals…');
    try {
      const fresh = await askVersions(
        ai.current,
        question,
        Array.from({ length: amount }, (_, index) => first + index),
        known,
        (request) => ai.ask(request, signal),
      );
      if (signal.aborted) return;
      last.current = { question, next: first + amount };
      if (fresh.length) {
        const count = known.length + fresh.length;
        ai.propose([...known, ...fresh], fresh[0].variation);
        setHistory((previous) =>
          settleTurn(previous, turnId, {
            outcome: 'proposed',
            detail: `${count} ${count === 1 ? 'version' : 'versions'} to compare.`,
          }),
        );
        setStatus('');
      } else {
        const message = 'The new version is the same as one of these. Ask again for another.';
        setStatus(message);
        if (!known.length)
          setHistory((previous) =>
            settleTurn(previous, turnId, { outcome: 'failed', detail: message }),
          );
      }
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : 'Could not get a proposal.';
      setStatus(message);
      // Versions that are already there stay, so only a first request fails as a whole.
      if (!known.length)
        setHistory((previous) =>
          settleTurn(previous, turnId, { outcome: 'failed', detail: message }),
        );
    } finally {
      if (running.current === controller) setAsking(false);
    }
  }

  function send() {
    if (!ai || !current || problem || !prompt.trim() || pending) return;
    const names = current.tracks.filter(({ id }) => trackIds.includes(id)).map(({ name }) => name);
    const added = addTurn(history, projectTitle, {
      prompt,
      scope: describeScope(names, chords, loopBars),
      outcome: 'asking',
      detail: '',
    });
    setHistory(added.history);
    setListing(false);
    setPrompt('');
    void ask({ scope: { ...range, trackIds, chords }, prompt }, 0, [], added.turnId);
  }

  function cancel() {
    running.current?.abort();
    setAsking(false);
    setStatus('');
  }

  function settle(turn: ChatTurn, outcome: 'accepted' | 'rejected') {
    if (!ai?.chosen) return;
    const count = ai.proposals.length;
    const number = ai.proposals.indexOf(ai.chosen) + 1;
    setHistory((previous) =>
      settleTurn(previous, turn.id, {
        outcome,
        detail:
          outcome === 'accepted'
            ? `Accepted version ${number} of ${count}. ${ai.chosen!.plan.summary}`
            : `Rejected ${count === 1 ? 'the version' : `all ${count} versions`}.`,
      }),
    );
    setStatus('');
    settled.current = true;
    if (outcome === 'accepted') ai.accept();
    else ai.reject();
  }

  const blocked = !ai
    ? 'The assistant is not available in this workspace.'
    : pending && !asking
      ? 'Accept or reject the versions to ask again.'
      : '';

  return (
    <>
      <div className="assistant-backdrop" hidden={!open} onClick={close} />
      <aside
        ref={root}
        id="assistant"
        className="assistant"
        aria-labelledby={titleId}
        tabIndex={-1}
        hidden={!open}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && window.matchMedia(DRAWER).matches) close();
        }}
      >
        <ResizeEdge
          name="assistantWidth"
          label="Width of the assistant"
          edge="left"
          target={() => root.current?.closest<HTMLElement>('.studio-layout') ?? null}
        />
        <header className="panel-bar assistant-header">
          <h3 id={titleId}>Assistant</h3>
          <button
            type="button"
            className="icon-button"
            aria-label="New chat"
            title="New chat"
            disabled={!chat?.turns.length || !!pending}
            onClick={() => {
              setHistory(startChat(history, projectTitle));
              setListing(false);
              setStatus('');
              promptField.current?.focus();
            }}
          >
            <Icon name="plus" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Earlier chats"
            title="Earlier chats"
            aria-pressed={listing}
            onClick={() => setListing(!listing)}
          >
            <Icon name="history" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Close assistant"
            title="Close"
            onClick={close}
          >
            <Icon name="close" />
          </button>
        </header>
        {listing ? (
          <ChatList
            history={history}
            select={(id) => {
              setHistory({ ...history, active: id });
              setListing(false);
            }}
          />
        ) : (
          <>
            <div
              ref={thread}
              className="assistant-thread"
              role="log"
              aria-label="Conversation"
              tabIndex={0}
            >
              {chat?.turns.length ? (
                chat.turns.map((turn) => (
                  <article key={turn.id} className="assistant-turn" data-outcome={turn.outcome}>
                    <div className="assistant-prompt">
                      <p>{turn.prompt}</p>
                      <small>{turn.scope}</small>
                    </div>
                    <div className="assistant-answer">
                      <span className="assistant-outcome">{OUTCOME_LABELS[turn.outcome]}</span>
                      {turn.outcome === 'asking' ? (
                        <>
                          <p role="status">{status || 'Writing proposals…'}</p>
                          <button type="button" onClick={cancel}>
                            Cancel
                          </button>
                        </>
                      ) : turn.outcome === 'proposed' && ai?.chosen ? (
                        <ProposalVersions
                          ai={ai}
                          audio={audio}
                          loopBars={loopBars}
                          setLoopBars={setLoopBars}
                          chosen={ai.chosen}
                          asking={asking}
                          status={status}
                          accept={() => settle(turn, 'accepted')}
                          reject={() => settle(turn, 'rejected')}
                          another={() => {
                            if (last.current)
                              void ask(
                                last.current.question,
                                last.current.next,
                                ai.proposals,
                                turn.id,
                              );
                          }}
                        />
                      ) : (
                        <p>{turn.detail}</p>
                      )}
                    </div>
                  </article>
                ))
              ) : (
                <p className="assistant-empty">
                  {ai
                    ? 'Describe a change to the song. You compare the versions before one becomes part of the project.'
                    : 'Prompts for changes to the song will appear here.'}
                </p>
              )}
            </div>
            <form
              className="assistant-composer"
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
            >
              {ai && current && !pending && (
                <fieldset className="ai-scope">
                  <legend>What can change</legend>
                  {noted.map(({ id, name, locked }) => (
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
                  {trackIds.length < unlocked.length && (
                    <button type="button" onClick={() => setPicked(unlocked)}>
                      All tracks
                    </button>
                  )}
                  <label className="ai-bars">
                    Bars
                    <Dropdown<string>
                      value={section?.id ?? ''}
                      options={[
                        ...(section
                          ? []
                          : [{ value: '', label: `Loop, ${loopBars.start}–${loopBars.end}` }]),
                        ...sections.map(({ id, label, start, end }) => ({
                          value: id,
                          label: `${label}, ${start}–${end}`,
                        })),
                      ]}
                      onChange={(value) => {
                        const next = sections.find(({ id }) => id === value);
                        if (next) setLoopBars({ start: next.start, end: next.end });
                      }}
                    />
                  </label>
                </fieldset>
              )}
              <div className="assistant-input">
                <textarea
                  ref={promptField}
                  aria-label="What should change?"
                  value={prompt}
                  maxLength={MAX_PROMPT_LENGTH}
                  rows={2}
                  required
                  disabled={!ai || asking || !!pending}
                  placeholder={ai ? 'A busier bass line' : 'Not available'}
                  // A prompt is one line, as it always was. Enter sends it.
                  onChange={(event) => setPrompt(event.target.value.replace(/[\r\n]+/g, ' '))}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    send();
                  }}
                />
                <button
                  type="submit"
                  className="button-primary"
                  disabled={!ai || asking || !!pending || !!problem || !prompt.trim()}
                >
                  Propose
                </button>
              </div>
              <p role="status">
                {blocked ||
                  problem ||
                  (!asking && !pending && status) ||
                  (ai?.outdated &&
                    !pending &&
                    'The project changed, so the proposals were dropped. Ask again.')}
              </p>
              {elsewhere && (
                <button
                  type="button"
                  onClick={() => setHistory({ ...history, active: elsewhere.id })}
                >
                  Show the versions
                </button>
              )}
              {clashing.length > 0 && !pending && (
                <p>
                  {clashing.map(({ name }) => name).join(', ')} will keep the old notes, which may
                  not fit the new chords.
                </p>
              )}
              {ai && !pending && (
                <>
                  <p className="ai-note">Your own and locked notes always stay.</p>
                  <p className="ai-note">
                    Test generator. It understands words such as busier, sparse, higher, lower and
                    bass, and is not AI.
                  </p>
                </>
              )}
            </form>
          </>
        )}
      </aside>
    </>
  );
}

/** The chats of this visit, the latest first, with each prompt, its scope and its outcome */
function ChatList({ history, select }: { history: ChatHistory; select: (chatId: number) => void }) {
  const chats = history.chats.filter(({ turns }) => turns.length).reverse();
  return (
    <div className="assistant-chats" role="region" aria-label="Earlier chats" tabIndex={0}>
      {chats.length ? (
        <ol>
          {chats.map((chat: Chat) => (
            <li key={chat.id}>
              <button
                type="button"
                aria-current={chat.id === history.active || undefined}
                onClick={() => select(chat.id)}
              >
                <span className="assistant-chat-project">{chat.project}</span>
                {chat.turns.map((turn) => (
                  <span key={turn.id} className="assistant-chat-turn" data-outcome={turn.outcome}>
                    <span className="assistant-chat-prompt">{turn.prompt}</span>
                    <span className="assistant-outcome">{OUTCOME_LABELS[turn.outcome]}</span>
                    <small>{turn.scope}</small>
                  </span>
                ))}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="assistant-empty">No chats yet during this visit.</p>
      )}
      <p className="ai-note">Chats last until you close or reload the page.</p>
    </div>
  );
}
