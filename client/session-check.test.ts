import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRequest } from './account.js';
import { SESSION_SLOW_MS, SESSION_TIMEOUT_MS, startSessionCheck } from './session-check.js';

vi.mock('./account.js', () => ({ accountRequest: vi.fn() }));

const request = vi.mocked(accountRequest);
const previewPath = '/pr-76/';
const anonymous = { authenticated: false, loginAvailable: true, previewPath };
const member = {
  ...anonymous,
  authenticated: true,
  user: { subject: 'test', email: 'u@example.test' },
};
const response = (session: object) => Response.json(session);
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('sign-in session check', () => {
  beforeEach(() => {
    request.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it.each([undefined, previewPath])(
    'checks availability before credentials at %s',
    async (path) => {
      request.mockResolvedValueOnce(response(anonymous)).mockResolvedValueOnce(response(member));
      const publish = vi.fn();
      startSessionCheck(path, publish);
      await flush();
      expect(request.mock.calls.map(([, options]) => options?.credentials)).toEqual([
        'omit',
        'include',
      ]);
      expect(publish.mock.calls).toEqual([[{ state: 'ready', session: member }]]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('shows a startup message while the credentialed response is still pending', async () => {
    let reply: (value: Response) => void = () => {};
    request.mockResolvedValueOnce(response(anonymous)).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        }),
    );
    const publish = vi.fn();
    startSessionCheck(previewPath, publish);
    await vi.advanceTimersByTimeAsync(SESSION_SLOW_MS);
    expect(publish.mock.calls).toEqual([[{ state: 'slow' }]]);
    reply(response(member));
    await flush();
    expect(publish).toHaveBeenLastCalledWith({ state: 'ready', session: member });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out a hanging response body, then ignores its result after a successful retry', async () => {
    let reply: (value: object) => void = () => {};
    const body = new Promise((resolve) => {
      reply = resolve;
    });
    const slowResponse = response(anonymous);
    vi.spyOn(slowResponse, 'json').mockReturnValue(body);
    request.mockResolvedValueOnce(slowResponse);
    const publish = vi.fn();
    startSessionCheck(previewPath, publish);
    await vi.advanceTimersByTimeAsync(SESSION_TIMEOUT_MS);
    expect(publish).toHaveBeenLastCalledWith({ state: 'timeout' });
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    request.mockResolvedValueOnce(response(anonymous)).mockResolvedValueOnce(response(member));
    startSessionCheck(previewPath, publish);
    await flush();
    reply(anonymous);
    await flush();
    expect(request).toHaveBeenCalledTimes(3);
    expect(publish.mock.calls.map(([result]) => result.state)).toEqual([
      'slow',
      'timeout',
      'ready',
    ]);
  });

  it('reports a request failure and recovers on a fresh check', async () => {
    request.mockRejectedValueOnce(new Error('Network failed'));
    const publish = vi.fn();
    startSessionCheck(undefined, publish);
    await flush();
    expect(publish).toHaveBeenLastCalledWith({ state: 'unavailable' });
    request.mockResolvedValueOnce(response(anonymous)).mockResolvedValueOnce(response(anonymous));
    startSessionCheck(undefined, publish);
    await flush();
    expect(publish).toHaveBeenLastCalledWith({ state: 'ready', session: anonymous });
  });

  it.each([
    [{ ...anonymous, loginAvailable: false }, 'disabled'],
    [{ ...anonymous, previewPath: '/pr-99/' }, 'inactive'],
  ])('stops without sending cookies when the availability check is %o', async (value, state) => {
    request.mockResolvedValueOnce(response(value));
    const publish = vi.fn();
    startSessionCheck(previewPath, publish);
    await flush();
    expect(publish.mock.calls).toEqual([[{ state }]]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('rechecks the preview path after sending credentials', async () => {
    request
      .mockResolvedValueOnce(response(anonymous))
      .mockResolvedValueOnce(response({ ...member, previewPath: '/pr-99/' }));
    const publish = vi.fn();
    startSessionCheck(previewPath, publish);
    await flush();
    expect(publish.mock.calls).toEqual([[{ state: 'inactive' }]]);
  });

  it('cancels a pending check when leaving the page or signing out', async () => {
    let reply: (value: Response) => void = () => {};
    request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        }),
    );
    const publish = vi.fn();
    const cancel = startSessionCheck(previewPath, publish);
    cancel();
    reply(response(anonymous));
    await vi.advanceTimersByTimeAsync(SESSION_TIMEOUT_MS);
    expect(publish).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
