import { findPort, loadPorts, rememberPorts, savePorts, trackPorts } from './ports.js';
import type { PortInfo, PortMemory, TrackPorts } from './ports.js';
import { delayOf, loadSync, saveSync, withDelay, withSyncOutput } from './sync-settings.js';
import type { DelayList, SyncChoice } from './sync-settings.js';
import type { MidiOut } from './voice.js';

/**
 * The connection of the studio to the MIDI devices of the computer. It asks for access only when
 * the user does, lists the ports as they come and go, remembers the ports of each track in this
 * browser, and plays the input of a track through to its output. It also knows which input gives
 * the studio its clock and which outputs get the clock of the studio.
 */

/** The parts of the Web MIDI API that the hub uses. The fakes of the tests have the same shape. */
export interface MidiPortLike {
  readonly id: string;
  readonly name?: string | null;
  readonly manufacturer?: string | null;
  readonly state?: string;
}
export interface MidiOutputLike extends MidiPortLike, MidiOut {}
export interface MidiInputLike extends MidiPortLike {
  onmidimessage: ((event: { data: ArrayLike<number> | null; timeStamp?: number }) => void) | null;
  close?: () => unknown;
}
export interface MidiAccessLike {
  readonly inputs: { values(): Iterable<MidiInputLike> };
  readonly outputs: { values(): Iterable<MidiOutputLike> };
  onstatechange: ((event: unknown) => void) | null;
}
export interface MidiEnvironment {
  /** Undefined where the browser has no Web MIDI */
  requestAccess?: () => Promise<MidiAccessLike>;
  /** The permission as the browser reports it without asking, where it can */
  permission?: () => Promise<string | undefined>;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

/**
 * - `idle`: nothing was asked yet. Only a click on the button of a module asks.
 * - `unsupported`: the browser has no Web MIDI.
 * - `pending`: the browser shows its question.
 * - `ready`: the ports are listed.
 * - `denied`: the user or a setting of the browser refused.
 * - `failed`: the browser has Web MIDI and could not start it.
 */
export type MidiStatus = 'idle' | 'unsupported' | 'pending' | 'ready' | 'denied' | 'failed';

export interface MidiState {
  readonly status: MidiStatus;
  readonly outputs: readonly PortInfo[];
  readonly inputs: readonly PortInfo[];
  readonly memory: PortMemory;
  /** The input that gives the clock and the outputs that get it */
  readonly sync: SyncChoice;
}

/** A MIDI track of the open project */
export interface MidiRoute {
  readonly trackId: string;
  /** From 1 to 16 */
  readonly channel: number;
}

interface Target {
  readonly out: MidiOut;
  /** From 0 to 15 */
  readonly channel: number;
}

/** What the keys and the pedal of an input hold on the output of one track */
interface Thru {
  readonly notes: Map<number, Target>;
  pedal?: Target;
}

const SUSTAIN = 64;
const ALL_NOTES_OFF = 123;
const ALL_SOUND_OFF = 120;
const SONG_POSITION = 0xf2;
/** Clock, start, continue and stop are system real-time messages, from here on */
const REAL_TIME = 0xf8;

const info = (port: MidiPortLike): PortInfo => ({
  id: port.id,
  name: port.name || port.manufacturer || 'MIDI device',
});

/** The ports that are plugged in, each with the name that the studio shows */
const connected = <P extends MidiPortLike>(ports: { values(): Iterable<P> }) =>
  [...ports.values()]
    .filter((port) => port.state !== 'disconnected')
    .map((port) => ({ ...info(port), port }));

const same = (a: readonly PortInfo[], b: readonly PortInfo[]) =>
  a.length === b.length && a.every(({ id, name }, at) => id === b[at].id && name === b[at].name);

export class MidiHub {
  private state: MidiState;
  private access?: MidiAccessLike;
  private asking?: Promise<void>;
  private readonly listeners = new Set<() => void>();
  private projectId = '';
  private routes: readonly MidiRoute[] = [];
  private readonly slots: string[] = [];
  private readonly listening = new Map<string, MidiInputLike>();
  /** The connected input that each track listens to, by track ID */
  private readonly heard = new Map<string, string>();
  private readonly thru = new Map<string, Thru>();
  /** The connected input that gives the clock */
  private clocked?: string;
  private keyboard?: {
    inputId: string;
    receive: (data: ArrayLike<number>, at?: number) => void;
    disconnected: () => void;
  };
  /**
   * Hears the clock, start, continue, stop and song position of the chosen input, each with the
   * `performance.now()` time at which it arrived where the browser tells it.
   */
  onClock?: (data: ArrayLike<number>, at: number | undefined) => void;

