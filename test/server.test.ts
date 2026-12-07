import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { DEFAULT_BRIEF } from '../shared/music.js';

let server: Server | undefined;
afterEach(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
  server = undefined;
});

async function start(configured: boolean) {
  const app = createApp(
    {
      origins: [],
      commitSha: 'test-commit',
      serviceName: 'aeontune-api-test',
      ...(configured ? { accessToken: 'test-token', apiKey: 'fake-key', model: 'fake-model' } : {}),
    },
    async () => DEFAULT_BRIEF,
  );
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  const address = server!.address();
  if (!address || typeof address === 'string') throw new Error('No test address');
  return 'http://127.0.0.1:' + address.port;
}

describe('API', () => {
  it('reports health and refuses unconfigured AI', async () => {
    const url = await start(false);
    expect(await (await fetch(url + '/health')).json()).toEqual({ status: 'ok' });
    expect(await (await fetch(url + '/version')).json()).toEqual({
      apiVersion: 1,
      commitSha: 'test-commit',
      serviceName: 'aeontune-api-test',
    });
    expect((await fetch(url + '/api/v1/compose', { method: 'POST' })).status).toBe(503);
  });
  it('requires authentication and returns a validated brief from a mock provider', async () => {
    const url = await start(true);
    const post = (token?: string) =>
      fetch(url + '/api/v1/compose', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({ prompt: 'A trance song' }),
      });
    expect((await post()).status).toBe(401);
    expect(await (await post('test-token')).json()).toEqual({ brief: DEFAULT_BRIEF });
  });
});
