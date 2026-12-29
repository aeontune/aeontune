import { describe, expect, it } from 'vitest';
import {
  activeChat,
  addTurn,
  describeScope,
  EMPTY_HISTORY,
  MAX_CHATS,
  openTurn,
  settleStale,
  settleTurn,
  startChat,
} from './chat-history.js';

const turn = { prompt: 'A busier bass line', scope: 'Bass · bars 1–4', detail: '' } as const;

describe('assistant chats of one visit', () => {
  it('starts a chat with the first prompt and records what became of it', () => {
    const asked = addTurn(EMPTY_HISTORY, 'Song', { ...turn, outcome: 'asking' });
    expect(activeChat(asked.history)).toMatchObject({ project: 'Song', turns: [{ id: 2 }] });
    expect(openTurn(asked.history)?.id).toBe(asked.turnId);
    const proposed = settleTurn(asked.history, asked.turnId, { outcome: 'proposed' });
    const accepted = settleTurn(proposed, asked.turnId, {
      outcome: 'accepted',
      detail: 'Accepted version 2 of 3.',
    });
    expect(activeChat(accepted)?.turns).toEqual([
      { ...turn, id: 2, outcome: 'accepted', detail: 'Accepted version 2 of 3.' },
    ]);
    expect(openTurn(accepted)).toBeUndefined();
    // The next prompt continues the same chat.
    const next = addTurn(accepted, 'Song', { ...turn, outcome: 'asking' });
    expect(next.history.chats).toHaveLength(1);
    expect(activeChat(next.history)?.turns.map(({ id }) => id)).toEqual([2, 3]);
  });

  it('keeps earlier chats, reuses an empty one and forgets the earliest beyond the limit', () => {
    let history = addTurn(EMPTY_HISTORY, 'Song', { ...turn, outcome: 'accepted' }).history;
    history = startChat(history, 'Song');
    expect(history.chats.map(({ turns }) => turns.length)).toEqual([1, 0]);
    expect(startChat(history, 'Other')).toMatchObject({
      active: history.active,
      chats: [{ project: 'Song' }, { project: 'Other' }],
    });
    // An earlier chat can be shown again and continued.
    const earlier = { ...history, active: history.chats[0].id };
    expect(
      addTurn(earlier, 'Song', { ...turn, outcome: 'asking' }).history.chats[0].turns,
    ).toHaveLength(2);
    for (let index = 0; index < MAX_CHATS + 5; index++) {
      history = addTurn(startChat(history, 'Song'), 'Song', {
        ...turn,
        outcome: 'rejected',
      }).history;
    }
    expect(history.chats).toHaveLength(MAX_CHATS);
    expect(history.chats.every(({ turns }) => turns.length === 1)).toBe(true);
    expect(activeChat(history)).toBe(history.chats.at(-1));
  });

  it('closes versions that the project dropped and requests that stopped', () => {
    const first = addTurn(EMPTY_HISTORY, 'Song', { ...turn, outcome: 'proposed' });
    const second = addTurn(first.history, 'Song', { ...turn, outcome: 'asking' });
    const live = { proposals: true, asking: true };
    expect(settleStale(second.history, live)).toBe(second.history);
    const settled = settleStale(second.history, { proposals: false, asking: false });
    expect(activeChat(settled)?.turns.map(({ outcome }) => outcome)).toEqual([
      'dropped',
      'cancelled',
    ]);
    expect(settleStale(settled, { proposals: false, asking: false })).toBe(settled);
    expect(
      activeChat(settleStale(second.history, { proposals: true, asking: false }))?.turns.map(
        ({ outcome }) => outcome,
      ),
    ).toEqual(['proposed', 'cancelled']);
  });

  it('describes what could change', () => {
    expect(describeScope(['Bass', 'Lead'], true, { start: 9, end: 12 })).toBe(
      'Bass, Lead, chord progression · bars 9–12',
    );
    expect(describeScope([], true, { start: 3, end: 3 })).toBe('chord progression · bar 3');
  });
});
