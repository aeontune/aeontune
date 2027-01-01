import { useSyncExternalStore } from 'react';

export type SignalModel = 'wasm' | 'ts';

interface InstrumentSettings {
  readonly enabled: boolean;
  readonly excluded: readonly string[];
}

const storageKey = 'aeontune.wasm-instruments.v1';
const defaults: InstrumentSettings = { enabled: false, excluded: [] };
const listeners = new Set<() => void>();
const offlineSettings = new WeakMap<BaseAudioContext, InstrumentSettings>();
let settings: InstrumentSettings | undefined;
let supported: boolean | undefined;

function readSettings(): InstrumentSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (typeof saved?.enabled === 'boolean' && Array.isArray(saved.excluded)) {
      return {
        enabled: saved.enabled,
        excluded: saved.excluded.filter((id: unknown) => typeof id === 'string'),
      };
    }
  } catch {
    // Storage can be blocked or the saved value can be invalid.
  }
  return defaults;
}

export const instrumentSettings = () => (settings ??= readSettings());

function saveSettings(next: InstrumentSettings) {
  settings = next;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Keep the new settings for this visit even if storage is unavailable.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useInstrumentSettings = () => useSyncExternalStore(subscribe, instrumentSettings);

export function enableWasmInstruments(enabled: boolean) {
  saveSettings({ ...instrumentSettings(), enabled });
}

export function enableWasmInstrument(id: string, enabled: boolean) {
  const current = instrumentSettings();
  const excluded = new Set(current.excluded);
  if (enabled) excluded.delete(id);
  else excluded.add(id);
  saveSettings({ ...current, excluded: [...excluded] });
}

export function webAssemblyRuns() {
  if (supported === undefined) {
    try {
      // The smallest WASM module checks browser and content security policy support.
      new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
      supported = true;
    } catch {
      supported = false;
    }
  }
  return supported;
}

/** All passes of one WAV export use the settings captured when it began. */
export function setOfflineInstrumentSettings(
  context: OfflineAudioContext,
  snapshot: InstrumentSettings,
) {
  offlineSettings.set(context, snapshot);
}

export function signalModel(context: BaseAudioContext, id: string): SignalModel {
  const { enabled, excluded } = offlineSettings.get(context) ?? instrumentSettings();
  return enabled && !excluded.includes(id) && webAssemblyRuns() ? 'wasm' : 'ts';
}

export function followSignalModel(
  context: BaseAudioContext,
  id: string,
  change: (model: SignalModel) => void,
) {
  if ('startRendering' in context) return () => undefined;
  let previous = signalModel(context, id);
  return subscribe(() => {
    const next = signalModel(context, id);
    if (next === previous) return;
    previous = next;
    change(next);
  });
}
