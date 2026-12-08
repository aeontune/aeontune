import { describe, expect, it, vi } from 'vitest';
import { URL } from 'node:url';
import { prepareTestRuntime } from '../tools/test-runtime-database.mjs';

const runtime = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn().mockResolvedValue({ rows: [] }),
  end: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('pg', () => ({
  default: {
    Client: class {
      constructor() {
        return runtime;
      }
    },
  },
}));

const service = { id: 'srv-dcbergq9lscs73eh9rjg', type: 'web_service' };
const domain = { name: 'api-test.aeontune.com', verificationStatus: 'verified' };
const env = { RENDER_TEST_SERVICE_ID: service.id, RENDER_API_KEY: 'mock-key' };
const connection = { host: 'dpg-test-a.frankfurt-postgres.render.com', port: 5432 };

describe('test runtime Render safeguards', () => {
  it('rejects a conflicting domain before accessing credentials or mutating PostgreSQL', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(globalThis.Response.json(service))
      .mockResolvedValueOnce(globalThis.Response.json({ ...domain, server: { id: 'srv-other' } }));
    const client = { query: vi.fn() };
    await expect(prepareTestRuntime(client, connection, vi.fn(), env, fetcher)).rejects.toThrow(
      'Render did not confirm the expected test service and domain.',
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(client.query).not.toHaveBeenCalled();
  });

  it.each([
    'postgresql://admin:mock-password@dpg-other-a/aeontune_testing',
    'postgresql://admin:mock-password@dpg-test-a/aeontune_production',
  ])('does not change settings or roles for a mismatched database', async (value) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(globalThis.Response.json(service))
      .mockResolvedValueOnce(globalThis.Response.json(domain))
      .mockResolvedValueOnce(globalThis.Response.json({ value }));
    const client = { query: vi.fn() };
    await expect(prepareTestRuntime(client, connection, vi.fn(), env, fetcher)).rejects.toThrow(
      'The Render and migration URLs must identify the same test database.',
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(client.query).not.toHaveBeenCalled();
  });

  it('updates only the test DATABASE_URL after the new role passes verification', async () => {
    const value = 'postgresql://admin:mock-password@dpg-test-a/aeontune_testing';
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(globalThis.Response.json(service))
      .mockResolvedValueOnce(globalThis.Response.json(domain))
      .mockResolvedValueOnce(globalThis.Response.json({ value }))
      .mockResolvedValueOnce(globalThis.Response.json({ value }))
      .mockResolvedValueOnce(new globalThis.Response(null, { status: 204 }));
    const check = vi.fn();
    const client = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    expect(await prepareTestRuntime(client, connection, check, env, fetcher)).toBe(true);

    expect(check).toHaveBeenCalledWith(runtime);
    const writes = fetcher.mock.calls.filter(([, request]) => request.method !== 'GET');
    expect(writes).toHaveLength(1);
    const [[path, request]] = writes;
    expect(path).toBe(`https://api.render.com/v1/services/${service.id}/env-vars/DATABASE_URL`);
    const configured = new URL(JSON.parse(request.body).value);
    expect(configured.hostname).toBe('dpg-test-a');
    expect(configured.pathname).toBe('/aeontune_testing');
    expect(configured.username).toBe('aeontune_testing_render_runtime');
    expect(configured.password).toMatch(/^[a-f0-9]{64}$/);
  });
});
