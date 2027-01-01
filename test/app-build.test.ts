import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HtmlTagDescriptor, Plugin } from 'vite';
import config from '../vite.config.js';

afterEach(() => vi.unstubAllEnvs());

async function headTags(env: Record<string, string>) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  if (typeof config !== 'function') throw new Error('The Vite config must be a function');
  const { plugins = [] } = await config({ mode: 'production', command: 'build' });
  const tags: HtmlTagDescriptor[] = [];
  for (const plugin of plugins.flat() as Plugin[]) {
    const transform = plugin?.transformIndexHtml;
    if (typeof transform !== 'function') continue;
    const result = await (transform as () => unknown)();
    if (Array.isArray(result)) tags.push(...(result as HtmlTagDescriptor[]));
  }
  return tags;
}

describe('app build', () => {
  it('loads no script of another party, also on the public site', async () => {
    const tags = await headTags({
      API_URL: 'https://api.aeontune.com',
      PR_PREVIEW: 'false',
      PUBLIC_LANDING: 'true',
      UMAMI_WEBSITE_ID: '00000000-0000-4000-8000-000000000000',
    });
    expect(tags.filter(({ tag }) => tag === 'script')).toEqual([]);
    expect(tags).toEqual([
      {
        tag: 'meta',
        injectTo: 'head-prepend',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content:
            "default-src 'none'; connect-src 'self' data: https://api.aeontune.com; " +
            "img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; " +
            "script-src 'self' 'wasm-unsafe-eval'; style-src 'self'",
        },
      },
    ]);
  });

  it('allows the test API in a preview', async () => {
    const [policy] = await headTags({
      API_URL: 'https://api-test.aeontune.com',
      PR_PREVIEW: 'true',
      COMMIT_SHA: 'a'.repeat(40),
    });
    expect(policy.attrs?.content).toContain(
      "connect-src 'self' data: https://api-test.aeontune.com;",
    );
  });
});
