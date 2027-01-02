import { findPort } from './ports.js';
import type { PortInfo } from './ports.js';

/** How much later than the sound of the browser a device is timed. Below 0 it is earlier. */
export interface PortDelay extends PortInfo {
  /** From 1 to 16, for the delay of the notes of one channel */
  readonly channel?: number;
  readonly ms: number;
}

/**
 * Where the tempo of the studio comes from and which devices get its MIDI clock. Like the ports of
 * a track this is a matter of one computer, so it stays in the local storage of the browser: it is
 * never part of a project and is never sent to the server. Only the ID and the name that the
 * browser gives a port are kept, and the delay that the user sets for it.
 */
export interface SyncChoice {
  /** The input whose clock the studio follows. Null means that the studio keeps its own tempo. */
  readonly source: PortInfo | null;
  /** The outputs that get clock, start, stop and the song position */
  readonly outputs: readonly PortInfo[];
  /** The delays of the clock that outputs get. They do not move notes. */
  readonly clockDelays?: readonly PortDelay[];
  /**
   * The delays of the notes of one channel of an output. Several instruments can share a port,
   * which has only one clock, so these are apart from the delay of the clock.
   */
  readonly noteDelays?: readonly PortDelay[];
  /** The delays of inputs: how much later than their clock the studio plays */
  readonly inputDelays?: readonly PortDelay[];
}
/** The lists of delays. A device can have the same name as an input and as an output. */
export type DelayList = 'clockDelays' | 'noteDelays' | 'inputDelays';

/** The largest delay in milliseconds, in both directions */
export const MAX_DELAY = 100;

export const SYNC_KEY = 'aeontune.midi-sync.v1';
/** Outputs that the browser remembers. More than a studio has ports for. */
export const MAX_SYNC_OUTPUTS = 32;
/** Delays of one list that the browser remembers. The oldest are forgotten beyond it. */
export const MAX_DELAYS = 128;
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

export const limitDelay = (ms: number) =>
  Math.max(-MAX_DELAY, Math.min(MAX_DELAY, Math.round(ms) || 0));

function delays(value: unknown, channels = false): PortDelay[] {
  return (Array.isArray(value) ? value : []).slice(-MAX_DELAYS).flatMap((entry) => {
    const known = port(entry);
    if (!known) return [];
    const { ms, channel } = entry as Record<string, unknown>;
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return [];
    if (!channels) return [{ ...known, ms: limitDelay(ms) }];
    const valid = Number.isInteger(channel) && Number(channel) >= 1 && Number(channel) <= 16;
    return valid ? [{ ...known, channel: Number(channel), ms: limitDelay(ms) }] : [];
  });
}

/**
 * The delay of a port in milliseconds: that of its ID, or else of its name, since a device can get
 * a new ID when it is plugged in again. A delay that belongs to another connected port of the same
 * name is not taken, so that two alike devices keep delays of their own.
 */
export function delayOf(
  choice: SyncChoice,
  list: DelayList,
  of: PortInfo,
  connected: readonly PortInfo[] = [],
  channel?: number,
) {
  const known = (choice[list] ?? []).filter((delay) => delay.channel === channel);
  const free = known.filter(({ id }) => id === of.id || !connected.some((port) => port.id === id));
  return findPort(free, of)?.ms ?? 0;
}

/** The choice with the delay of a port changed. The port becomes the newest. */
export function withDelay(
  choice: SyncChoice,
  list: DelayList,
  { id, name }: PortInfo,
  ms: number,
  channel?: number,
): SyncChoice {
  const others = (choice[list] ?? []).filter(
    (known) => known.id !== id || known.channel !== channel,
  );
  const delay = { id, name, ...(channel !== undefined && { channel }), ms: limitDelay(ms) };
  return {
    ...choice,
    [list]: [...others, delay].slice(-MAX_DELAYS),
  };
}

/** Damaged data is forgotten, and anything but ports, their delays and their names is left out. */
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
    const clockDelays = delays((value as Record<string, unknown>).clockDelays);
    const noteDelays = delays((value as Record<string, unknown>).noteDelays, true);
    const inputDelays = delays((value as Record<string, unknown>).inputDelays);
    return {
      source: port(source) ?? null,
      outputs: kept.slice(0, MAX_SYNC_OUTPUTS),
      ...(clockDelays.length && { clockDelays }),
      ...(noteDelays.length && { noteDelays }),
      ...(inputDelays.length && { inputDelays }),
    };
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
