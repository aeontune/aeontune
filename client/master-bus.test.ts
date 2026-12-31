import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompiledArrangement } from '../shared/project.js';
import { limiterLatency } from './effects/limiter.js';
import type { LimiterReport } from './effects/limiter.js';
import { loadEffects } from './effects/node.js';
import { MASTER_GAIN_DB, MasterBus } from './master-bus.js';
import { masterDelay } from './master-delay.js';
import { roundTripLatency } from './audio-track/recorder.js';
import { performanceTimeOf } from './midi-io/clock.js';
import { Transport } from './preview.js';
import type { Tap } from './preview.js';
import { heardTime } from './song-lyrics/heard-time.js';

/** An audio graph that remembers its connections and how its nodes were made */
class FakeNode {
  readonly to = new Set<unknown>();
  readonly messages: unknown[] = [];
  readonly port: {
    postMessage: (message: unknown) => void;
    onmessage: ((event: { data: LimiterReport }) => void) | null;
  } = { postMessage: (message) => this.messages.push(message), onmessage: null };
  readonly parameters = new Map(['gain', 'ceiling'].map((name) => [name, this.param()]));
  readonly gain = this.param();
  readonly pan = this.param();
  readonly threshold = this.param();
  readonly knee = this.param();
  readonly ratio = this.param();
  readonly attack = this.param();
  readonly release = this.param();

  constructor(
    readonly context: unknown,
    readonly kind: string,
    readonly options?: AudioWorkletNodeOptions,
  ) {
    made.push(this);
  }
  private param() {
    return { value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn() };
  }
  connect(target: unknown) {
    this.to.add(target);
    return target;
  }
  disconnect() {
    this.to.clear();
  }
}

let made: FakeNode[] = [];
const kinds = (kind: string) => made.filter((node) => node.kind === kind);

function makeContext(worklets = true) {
  const context: Record<string, unknown> = { currentTime: 1, sampleRate: 48_000 };
  const create = (kind: string) => () => new FakeNode(context, kind);
  return Object.assign(context, {
    destination: new FakeNode(context, 'destination'),
    createGain: create('gain'),
    createStereoPanner: create('panner'),
    createDynamicsCompressor: create('compressor'),
    createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
    ...(worklets && { audioWorklet: { addModule: () => Promise.resolve() } }),
  }) as unknown as BaseAudioContext & { destination: FakeNode };
}

const song: CompiledArrangement = {
  title: 'Song',
  bpm: 120,
  ppq: 480,
  duration: 1920,
  sections: [],
  tracks: [{ id: 'a', name: 'a', channel: 0, notes: [] }],
};
const channel = { preset: 'pluck' as const, gain: 0.6, pan: 0, muted: false, solo: false };

function play(context: BaseAudioContext, tap?: Tap) {
  return new Transport(
    context,
    song,
    { start: 0, end: song.duration, loop: false },
    { master: 0.7, kits: new Map(), channels: [channel] },
    vi.fn(),
    vi.fn(),
    0,
    tap,
  );
}

