import { findPort } from './ports.js';
import type { PortInfo } from './ports.js';

/**
 * Where the tempo of the studio comes from and which devices get its MIDI clock. Like the ports of
 * a track this is a matter of one computer, so it stays in the local storage of the browser: it is
 * never part of a project and is never sent to the server. Only the ID and the name that the
 * browser gives a port are kept.
 */
export interface SyncChoice {
  /** The input whose clock the studio follows. Null means that the studio keeps its own tempo. */
  readonly source: PortInfo | null;
  /** The outputs that get clock, start, stop and the song position */
  readonly outputs: readonly PortInfo[];
}

export const SYNC_KEY = 'aeontune.midi-sync.v1';
/** Outputs that the browser remembers. More than a studio has ports for. */
export const MAX_SYNC_OUTPUTS = 32;
const MAX_TEXT = 200;

export const NO_SYNC: SyncChoice = { source: null, outputs: [] };

const text = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT ? value : undefined;

function port(value: unknown): PortInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, name } = value as Record<string, unknown>;
  const known = text(id);
  return known === undefined ? undefined : { id: known, name: text(name) ?? known };
}

/** Damaged data is forgotten, and anything but ports and their names is left out. */
export function parseSync(json: string | null): SyncChoice {
  try {
    const value: unknown = JSON.parse(json ?? '');
    if (typeof value !== 'object' || value === null) return NO_SYNC;
    const { source, outputs } = value as Record<string, unknown>;
    const kept: PortInfo[] = [];
    for (const entry of Array.isArray(outputs) ? outputs : []) {
      const known = port(entry);
      if (known && !kept.some(({ id }) => id === known.id)) kept.push(known);
    }
    return { source: port(source) ?? null, outputs: kept.slice(0, MAX_SYNC_OUTPUTS) };
  } catch {
    return NO_SYNC;
  }
}

/**
 * The choice with an output added or taken away. A remembered output can have got a new ID since,
 * so the outputs that are connected now tell which remembered one a port is.
 */
export function withSyncOutput(
  choice: SyncChoice,
  output: PortInfo,
  on: boolean,
  connected: readonly PortInfo[] = [],
): SyncChoice {
  const others = choice.outputs.filter(
    (chosen) => chosen.id !== output.id && findPort(connected, chosen)?.id !== output.id,
  );
  return {
    ...choice,
    outputs: (on ? [...others, output] : others).slice(-MAX_SYNC_OUTPUTS),
  };
}

export function loadSync(storage: Pick<Storage, 'getItem'> | undefined): SyncChoice {
  try {
    return parseSync(storage?.getItem(SYNC_KEY) ?? null);
  } catch {
    return NO_SYNC;
  }
}

export function saveSync(storage: Pick<Storage, 'setItem'> | undefined, choice: SyncChoice) {
  try {
    storage?.setItem(SYNC_KEY, JSON.stringify(choice));
  } catch {
    // Storage can be blocked or full. The choice still applies to this visit.
  }
}
