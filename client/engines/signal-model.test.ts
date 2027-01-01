import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The module as a page with this address, storage and support for WebAssembly loads it */
async function page(search: string, stored?: string, wasm = true) {
  const storage = new Map(stored ? [['aeontune.signal-model.v1', stored]] : []);
  vi.stubGlobal('location', { search });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
  if (!wasm) vi.stubGlobal('WebAssembly', undefined);
  return { storage, ...(await import('./signal-model.js')) };
}

describe('The choice of the signal model', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('is WebAssembly until someone chooses', async () => {
    expect((await page('')).signalModel()).toBe('wasm');
  });
  it('is remembered, and ignores what it does not know', async () => {
    expect((await page('', 'ts')).signalModel()).toBe('ts');
    vi.resetModules();
    expect((await page('', 'rust')).signalModel()).toBe('wasm');
  });
  it('follows the address for a visit without storing it', async () => {
    const { signalModel, storage } = await page('?dsp=ts', 'wasm');
    expect(signalModel()).toBe('ts');
    expect([...storage.values()]).toEqual(['wasm']);
  });
  it('tells the voices, and stores the choice', async () => {
    const { chooseSignalModel, onSignalModel, signalModel, storage } = await page('');
    const heard: string[] = [];
    const off = onSignalModel(() => heard.push(signalModel()));
    chooseSignalModel('ts');
    off();
    chooseSignalModel('wasm');
    expect(heard).toEqual(['ts']);
    expect([...storage.values()]).toEqual(['wasm']);
  });
  it('is TypeScript where WebAssembly does not run', async () => {
    const { signalModel, webAssemblyRuns } = await page('?dsp=wasm', 'wasm', false);
    expect(webAssemblyRuns()).toBe(false);
    expect(signalModel()).toBe('ts');
  });
});
