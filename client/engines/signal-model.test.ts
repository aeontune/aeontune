import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageKey = 'aeontune.wasm-instruments.v1';
const live = {} as BaseAudioContext;

async function page(saved?: string) {
  const storage = new Map(saved === undefined ? [] : [[storageKey, saved]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
  return { storage, ...(await import('./signal-model.js')) };
}

describe('Experimental WASM instruments', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('starts on TypeScript even with an old preview URL or invalid settings', async () => {
    vi.stubGlobal('location', { search: '?dsp=wasm' });
    const { signalModel } = await page('invalid');
    expect(signalModel(live, 'ukko')).toBe('ts');
  });

  it('enables all ports and remembers exceptions across reloads and master-switch changes', async () => {
    const { enableWasmInstrument, enableWasmInstruments, signalModel, storage } = await page();
    enableWasmInstruments(true);
    expect(signalModel(live, 'ukko')).toBe('wasm');
    enableWasmInstrument('ukko', false);
    expect(signalModel(live, 'ukko')).toBe('ts');
    expect(signalModel(live, 'louhi')).toBe('wasm');
    enableWasmInstruments(false);
    expect(signalModel(live, 'louhi')).toBe('ts');
    vi.resetModules();
    const reloaded = await page(storage.get(storageKey));
    reloaded.enableWasmInstruments(true);
    expect(reloaded.signalModel(live, 'ukko')).toBe('ts');
    expect(reloaded.signalModel(live, 'louhi')).toBe('wasm');
  });

  it('updates playing voices only when their model changes and cleans up subscriptions', async () => {
    const { enableWasmInstrument, enableWasmInstruments, followSignalModel } = await page();
    const change = vi.fn();
    const stop = followSignalModel(live, 'ukko', change);
    enableWasmInstruments(true);
    enableWasmInstrument('louhi', false);
    enableWasmInstrument('ukko', false);
    stop();
    enableWasmInstrument('ukko', true);
    expect(change.mock.calls).toEqual([['wasm'], ['ts']]);
  });

  it('uses the same settings for each pass of a WAV export', async () => {
    const {
      enableWasmInstruments,
      instrumentSettings,
      setOfflineInstrumentSettings,
      signalModel,
      followSignalModel,
    } = await page();
    const mix = { startRendering() {} } as OfflineAudioContext;
    const stem = { startRendering() {} } as OfflineAudioContext;
    enableWasmInstruments(true);
    const snapshot = instrumentSettings();
    setOfflineInstrumentSettings(mix, snapshot);
    const change = vi.fn();
    followSignalModel(mix, 'ukko', change);
    enableWasmInstruments(false);
    setOfflineInstrumentSettings(stem, snapshot);
    expect(signalModel(mix, 'ukko')).toBe('wasm');
    expect(signalModel(stem, 'ukko')).toBe('wasm');
    expect(signalModel(live, 'ukko')).toBe('ts');
    expect(change).not.toHaveBeenCalled();
  });

  it('falls back to TypeScript where WebAssembly is unavailable', async () => {
    vi.stubGlobal('WebAssembly', undefined);
    const { enableWasmInstruments, signalModel } = await page();
    enableWasmInstruments(true);
    expect(signalModel(live, 'ukko')).toBe('ts');
  });
});