  constructor(private readonly env: MidiEnvironment) {
    this.state = {
      status: env.requestAccess ? 'idle' : 'unsupported',
      outputs: [],
      inputs: [],
      memory: loadPorts(env.storage),
      sync: loadSync(env.storage),
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = () => this.state;

  /** Listen to the studio keyboard alongside any port used for thru or sync. */
  listenKeyboard(
    inputId: string,
    receive: (data: ArrayLike<number>, at?: number) => void,
    disconnected: () => void,
  ) {
    const keyboard = { inputId, receive, disconnected };
    this.keyboard = keyboard;
    this.listen();
    return () => {
      if (this.keyboard !== keyboard) return;
      this.keyboard = undefined;
      this.listen();
    };
  }

  /** Ask the browser for access. Call it from a click, since the browser may show a question. */
  request() {
    if (this.state.status === 'unsupported' || this.state.status === 'ready')
      return Promise.resolve();
    return (this.asking ??= this.connect().finally(() => (this.asking = undefined)));
  }

  /**
   * Connect without a question, which works where the user has allowed MIDI for the site before.
   * In every other case nothing happens and the button of a module stays.
   */
  async resume() {
    if (this.state.status !== 'idle' || this.asking) return;
    let permission: string | undefined;
    try {
      permission = await this.env.permission?.();
    } catch {
      permission = undefined;
    }
    if (this.state.status !== 'idle' || this.asking) return;
    if (permission === 'granted') await this.request();
    else if (permission === 'denied') this.change({ status: 'denied' });
  }

  private async connect() {
    this.change({ status: 'pending' });
    try {
      const access = await this.env.requestAccess!();
      this.access = access;
      access.onstatechange = () => this.refresh();
      this.change({ status: 'ready' });
      this.refresh();
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      const denied = name === 'SecurityError' || name === 'NotAllowedError';
      this.change({ status: denied ? 'denied' : 'failed' });
    }
  }

  /** The MIDI tracks of the open project. Their inputs play through while it is open. */
  open(projectId: string, routes: readonly MidiRoute[]) {
    const before = new Map(this.routes.map((route) => [route.trackId, route]));
    const moved = projectId !== this.projectId;
    for (const [trackId] of this.thru) {
      const route = routes.find((candidate) => candidate.trackId === trackId);
      if (moved || route?.channel !== before.get(trackId)?.channel) this.release(trackId);
    }
    this.projectId = projectId;
    this.routes = routes;
    this.listen();
  }

  close() {
    this.open('', []);
  }

  /** A number for a track, which the voice of the track carries among its values */
  slot(trackId: string) {
    const known = this.slots.indexOf(trackId);
    return known >= 0 ? known : this.slots.push(trackId) - 1;
  }

  /** The connected output of a slot, for a track of the open project */
  output = (slot: number): MidiOut | undefined => this.outputOf(this.slots[slot] ?? '');

  private outputOf(trackId: string) {
    if (!this.access || !this.routes.some((route) => route.trackId === trackId)) return undefined;
    return findPort(connected(this.access.outputs), this.portsOf(trackId).output)?.port;
  }

  /** The ports of a track of the open project, with the last output for a track without a choice */
  portsOf(trackId: string) {
    return trackPorts(this.state.memory, this.key(trackId));
  }

  /** Remember a port of a track, or that the input plays through from every channel. */
  choose(trackId: string, patch: TrackPorts) {
    this.release(trackId);
    const memory = rememberPorts(this.state.memory, this.key(trackId), patch);
    savePorts(this.env.storage, memory);
    this.change({ memory });
    this.listen();
  }

  /** Follow the clock of an input, or keep the tempo of the studio with null. */
  chooseSyncSource(source: PortInfo | null) {
    this.changeSync({ ...this.state.sync, source });
    this.listen();
  }

  /** Send the clock of the studio to an output, or stop sending it there. */
  chooseSyncOutput(output: PortInfo, on: boolean) {
    this.changeSync(withSyncOutput(this.state.sync, output, on, this.state.outputs));
  }

  /**
   * Time the clock of a port later than the sound of the browser, or earlier with less than 0
   * milliseconds. With a channel it is the delay of the notes of that channel.
   */
  chooseDelay(list: DelayList, port: PortInfo, ms: number, channel?: number) {
    this.changeSync(withDelay(this.state.sync, list, port, ms, channel));
  }

  /**
   * The delay of an output in milliseconds: of its clock, or with a channel from 1 to 16 of the
   * notes of that channel.
   */
  outputDelay = (out: MidiOut, channel?: number) => {
    const { sync, outputs } = this.state;
    const port = info(out as MidiOutputLike);
    return channel === undefined
      ? delayOf(sync, 'clockDelays', port, outputs)
      : delayOf(sync, 'noteDelays', port, outputs, channel);
  };

  /** How much later than the clock of its source the studio plays, in milliseconds */
  get sourceDelay() {
    const { sync, inputs } = this.state;
    const source = findPort(inputs, sync.source) ?? sync.source;
    return source ? delayOf(sync, 'inputDelays', source, inputs) : 0;
  }

  /**
   * Milliseconds by which the earliest gear is ahead of the sound of the browser, among the outputs
   * that get the clock and the tracks of the open project
   */
  get earliest() {
    const delays = this.syncOutputs().map((out) => this.outputDelay(out));
    for (const { trackId, channel } of this.routes) {
      const out = this.outputOf(trackId);
      if (out) delays.push(this.outputDelay(out, channel));
    }
    return Math.max(0, ...delays.map((delay) => -delay));
  }

  private changeSync(sync: SyncChoice) {
    saveSync(this.env.storage, sync);
    this.change({ sync });
  }

  /** Whether the studio follows a clock or sends one, so that it connects without a question */
  get synced() {
    const { source, outputs } = this.state.sync;
    return !!source || outputs.length > 0;
  }

  /** The connected outputs that get the clock of the studio */
  syncOutputs = (): MidiOut[] => {
    const { outputs } = this.state.sync;
    if (!this.access || !outputs.length) return [];
    const ports = connected(this.access.outputs);
    const found = outputs.map((chosen) => findPort(ports, chosen)?.port);
    return [...new Set(found.filter((port) => port !== undefined))];
  };

  /** End everything on the output and channel of a track, also notes that hang for other reasons. */
  panic(trackId: string) {
    this.release(trackId);
    const out = this.outputOf(trackId);
    const route = this.routes.find((candidate) => candidate.trackId === trackId);
    if (!out || !route) return;
    const status = 0xb0 | (route.channel - 1);
    for (const controller of [SUSTAIN, ALL_NOTES_OFF, ALL_SOUND_OFF])
      this.send(out, [status, controller, 0]);
  }

  /** End the notes that the inputs hold, as when the page goes away. */
  releaseAll() {
    for (const trackId of [...this.thru.keys()]) this.release(trackId);
  }

  private key(trackId: string) {
    return `${this.projectId}/${trackId}`;
  }

  /** List the ports again after one came or went. */
  private refresh() {
    if (!this.access) return;
    const outputs = connected(this.access.outputs).map(info);
    const inputs = connected(this.access.inputs).map(info);
    // The browser also reports ports that open and close, which changes neither list.
    if (!same(outputs, this.state.outputs) || !same(inputs, this.state.inputs))
      this.change({ outputs, inputs });
    this.listen();
  }

  /** Listen to the inputs that a track uses and to the one that gives the clock, and to no other. */
  private listen() {
    const inputs = this.access ? connected(this.access.inputs) : [];
    const wanted = new Map<string, MidiInputLike>();
    this.heard.clear();
    const clock = findPort(inputs, this.state.sync.source);
    this.clocked = clock?.id;
    if (clock) wanted.set(clock.id, clock.port);
    const keyboard = inputs.find(({ id }) => id === this.keyboard?.inputId);
    if (keyboard) wanted.set(keyboard.id, keyboard.port);
    else if (this.keyboard && this.listening.has(this.keyboard.inputId))
      this.keyboard.disconnected();
    for (const { trackId } of this.routes) {
      const found = findPort(inputs, this.portsOf(trackId).input);
      if (found) {
        wanted.set(found.id, found.port);
        this.heard.set(trackId, found.id);
      }
      // An input that went away can no longer lift its keys.
      else this.release(trackId);
    }
    for (const [id, port] of this.listening) {
      if (wanted.get(id) === port) continue;
      port.onmidimessage = null;
      try {
        void port.close?.();
      } catch {
        // A port that is gone needs no closing.
      }
      this.listening.delete(id);
    }
    for (const [id, port] of wanted) {
      if (this.listening.has(id)) continue;
      port.onmidimessage = ({ data, timeStamp }) => this.receive(id, data, timeStamp);
      this.listening.set(id, port);
    }
  }

  /**
   * Play a message of an input through to the output of every track that listens to it. The clock
   * and the transport messages of the input that gives the clock go to the one who follows it.
   */
  private receive(from: string, data: ArrayLike<number> | null, at?: number) {
    if (!data || !data.length) return;
    const status = data[0];
    if (status >= 0xf0) {
      if (from === this.clocked && (status === SONG_POSITION || status >= REAL_TIME))
        this.onClock?.(data, at);
      return;
    }
    // Only the messages of a channel pass through: notes, controllers, pressure and pitch bend.
    if (status < 0x80 || data.length < 2) return;
    if (from === this.keyboard?.inputId) this.keyboard.receive(data, at);
    const kind = status & 0xf0;
    const strike = kind === 0x90 && (data[2] ?? 0) > 0;
    const lift = kind === 0x80 || (kind === 0x90 && !strike);
    for (const route of this.routes) {
      if (this.heard.get(route.trackId) !== from) continue;
      if (!this.portsOf(route.trackId).omni && (status & 0x0f) !== route.channel - 1) continue;
      const held = this.thru.get(route.trackId);
      const sounding = lift ? held?.notes.get(data[1]) : undefined;
      const out = sounding?.out ?? this.outputOf(route.trackId);
      if (!out) continue;
      const channel = sounding?.channel ?? route.channel - 1;
      const target = { out, channel };
      if (strike || (kind === 0xb0 && data[1] === SUSTAIN)) {
        const thru = held ?? { notes: new Map<number, Target>() };
        this.thru.set(route.trackId, thru);
        if (strike) thru.notes.set(data[1], target);
        else thru.pedal = (data[2] ?? 0) >= 64 ? target : undefined;
      } else if (lift) held?.notes.delete(data[1]);
      this.send(out, [kind | channel, ...Array.from(data).slice(1)]);
    }
  }

  /** End the notes and lift the pedal that an input holds on a track. */
  private release(trackId: string) {
    const held = this.thru.get(trackId);
    if (!held) return;
    this.thru.delete(trackId);
    for (const [pitch, { out, channel }] of held.notes) this.send(out, [0x80 | channel, pitch, 0]);
    if (held.pedal) this.send(held.pedal.out, [0xb0 | held.pedal.channel, SUSTAIN, 0]);
  }

  private send(out: MidiOut, data: number[]) {
    try {
      out.send(data);
    } catch {
      // The port went away.
    }
  }

  private change(patch: Partial<MidiState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
