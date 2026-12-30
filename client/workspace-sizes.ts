import { useSyncExternalStore } from 'react';
import { loadSizes, saveSizes } from './workspace-layout.js';
import type { WorkspaceSizes } from './workspace-layout.js';

// One copy for the studio, so that the rack, the panels and the sidebar agree.
let sizes: WorkspaceSizes | undefined;
const listeners = new Set<() => void>();

const current = () => (sizes ??= loadSizes());

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Change sizes or folded states and remember them in this browser. */
export function setWorkspaceSizes(patch: Partial<WorkspaceSizes>) {
  sizes = { ...current(), ...patch };
  saveSizes(sizes);
  for (const listener of listeners) listener();
}

/** One remembered value. The component draws again only when that value changes. */
export function useWorkspaceSize<K extends keyof WorkspaceSizes>(name: K): WorkspaceSizes[K] {
  return useSyncExternalStore(subscribe, () => current()[name]);
}
