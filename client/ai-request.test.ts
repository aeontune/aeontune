import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_REFUSALS } from '../server/ai-usage.js';
import { AiRefused, askAi } from './ai-request.js';

afterEach(() => vi.unstubAllGlobals());

const ask = (answer: () => Promise<Response>, signedIn = true) => {
  const request = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(answer);
  vi.stubGlobal('__API_URL__', 'https://api.example');
  vi.stubGlobal('fetch', request);
  const result = askAi('/api/v1/edit', { prompt: 'x' }, new AbortController().signal, signedIn);
  return { request, result };
};
const message = async (answer: () => Promise<Response>) => {
  const error: unknown = await ask(answer).result.catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(AiRefused);
  return (error as Error).message;
};

describe('AI requests of the studio', () => {
  it('sends the session only when someone is signed in', async () => {
    for (const signedIn of [true, false]) {
      const { request, result } = ask(async () => Response.json({ ok: 1 }), signedIn);
      expect(await result).toEqual({ ok: 1 });
      expect(request.mock.calls[0]![1].credentials).toBe(signedIn ? 'include' : 'omit');
    }
  });

  it('tells the user why the server refused', async () => {
    const texts = [];
    for (const reason of AI_REFUSALS)
      texts.push(await message(async () => Response.json({ reason }, { status: 429 })));
    texts.push(await message(async () => Response.json({}, { status: 401 })));
    expect(new Set(texts).size).toBe(AI_REFUSALS.length + 1);
  });

  it('hides everything else behind one message', async () => {
    const failures = [
      () => Promise.reject(new Error('secret')),
      async () => new Response('<html>', { status: 502 }),
      async () => new Response('null', { status: 500 }),
      async () => Response.json({ reason: 'toString' }, { status: 503 }),
      async () => new Response('not JSON'),
    ];
    for (const failure of failures)
      expect(await message(failure)).toBe('Could not get a proposal. Try again.');
  });
});
