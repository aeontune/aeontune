/**
 * The MIDI ports that the tracks of this browser use. A port is a device of one computer, so the
 * choice stays in the local storage of the browser: it is never part of a project and is never
 * sent to the server. Only the ID and the name that the browser gives a port are kept.
 */

/** A port as the browser lists it */
export interface PortInfo {
  readonly id: string;
  readonly name: string;
}

/** The ports of one track. A port that was never chosen is undefined, and null means none. */
export interface TrackPorts {
  readonly output?: PortInfo | null;
  readonly input?: PortInfo | null;
  /** Whether the input plays through from every channel, in place of the channel of the track */
  readonly omni?: boolean;
}

export interface PortMemory {
  /** By project and track ID, oldest first */
  readonly tracks: Readonly<Record<string, TrackPorts>>;
  /** The output that was chosen last, which a track without a choice of its own uses */
  readonly lastOutput?: PortInfo;
}

export const PORTS_KEY = 'aeontune.midi-ports.v1';
/** Tracks that the browser remembers. The oldest are forgotten beyond it. */
export const MAX_REMEMBERED_TRACKS = 200;
const MAX_TEXT = 200;

export const NO_PORTS: PortMemory = { tracks: {} };

const text = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT ? value : undefined;

function port(value: unknown): PortInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, name } = value as Record<string, unknown>;
  const known = text(id);
  return known === undefined ? undefined : { id: known, name: text(name) ?? known };
}

function choice(value: unknown): PortInfo | null | undefined {
  return value === null ? null : port(value);
}

/** Damaged data is forgotten, and anything but ports, names and switches is left out. */
export function parsePorts(json: string | null): PortMemory {
  try {
    const value: unknown = JSON.parse(json ?? '');
    if (typeof value !== 'object' || value === null) return NO_PORTS;
    const { tracks, lastOutput } = value as Record<string, unknown>;
    const entries =
      typeof tracks === 'object' && tracks !== null && !Array.isArray(tracks)
        ? Object.entries(tracks as Record<string, unknown>)
        : [];
    const kept: [string, TrackPorts][] = [];
    for (const [key, entry] of entries.slice(-MAX_REMEMBERED_TRACKS)) {
      if (!text(key) || typeof entry !== 'object' || entry === null) continue;
      const { output, input, omni } = entry as Record<string, unknown>;
      const ports = withoutUnset({
        output: choice(output),
        input: choice(input),
        omni: omni === true ? true : undefined,
      });
      if (Object.keys(ports).length) kept.push([key, ports]);
    }
    const last = port(lastOutput);
    return { tracks: Object.fromEntries(kept), ...(last && { lastOutput: last }) };
  } catch {
    return NO_PORTS;
  }
}

function withoutUnset(ports: TrackPorts): TrackPorts {
  return Object.fromEntries(Object.entries(ports).filter(([, value]) => value !== undefined));
}

/** The memory after a track changed its ports. The track becomes the newest. */
export function rememberPorts(memory: PortMemory, key: string, patch: TrackPorts): PortMemory {
  const { [key]: before, ...others } = memory.tracks;
  const ports = withoutUnset({
    ...before,
    ...patch,
    omni: (patch.omni ?? before?.omni) || undefined,
  });
  const entries = Object.entries(others);
  if (Object.keys(ports).length) entries.push([key, ports]);
  return {
    tracks: Object.fromEntries(entries.slice(-MAX_REMEMBERED_TRACKS)),
    ...((patch.output ?? memory.lastOutput) && { lastOutput: patch.output ?? memory.lastOutput }),
  };
}

/**
 * The connected port of a choice: the one with its ID, or else the first with its name, since a
 * device can get a new ID when it is plugged in again.
 */
export function findPort<P extends PortInfo>(
  ports: readonly P[],
  chosen: PortInfo | null | undefined,
): P | undefined {
  if (!chosen) return undefined;
  return ports.find(({ id }) => id === chosen.id) ?? ports.find(({ name }) => name === chosen.name);
}

/** What a track sends to and listens to: its own choices, and the last output without one */
export function trackPorts(memory: PortMemory, key: string): Required<TrackPorts> {
  const { output, input, omni } = memory.tracks[key] ?? {};
  return {
    output: output === undefined ? (memory.lastOutput ?? null) : output,
    input: input ?? null,
    omni: omni === true,
  };
}

export function loadPorts(storage: Pick<Storage, 'getItem'> | undefined): PortMemory {
  try {
    return parsePorts(storage?.getItem(PORTS_KEY) ?? null);
  } catch {
    return NO_PORTS;
  }
}

export function savePorts(storage: Pick<Storage, 'setItem'> | undefined, memory: PortMemory) {
  try {
    storage?.setItem(PORTS_KEY, JSON.stringify(memory));
  } catch {
    // Storage can be blocked or full. The choice still applies to this visit.
  }
}
