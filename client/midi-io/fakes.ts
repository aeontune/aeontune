/** Stand-ins for Web MIDI and the audio clock, for the tests of the MIDI instrument */
import type { MidiAccessLike, MidiEnvironment, MidiInputLike, MidiOutputLike } from './hub.js';
import type { Flushable, VoiceHost } from './voice.js';

export type SentMessage = { data: number[]; at: number | undefined };

export class FakeOutput implements MidiOutputLike {
  state = 'connected';
  readonly sent: SentMessage[] = [];
  constructor(
    readonly id: string,
    readonly name: string,
  ) {}
  send(data: number[], timestamp?: number) {
    if (this.state !== 'connected') throw new Error('InvalidStateError');
    this.sent.push({ data: [...data], at: timestamp });
  }
  /** The messages as text, such as `on 60 100 @1000` */
  log() {
    return this.sent.map(({ data: [status, a, b], at }) => {
      const kind = { 0x80: 'off', 0x90: 'on', 0xb0: 'cc', 0xe0: 'bend' }[status & 0xf0] ?? 'other';
      const stamp = at === undefined ? '' : ` @${Math.round(at)}`;
      return `${kind} ${a}${kind === 'off' ? '' : ' ' + b} ch${(status & 15) + 1}${stamp}`;
    });
  }
}

export class FakeInput implements MidiInputLike {
  state = 'connected';
  closed = 0;
  onmidimessage: MidiInputLike['onmidimessage'] = null;
  constructor(
    readonly id: string,
    readonly name: string,
  ) {}
  close() {
    this.closed++;
  }
  /** A message arrives from the device. */
  play(...data: number[]) {
    this.onmidimessage?.({ data: Uint8Array.from(data) });
  }
  /** A message arrives with the time at which the browser got it. */
  stamped(at: number, ...data: number[]) {
    this.onmidimessage?.({ data: Uint8Array.from(data), timeStamp: at });
  }
}

export class FakeAccess implements MidiAccessLike {
  readonly inputs = new Map<string, FakeInput>();
  readonly outputs = new Map<string, FakeOutput>();
  onstatechange: MidiAccessLike['onstatechange'] = null;
  constructor(ports: readonly (FakeInput | FakeOutput)[] = []) {
    for (const port of ports) this.add(port);
  }
  private add(port: FakeInput | FakeOutput) {
    if (port instanceof FakeInput) this.inputs.set(port.id, port);
    else this.outputs.set(port.id, port);
  }
  plug(port: FakeInput | FakeOutput) {
    port.state = 'connected';
    this.add(port);
    this.onstatechange?.({ port });
  }
  /** The browser keeps an unplugged port in its list and marks it disconnected. */
  unplug(port: FakeInput | FakeOutput) {
    port.state = 'disconnected';
    this.onstatechange?.({ port });
  }
}

export class FakeStorage {
  readonly items = new Map<string, string>();
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
}

/** A browser with Web MIDI whose user answers the permission question as told */
export function fakeBrowser(
  access: FakeAccess,
  { permission = 'prompt', answer = 'allow' as 'allow' | 'refuse' | 'break' } = {},
) {
  const storage = new FakeStorage();
  const asked: string[] = [];
  const environment: MidiEnvironment = {
    storage,
    permission: () => Promise.resolve(permission),
    requestAccess: () => {
      asked.push('access');
      if (answer === 'allow') return Promise.resolve(access);
      const name = answer === 'refuse' ? 'NotAllowedError' : 'InvalidStateError';
      return Promise.reject(Object.assign(new Error(name), { name }));
    },
  };
  return { environment, storage, asked };
}

/**
 * An audio clock that the test moves by hand. Its context time 0 is heard at `origin`
 * milliseconds of the page, so a note at 1 second gets a stamp of `origin + 1000`.
 */
export class FakeClock {
  currentTime = 0;
  state = 'running';
  /** Whether the browser pairs the two clocks itself */
  paired = true;
  outputLatency = 0;
  private readonly listeners = new Set<() => void>();
  constructor(readonly origin = 5000) {}
  /** `performance.now()` */
  now = () => this.origin + this.currentTime * 1000;
  getOutputTimestamp = () =>
    this.paired
      ? { contextTime: this.currentTime, performanceTime: this.now() }
      : { contextTime: 0, performanceTime: 0 };
  createGain = () =>
    ({ connect: () => undefined, disconnect: () => undefined }) as unknown as GainNode;
  addEventListener = (_type: string, listener: () => void) => void this.listeners.add(listener);
  removeEventListener = (_type: string, listener: () => void) =>
    void this.listeners.delete(listener);
  get listening() {
    return this.listeners.size;
  }
  /** Pause or resume, as the transport does */
  setState(state: 'running' | 'suspended') {
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}

/** The audio nodes that the transport makes around a voice. They do nothing. */
function node(): unknown {
  const param = {
    value: 0,
    cancelScheduledValues: () => undefined,
    setTargetAtTime: () => undefined,
    setValueAtTime: () => undefined,
    linearRampToValueAtTime: () => undefined,
    exponentialRampToValueAtTime: () => undefined,
  };
  const made = {
    gain: param,
    pan: param,
    frequency: param,
    Q: param,
    delayTime: param,
    threshold: param,
    knee: param,
    ratio: param,
    attack: param,
    release: param,
    connect: (destination: unknown) => destination,
    disconnect: () => undefined,
    start: () => undefined,
    stop: () => undefined,
  };
  return made;
}

/** An audio context for the transport, with the clock that the test moves by hand */
export class FakeAudio extends FakeClock {
  readonly sampleRate = 48_000;
  readonly destination = {};
  /** Sounds of the browser that were started, which a MIDI track must not make */
  sources = 0;
  createStereoPanner = node;
  createDynamicsCompressor = node;
  createBiquadFilter = node;
  createDelay = node;
  createWaveShaper = node;
  createBuffer = () => ({ getChannelData: () => new Float32Array(8) });
  createOscillator = () => (this.sources++, node());
  createBufferSource = () => (this.sources++, node());
  override createGain = node as FakeClock['createGain'];
}

/** What surrounds a voice, with one output for every slot and a pump that the test turns */
export function fakeHost(clock: FakeClock, output: FakeOutput | undefined) {
  const watched = new Set<Flushable>();
  const host: VoiceHost & { out: FakeOutput | undefined; isHidden: boolean } = {
    out: output,
    isHidden: false,
    output: () => host.out,
    now: clock.now,
    hidden: () => host.isHidden,
    watch: (voice) => void watched.add(voice),
    unwatch: (voice) => void watched.delete(voice),
  };
  /** Move the clock to a time in seconds, waking the voices every 25 ms on the way. */
  const run = (until: number) => {
    while (clock.currentTime < until - 1e-9) {
      clock.currentTime = Math.min(until, Math.round((clock.currentTime + 0.025) * 1000) / 1000);
      for (const voice of [...watched]) voice.flush();
    }
  };
  return { host, watched, run };
}