beforeEach(() => {
  made = [];
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => vi.unstubAllGlobals());

describe('master bus', () => {
  it('plays the master fader through the gain and the limiter into the output', async () => {
    const context = makeContext();
    await loadEffects(context);
    for (const tap of [undefined, 'master'] as const) {
      made = [];
      const player = play(context, tap);
      const [limiter] = kinds('master-limiter');
      const [fader] = kinds('gain');
      expect(kinds('master-limiter')).toHaveLength(1);
      expect(kinds('compressor')).toHaveLength(0);
      expect(fader.gain.value).toBe(0.7);
      // Nothing but the limiter is between the fader and the output.
      expect([...fader.to]).toEqual([limiter]);
      expect([...limiter.to]).toEqual([context.destination]);
      expect(limiter.parameters.get('gain')!.value).toBe(MASTER_GAIN_DB);
      expect(limiter.options).toMatchObject({
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        // Only playback has meters. A render gets no reports.
        processorOptions: { meter: !tap },
      });
      player.stop();
      expect(limiter.to.size).toBe(0);
      expect(limiter.messages).toEqual(['finish']);
    }
  });

  it('is not in the render of one track', async () => {
    const context = makeContext();
    await loadEffects(context);
    for (const tap of [{ track: 0 }, { track: 0, raw: true }]) {
      made = [];
      const player = play(context, tap);
      expect(kinds('master-limiter')).toHaveLength(0);
      expect(kinds('compressor')).toHaveLength(0);
      expect(kinds('gain')[0].to.size).toBe(0);
      expect(player.loudness()).toBeUndefined();
      expect(player.peak('master')).toBe(0);
      player.stop();
    }
  });

  it('falls back to the compressor node of the browser where the limiter is not loaded', () => {
    const context = makeContext(false);
    const bus = new MasterBus(context, true);
    const [native] = kinds('compressor');
    expect(kinds('master-limiter')).toHaveLength(0);
    expect(bus.input).toBe(native);
    expect(bus.output).toBe(native);
    expect([native.threshold.value, native.ratio.value]).toEqual([-8, 12]);
    expect(bus.delay).toBe(0);
    expect(bus.reading()).toBeUndefined();
    bus.dispose();
  });

  it('reads the loudness of the last 3 seconds and the lowest gain of the last second', async () => {
    const context = makeContext();
    await loadEffects(context);
    const bus = new MasterBus(context, true);
    const [limiter] = kinds('master-limiter');
    expect(bus.reading()).toBeUndefined();
    // A step of 100 ms of a stereo sine at -20 dBFS: 4800 frames in two channels
    const energy = 2 * 4800 * (10 ** (-20 / 20)) ** 2 * 0.5;
    const report = (gain: number, heard = energy) =>
      limiter.port.onmessage!({ data: { energy: heard, gain } });
    report(0.5);
    expect(bus.reading()!.shortTerm).toBeCloseTo(-20.69, 1);
    expect(bus.reading()!.reduction).toBeCloseTo(-6.02, 2);
    for (let step = 0; step < 9; step++) report(1);
    expect(bus.reading()!.reduction).toBeCloseTo(-6.02, 2);
    report(1);
    expect(bus.reading()!.reduction).toBe(0);
    // Thirty steps of silence push the sound out of the reading.
    for (let step = 0; step < 29; step++) report(1, 0);
    expect(bus.reading()!.shortTerm).toBeGreaterThan(-40);
    report(1, 0);
    expect(bus.reading()!.shortTerm).toBe(-Infinity);
  });

  it('tells what follows the place of the song how late the sound is', async () => {
    const context = makeContext();
    expect(masterDelay(context)).toBe(0);
    await loadEffects(context);
    const bus = new MasterBus(context);
    const delay = limiterLatency(48_000) / 48_000;
    expect(bus.delay).toBeCloseTo(0.00196, 5);
    expect(masterDelay(context)).toBe(delay);

    const clock = Object.assign(context, { baseLatency: 0.005, outputLatency: 0.02 });
    // A take leaves out the way through the limiter with the way out and in.
    expect(roundTripLatency(clock, { latency: 0.003 })).toBeCloseTo(0.028 + delay, 9);
    // The listener hears the place of the song later than on a clock without a master bus.
    expect(heardTime({ ...clock }, 5000)).toBeCloseTo(1 - 0.02, 9);
    expect(heardTime(clock, 5000)).toBeCloseTo(1 - 0.02 - delay, 9);
    // And other gear is played later by as much.
    const plain = { currentTime: 1, outputLatency: 0.02 };
    const late = performanceTimeOf(clock, 20_000)(1) - performanceTimeOf(plain, 20_000)(1);
    expect(late).toBeCloseTo(delay * 1000, 6);
  });
});
