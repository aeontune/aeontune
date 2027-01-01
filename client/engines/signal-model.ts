/**
 * Which version of an instrument plays, where it has its signal model both in WebAssembly and in
 * TypeScript. One choice for the whole studio. It belongs to this browser and not to the project,
 * because the two sound the same.
 */
import { useSyncExternalStore } from 'react';

export type SignalModel = 'wasm' | 'ts';

const STORAGE_KEY = 'aeontune.signal-model.v1';

export const parseSignalModel = (value: unknown): SignalModel | undefined =>
  value === 'wasm' || value === 'ts' ? value : undefined;

/** `?dsp=ts` or `?dsp=wasm` in the address counts for this visit, before what was chosen last. */
function load(): SignalModel {
  const asked = new URLSearchParams(globalThis.location?.search).get('dsp');
  try {
    return parseSignalModel(asked) ?? parseSignalModel(localStorage.getItem(STORAGE_KEY)) ?? 'wasm';
  } catch {
    return parseSignalModel(asked) ?? 'wasm';
  }
}

let chosen: SignalModel | undefined;
let runs: boolean | undefined;
const listeners = new Set<() => void>();

/** Whether this browser and the content policy of the page allow WebAssembly */
export function webAssemblyRuns() {
  if (runs === undefined)
    try {
      // The smallest module there is: the signature and the version
      runs = !!new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
    } catch {
      runs = false;
    }
  return runs;
}

export const signalModel = (): SignalModel => (webAssemblyRuns() ? (chosen ??= load()) : 'ts');

/** Play the other version from the next note on, and remember it in this browser. */
export function chooseSignalModel(model: SignalModel) {
  chosen = model;
  try {
    localStorage.setItem(STORAGE_KEY, model);
  } catch {
    // Storage can be blocked or full. The choice still applies to this visit.
  }
  for (const listener of [...listeners]) listener();
}

export function onSignalModel(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Tell a voice of this context about every change, until the returned function is called. A file is
 * rendered with the version that was chosen when it began.
 */
export const followSignalModel = (
  context: BaseAudioContext,
  change: (model: SignalModel) => void,
) => ('startRendering' in context ? () => undefined : onSignalModel(() => change(signalModel())));

export const useSignalModel = () => useSyncExternalStore(onSignalModel, signalModel);
