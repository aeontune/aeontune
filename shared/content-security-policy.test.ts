import { describe, expect, it } from 'vitest';
import {
  contentSecurityPolicy,
  resourceDirectives,
  scriptSources,
  STYLE_SOURCES,
} from './content-security-policy.js';

describe('content security policy', () => {
  it('allows the page itself and the API, and nothing else', () => {
    expect(contentSecurityPolicy({ apiUrl: 'https://api.aeontune.com', analytics: false })).toBe(
      "default-src 'none'; connect-src 'self' data: https://api.aeontune.com; img-src 'self'; " +
        "font-src 'self'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self'",
    );
  });

  it('adds the analytics script and its collector only with analytics', () => {
    const policy = contentSecurityPolicy({ apiUrl: 'https://api.aeontune.com', analytics: true });
    expect(policy).toContain("script-src 'self' https://cloud.umami.is;");
    expect(policy).toContain(
      "connect-src 'self' data: https://api.aeontune.com https://gateway.umami.is;",
    );
    expect(contentSecurityPolicy({ analytics: false })).not.toContain('umami');
  });

  it('allows WebAssembly only where a page asks for it', () => {
    expect(contentSecurityPolicy({ analytics: false, wasm: true })).toContain(
      "script-src 'self' 'wasm-unsafe-eval';",
    );
    expect(contentSecurityPolicy({ analytics: true })).not.toContain('wasm');
  });

  it('names the origin of the API without its path', () => {
    expect(
      resourceDirectives({ apiUrl: 'http://localhost:4201/api/', analytics: false }),
    ).toContain("connect-src 'self' data: http://localhost:4201");
  });

  it('needs no API origin when the API serves the frontend', () => {
    expect(resourceDirectives({ apiUrl: '', analytics: false })).toContain(
      "connect-src 'self' data:",
    );
  });

  it.each([
    { apiUrl: 'https://api.aeontune.com', analytics: true },
    { apiUrl: 'https://api-test.aeontune.com', analytics: false },
    { analytics: false },
    { analytics: false, wasm: true },
  ])('never allows inline code, eval, wildcards or plain HTTP sources for %o', (settings) => {
    const policy = contentSecurityPolicy(settings).replace("'wasm-unsafe-eval'", '');
    expect(policy).not.toMatch(/unsafe-|\*|\bhttp:|\bblob:/);
    expect(policy.startsWith("default-src 'none'")).toBe(true);
    // Only fetch may read data URLs. Scripts, styles and images may not.
    expect(policy.match(/data:/g)).toHaveLength(1);
    expect([...scriptSources(settings), ...STYLE_SOURCES]).not.toContain('data:');
  });

  it('lets only the desktop app reach the commands of Tauri', () => {
    const app = { analytics: false, wasm: true };
    expect(contentSecurityPolicy({ ...app, desktop: true })).toContain(
      "connect-src 'self' data: ipc: http://ipc.localhost;",
    );
    expect(contentSecurityPolicy(app)).not.toContain('ipc');
  });
});
