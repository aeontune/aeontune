import { describe, expect, it, vi } from 'vitest';
import { URL } from 'node:url';
import { prepareRenderRuntime } from '../tools/render-runtime-database.mjs';

const prepareTestRuntime = (...args) => prepareRenderRuntime('test', ...args);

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
    const fetcher = renderFixture(service, domain, value);
    const check = vi.fn();
    const client = roleProvisioningFixture('aeontune_testing');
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

function renderFixture(serviceInfo, domainInfo, initialValue) {
  let value = initialValue;
  return vi.fn(async (path, request) => {
    if (path.endsWith(serviceInfo.id)) return globalThis.Response.json(serviceInfo);
    if (path.endsWith('/custom-domains/' + domainInfo.name)) {
      return globalThis.Response.json(domainInfo);
    }
    if (!path.endsWith('/env-vars/DATABASE_URL')) throw new Error('Unexpected Render request');
    if (request.method === 'PUT') {
      value = JSON.parse(request.body).value;
      return new globalThis.Response(null, { status: 204 });
    }
    return globalThis.Response.json({ value });
  });
}

function roleProvisioningFixture(database) {
  return {
    query: vi.fn(async (statement) => ({
      rows: statement.includes('current_database')
        ? [{ database }]
        : statement.includes('to_regprocedure')
          ? [{ installed: true }]
          : [],
    })),
  };
}

describe('production runtime Render safeguards', () => {
  const serviceInfo = { id: 'srv-dcbelvqfngtc73bsj2f0', type: 'web_service' };
  const domainInfo = { name: 'api.aeontune.com', verificationStatus: 'verified' };
  const productionEnv = {
    RENDER_PRODUCTION_SERVICE_ID: serviceInfo.id,
    RENDER_API_KEY: 'mock-key',
  };
  const value = 'postgresql://admin:mock-password@dpg-test-a/aeontune_production';

  it('updates only the verified production service and leaves an existing credential in place on retry', async () => {
    const fetcher = renderFixture(serviceInfo, domainInfo, value);
    const client = roleProvisioningFixture('aeontune_production');
    const check = vi.fn();
    const prepare = () =>
      prepareRenderRuntime('production', client, connection, check, productionEnv, fetcher);
    expect(await prepare()).toBe(true);
    expect(await prepare()).toBe(false);
    const writes = fetcher.mock.calls.filter(([, request]) => request.method === 'PUT');
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe(
      `https://api.render.com/v1/services/${serviceInfo.id}/env-vars/DATABASE_URL`,
    );
    const configured = new URL(JSON.parse(writes[0][1].body).value);
    expect(configured.pathname).toBe('/aeontune_production');
    expect(configured.username).toBe('aeontune_production_render_runtime');
    expect(check).toHaveBeenCalledTimes(2);
    expect(
      client.query.mock.calls.filter(([statement]) => statement.startsWith('CREATE ROLE')),
    ).toHaveLength(1);
  });

  it('leaves Render configuration unchanged if the new production runtime fails verification', async () => {
    const fetcher = renderFixture(serviceInfo, domainInfo, value);
    const client = roleProvisioningFixture('aeontune_production');
    const check = vi.fn().mockRejectedValue(new Error('Invalid production runtime grants'));
    await expect(
      prepareRenderRuntime('production', client, connection, check, productionEnv, fetcher),
    ).rejects.toThrow('Invalid production runtime grants');
    expect(fetcher.mock.calls.every(([, request]) => request.method === 'GET')).toBe(true);
  });
});
