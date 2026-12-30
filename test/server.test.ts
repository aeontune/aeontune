import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';

let server: Server | undefined;
afterEach(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
  server = undefined;
});

async function start(configured: boolean) {
  const app = createApp({
    origins: [],
    commitSha: 'test-commit',
    serviceName: 'aeontune-api-test',
    ...(configured ? { apiKey: 'fake-key', model: 'fake-model' } : {}),
  });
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

describe('API security gate', () => {
  it('forbids framing, sniffing and embedding of every answer', async () => {
    const url = await start(false);
    for (const path of ['/health', '/api/v1/session', '/api/v1/capabilities', '/missing']) {
      const { headers, status } = await fetch(url + path);
      // Express answers an unknown path with a policy of its own that loads nothing either.
      expect(headers.get('content-security-policy')).toBe(
        status === 404 ? "default-src 'none'" : "default-src 'none'; frame-ancestors 'none'",
      );
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('strict-transport-security')).toBe('max-age=31536000');
      expect(headers.get('cross-origin-resource-policy')).toBe('same-site');
    }
  });

  it('reports health and refuses unconfigured AI', async () => {
    const url = await start(false);
    expect(await (await fetch(url + '/health')).json()).toEqual({ status: 'ok' });
    const session = await fetch(url + '/api/v1/session');
    expect(session.headers.get('cache-control')).toBe('no-store');
    expect(await session.json()).toEqual({ authenticated: false, loginAvailable: false });
    expect(await (await fetch(url + '/version')).json()).toEqual({
      apiVersion: 1,
      commitSha: 'test-commit',
      serviceName: 'aeontune-api-test',
    });
    expect((await fetch(url + '/api/v1/compose', { method: 'POST' })).status).toBe(503);
    expect((await fetch(url + '/api/v1/access')).status).toBe(503);
    expect((await fetch(url + '/api/v1/admin/beta', { method: 'POST' })).status).toBe(503);
  });

  it('refuses AI even with provider settings and a legacy bearer token', async () => {
    const url = await start(true);
    expect(await (await fetch(url + '/api/v1/capabilities')).json()).toEqual({
      apiVersion: 1,
      ai: false,
    });
    for (const token of ['', 'legacy-token']) {
      const response = await fetch(url + '/api/v1/compose', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ prompt: 'A trance song' }),
      });
      expect(response.status).toBe(503);
    }
  });
});
