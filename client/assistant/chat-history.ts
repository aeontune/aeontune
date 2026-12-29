/**
 * The conversations with the assistant during one visit. They live in the memory of the page and
 * nowhere else: closing or reloading the page forgets them.
 */

/** What became of a prompt */
export type TurnOutcome =
  'asking' | 'proposed' | 'accepted' | 'rejected' | 'dropped' | 'failed' | 'cancelled';

export const OUTCOME_LABELS: Record<TurnOutcome, string> = {
  asking: 'Writing',
  proposed: 'Proposed',
  accepted: 'Accepted',
  rejected: 'Rejected',
  dropped: 'Dropped',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** One prompt and what became of it */
export interface ChatTurn {
  readonly id: number;
  readonly prompt: string;
  /** What could change, in words: the tracks, the chords and the bars */
  readonly scope: string;
  readonly outcome: TurnOutcome;
  /** What happened, as a sentence */
  readonly detail: string;
}

export interface Chat {
  readonly id: number;
  /** The title of the project that the chat started in */
  readonly project: string;
  readonly turns: readonly ChatTurn[];
}

export interface ChatHistory {
  /** From the earliest to the latest */
  readonly chats: readonly Chat[];
  /** The chat that the thread shows and that a prompt continues */
  readonly active: number;
  readonly nextId: number;
}

/** Earlier chats beyond this are forgotten, the earliest first. */
export const MAX_CHATS = 30;

export const EMPTY_HISTORY: ChatHistory = { chats: [], active: 0, nextId: 1 };

export const activeChat = (history: ChatHistory) =>
  history.chats.find(({ id }) => id === history.active);

/** Start a chat and show it. An empty chat is used again in place of a second one. */
export function startChat(history: ChatHistory, project: string): ChatHistory {
  const empty = history.chats.find(({ turns }) => !turns.length);
  if (empty)
    return {
      ...history,
      active: empty.id,
      chats: history.chats.map((chat) => (chat === empty ? { ...chat, project } : chat)),
    };
  const chat: Chat = { id: history.nextId, project, turns: [] };
  return {
    chats: [...history.chats, chat].slice(-MAX_CHATS),
    active: chat.id,
    nextId: history.nextId + 1,
  };
}

/** Add a prompt to the chat that is shown, starting one if there is none. Returns its ID too. */
export function addTurn(
  history: ChatHistory,
  project: string,
  turn: Omit<ChatTurn, 'id'>,
): { history: ChatHistory; turnId: number } {
  const started = activeChat(history) ? history : startChat(history, project);
  const turnId = started.nextId;
  return {
    turnId,
    history: {
      ...started,
      nextId: turnId + 1,
      chats: started.chats.map((chat) =>
        chat.id === started.active
          ? { ...chat, turns: [...chat.turns, { ...turn, id: turnId }] }
          : chat,
      ),
    },
  };
}

/** Record what became of a prompt. */
export function settleTurn(
  history: ChatHistory,
  turnId: number,
  change: Partial<Pick<ChatTurn, 'outcome' | 'detail'>>,
): ChatHistory {
  return {
    ...history,
    chats: history.chats.map((chat) =>
      chat.turns.some(({ id }) => id === turnId)
        ? {
            ...chat,
            turns: chat.turns.map((turn) => (turn.id === turnId ? { ...turn, ...change } : turn)),
          }
        : chat,
    ),
  };
}

/**
 * Close the prompts that nothing answers any more: versions that the project no longer has, and
 * requests that no longer run. Returns the same history when there is nothing to close.
 */
export function settleStale(
  history: ChatHistory,
  { proposals, asking }: { proposals: boolean; asking: boolean },
): ChatHistory {
  const stale = (turn: ChatTurn) =>
    (turn.outcome === 'proposed' && !proposals) || (turn.outcome === 'asking' && !asking);
  if (!history.chats.some(({ turns }) => turns.some(stale))) return history;
  return {
    ...history,
    chats: history.chats.map((chat) => ({
      ...chat,
      turns: chat.turns.map((turn) =>
        !stale(turn)
          ? turn
          : turn.outcome === 'asking'
            ? { ...turn, outcome: 'cancelled', detail: 'Cancelled.' }
            : {
                ...turn,
                outcome: 'dropped',
                detail: 'Dropped, because the project changed before a version was accepted.',
              },
      ),
    })),
  };
}

/** The prompt whose versions wait for an answer */
export function openTurn(history: ChatHistory) {
  return history.chats
    .flatMap(({ turns }) => turns)
    .find(({ outcome }) => outcome === 'proposed' || outcome === 'asking');
}

/** What could change, in words */
export function describeScope(
  tracks: readonly string[],
  chords: boolean,
  bars: { start: number; end: number },
) {
  const parts = [...tracks, ...(chords ? ['chord progression'] : [])];
  const range = bars.start === bars.end ? `bar ${bars.start}` : `bars ${bars.start}–${bars.end}`;
  return `${parts.join(', ') || 'Nothing'} · ${range}`;
}
