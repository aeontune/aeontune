import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEffect } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import type { CompiledArrangement } from '../shared/project.js';
import { ChannelEffects, insertLatency, monoTrim } from './channel-effects.js';
import { limiterLatency } from './effects/limiter.js';
import { loadEffects } from './effects/node.js';
import { vocalLatency } from './effects/vocal/latency.js';
import { masterDelay } from './master-delay.js';
import { Transport } from './preview.js';
import type { Channel } from './preview.js';

/** An audio graph that remembers its connections. A parameter leads to its node. */
class FakeNode {
  readonly to = new Set<FakeNode>();
  readonly messages: unknown[] = [];
  readonly port = { postMessage: (message: unknown) => this.messages.push(message) };
  readonly parameters = new Map(
    [
      'decay',
      'damping',
      'threshold',
      'ratio',
      'attack',
      'release',
      'gain',
      'ceiling',
      'width',
      'spread',
      'root',
      'scale',
      'tune',
      'speedMs',
      'deEss',
      'compress',
      'double',
    ].map((name) => [name, this.param()]),
  );
  readonly gain = this.param();
  readonly pan = this.param();
  readonly delayTime = this.param();
  readonly threshold = this.param();
  readonly knee = this.param();
  readonly ratio = this.param();
  readonly attack = this.param();
  readonly release = this.param();

  constructor(
    readonly context: unknown,
    readonly kind: string,
  ) {
    if (kind.startsWith('channel-')) processors.push(this);
  }
  private param() {
    return {
      owner: this,
      value: 1,
      setTargetAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
  }
  connect(target: FakeNode | { owner: FakeNode }) {
    this.to.add(target instanceof FakeNode ? target : target.owner);
    return target;
  }
  disconnect(target?: FakeNode) {
    if (!target) return this.to.clear();
    // As in a browser, where this is an error too
    if (!this.to.delete(target)) throw new Error('The nodes are not connected');
  }
}

function reached(from: FakeNode, found = new Set<FakeNode>()) {
  for (const node of from.to) if (!found.has(node)) reached(node, found.add(node));
  return found;
}

let processors: FakeNode[] = [];
const node = (value: unknown) => value as AudioNode;

function makeContext() {
  const context: Record<string, unknown> = { currentTime: 1, sampleRate: 48_000 };
  const create = (kind: string) => () => new FakeNode(context, kind);
  return Object.assign(context, {
    destination: new FakeNode(context, 'destination'),
    createGain: create('gain'),
    createDelay: create('delay'),
    createWaveShaper: create('shaper'),
    createStereoPanner: create('panner'),
    createDynamicsCompressor: create('limiter'),
    createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
    audioWorklet: { addModule: () => Promise.resolve() },
  }) as unknown as BaseAudioContext;
}
async function loaded() {
  const context = makeContext();
  await loadEffects(context);
  return context;
}

function reaches(from: FakeNode, to: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return [...from.to].some((next) => reaches(next, to, seen));
}
/** Whether a node plays into a processor, through the gate that opens after a jump */
const feeds = (from: FakeNode, detector: FakeNode) =>
  [...from.to].some(({ to }) => to.has(detector));
/** Whether a signal comes back to a node that it left */
const loops = (from: FakeNode) => [...from.to].some((next) => reaches(next, from));

const reverb = newEffect('reverb', 'room');
const compressor = newEffect('compressor', 'squeeze');
const vocal = newEffect('vocal', 'voice');
const ducker = (id: string, sidechainTrackId: string) =>
  ({ ...newEffect('compressor', id), sidechainTrackId }) as ChannelEffect;

beforeEach(() => {
  processors = [];
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => vi.unstubAllGlobals());

describe('reverb and compressor inserts', () => {
  async function chain(sidechainOf?: (id: string) => AudioNode | undefined, context?: unknown) {
    const clock = (context ?? (await loaded())) as BaseAudioContext;
    const input = new FakeNode(clock, 'input');
    const output = new FakeNode(clock, 'output');
    const effects = new ChannelEffects(clock, node(input), node(output), sidechainOf);
    return { input, output, effects };
  }

  it('puts the width behind the inserts and leaves a neutral one out', async () => {
    const { input, output, effects } = await chain();
    effects.update([], undefined, { width: 100, spread: 0 });
    expect(processors).toHaveLength(0);
    expect([...input.to]).toEqual([output]);

    effects.update([reverb], undefined, { width: 150, spread: 30 });
    const [room, width] = processors;
    expect([room.kind, width.kind]).toEqual(['channel-reverb', 'channel-width']);
    expect(width.parameters.get('width')!.value).toBe(1.5);
    expect(width.parameters.get('spread')!.value).toBe(0.3);
    expect(reaches(room, width) && reaches(width, output)).toBe(true);
    expect(reaches(width, room)).toBe(false);
    // A mono sound keeps its level behind the panner.
    expect(effects.panTrim!.value).toBeCloseTo(monoTrim(0) - 1);

    // Back at neutral it stays while the song plays, and goes with the next jump.
    effects.update([reverb], undefined, undefined);
    expect(width.parameters.get('spread')!.setTargetAtTime).toHaveBeenCalledWith(0, 1, 0.008);
    expect(processors).toHaveLength(2);
    effects.reset([reverb], 1.025, undefined);
    expect(width.messages).toEqual(['finish']);
    expect(processors.map(({ kind }) => kind)).toEqual([
      'channel-reverb',
      'channel-width',
      'channel-reverb',
    ]);
  });

  it('sets the processors, turns their settings smoothly and lets them go', async () => {
    const { input, output, effects } = await chain();
    effects.update([reverb, compressor]);
    const [room, detector] = processors;
    expect([room.kind, detector.kind]).toEqual(['channel-reverb', 'channel-compressor']);
    expect(room.parameters.get('decay')!.value).toBe(1.8);
    expect(room.parameters.get('damping')!.value).toBe(0.5);
    expect(detector.parameters.get('threshold')!.value).toBe(-24);
    expect(detector.parameters.get('attack')!.value).toBe(0.01);
    expect(reaches(input, room) && reaches(room, output)).toBe(true);
    // The compressor hears its own channel, behind the reverb.
    expect(reaches(room, detector) && reaches(detector, output)).toBe(true);

    effects.update([{ ...reverb, damping: 80 } as ChannelEffect, compressor]);
    expect(room.parameters.get('damping')!.setTargetAtTime).toHaveBeenCalledWith(0.8, 1, 0.008);
    expect(room.parameters.get('decay')!.setTargetAtTime).not.toHaveBeenCalled();
    expect(processors).toHaveLength(2);

    effects.update([compressor]);
    expect(room.messages).toEqual(['finish']);
    expect(detector.messages).toEqual([]);
    expect(room.to.size).toBe(0);
    // A seek starts with a new processor, which has no tail and turns nothing down.
    effects.reset([compressor]);
    expect(detector.messages).toEqual(['finish']);
    expect(processors).toHaveLength(3);
    // It opens when the new place sounds, and does not hear the fade of the old one.
    effects.reset([compressor], 1.025);
    const gate = [...[...input.to][0].to].find(({ to }) => to.has(processors[3]))!;
    expect(gate.gain.value).toBe(0);
    expect(gate.gain.setValueAtTime).toHaveBeenCalledWith(1, 1.025);
    effects.update([]);
    expect(processors.map(({ messages }) => messages)).toEqual(Array(4).fill(['finish']));
    expect([...input.to]).toEqual([output]);
  });

  it('passes the sound on where the browser has no audio worklets', async () => {
    const context = makeContext();
    const { input, output, effects } = await chain(undefined, context);
    effects.update([{ ...reverb, mix: 100 }, compressor]);
    expect(processors).toEqual([]);
    const [stage] = input.to;
    const dry = [...stage.to][0];
    expect(dry.gain.value).toBe(1);
    expect(reaches(dry, output)).toBe(true);
  });

  it('listens to a sidechain and leaves the other listeners of its source alone', async () => {
    const context = await loaded();
    const kick = new FakeNode(context, 'kick');
    const snare = new FakeNode(context, 'snare');
    const fader = new FakeNode(context, 'fader');
    kick.connect(fader);
    const sources = new Map([
      ['kick', kick],
      ['snare', snare],
    ]);
    const { input, effects } = await chain((id) => {
      const source = sources.get(id);
      return source && node(source);
    }, context);
    effects.update([ducker('duck', 'kick')]);
    const [detector] = processors;
    expect(feeds(kick, detector)).toBe(true);
    expect(feeds([...input.to][0], detector)).toBe(false);

    effects.update([ducker('duck', 'snare')]);
    expect([...kick.to]).toEqual([fader]);
    expect(feeds(snare, detector)).toBe(true);
    // A source that does not play is silence, and not the channel itself.
    sources.clear();
    effects.update([ducker('duck', 'snare')]);
    expect(snare.to.size).toBe(0);
    expect(feeds([...input.to][0], detector)).toBe(false);
    effects.update([newEffect('compressor', 'duck')]);
    expect(feeds([...input.to][0], detector)).toBe(true);
  });

  it('delays the dry way of a vocal processor as much as the treated one', async () => {
    const { input, output, effects } = await chain();
    effects.update([{ ...vocal, mix: 40, root: 2, scale: 'minor' } as ChannelEffect]);
    const [voice] = processors;
    expect(voice.kind).toBe('channel-vocal');
    const read = (name: string) => voice.parameters.get(name)!;
    expect(['root', 'scale', 'tune', 'speedMs'].map((name) => read(name).value)).toEqual([
      2, 2, 60, 120,
    ]);
    const [stage] = input.to;
    const waits = [...stage.to].filter(({ kind }) => kind === 'delay');
    expect(waits).toHaveLength(1);
    expect(waits[0].delayTime.value).toBeCloseTo(vocalLatency(48_000) / 48_000);
    // Nothing reaches the output without either of them.
    expect([...stage.to].every((way) => way === waits[0] || way.to.has(voice))).toBe(true);
    expect(reaches(waits[0], output) && reaches(voice, output)).toBe(true);
    expect(effects.latency).toBe(vocalLatency(48_000));

    // A key changes at once, and an amount glides. Bypass keeps the delay.
    effects.update([{ ...vocal, bypass: true, root: 7, tune: 100 } as ChannelEffect]);
    expect(read('root').setValueAtTime).toHaveBeenCalledWith(7, 1);
    expect(read('root').setTargetAtTime).not.toHaveBeenCalled();
    expect(read('tune').setTargetAtTime).toHaveBeenCalledWith(100, 1, 0.008);
    expect(effects.latency).toBe(insertLatency([{ ...vocal, bypass: true }], 48_000));
    effects.update([]);
    expect(effects.latency).toBe(0);
    expect([...input.to]).toEqual([output]);
  });

  it('fades between the two times when a late insert comes or goes while the channel plays', async () => {
    vi.useFakeTimers();
    try {
      const { input, output, effects } = await chain();
      effects.update([vocal], undefined, undefined, true);
      // The direct way stays until it is silent, and the late one is not heard before it is gone.
      expect(input.to.has(output)).toBe(false);
      const [direct, stage] = input.to;
      expect(direct.gain.setTargetAtTime).toHaveBeenCalledWith(0, 1, 0.003);
      expect(reaches(direct, output)).toBe(true);
      expect(reaches(stage, output)).toBe(false);
      vi.runAllTimers();
      expect([...input.to]).toEqual([stage]);
      expect(reaches(direct, output)).toBe(false);
      const exit = [...reached(stage)].find(({ to }) => to.has(output))!;
      const opens = 1 + vocalLatency(48_000) / 48_000;
      expect(exit.gain.setValueAtTime).toHaveBeenLastCalledWith(0, opens);
      expect(exit.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, opens + 0.01);

      effects.update([], undefined, undefined, true);
      expect(input.to.has(stage)).toBe(true);
      expect(processors[0].messages).toEqual([]);
      vi.runAllTimers();
      expect(processors[0].messages).toEqual(['finish']);
      expect(input.to.size).toBe(1);
      expect(reaches([...input.to][0], output)).toBe(true);
      expect(effects.latency).toBe(0);
      // A channel that is taken away in between stays silent.
      effects.update([vocal], undefined, undefined, true);
      effects.dispose();
      vi.runAllTimers();
      expect(input.to.size).toBe(0);
      expect(reaches(input, output)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a late insert fade out at a jump before it goes', async () => {
    vi.useFakeTimers();
    try {
      const { input, output, effects } = await chain();
      effects.update([vocal]);
      const [old] = processors;
      const stage = [...input.to][0];
      effects.reset([vocal], 1.025);
      expect(input.to.has(stage)).toBe(false);
      expect(old.messages).toEqual([]);
      expect(reaches(old, output)).toBe(true);
      vi.runAllTimers();
      expect(old.messages).toEqual(['finish']);
      expect(reaches(old, output)).toBe(false);
      expect(reaches(processors[1], output)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the level of a mono channel whose reverb is stereo, wherever it is panned', () => {
    for (let pan = -1; pan <= 1; pan += 0.125) {
      const mono = ((pan + 1) * Math.PI) / 4;
      const wanted = [Math.cos(mono), Math.sin(mono)];
      // The panner of Web Audio for a stereo sound with the same signal on both sides
      const x = ((pan <= 0 ? pan + 1 : pan) * Math.PI) / 2;
      const stereo = pan <= 0 ? [1 + Math.cos(x), Math.sin(x)] : [Math.cos(x), 1 + Math.sin(x)];
      stereo.forEach((side, index) => expect(side * monoTrim(pan)).toBeCloseTo(wanted[index], 10));
    }
  });
});

describe('channels in playback', () => {
  const plain: Channel = { preset: 'pluck', gain: 0.6, pan: 0, muted: false, solo: false };
  const song = (...ids: string[]): CompiledArrangement => ({
    title: 'Song',
    bpm: 120,
    ppq: 480,
    duration: 1920,
    sections: [],
    tracks: ids.map((id, channel) => ({ id, name: id, channel, notes: [] })),
  });
  const mixOf = (...channels: Channel[]) => ({ master: 1, kits: new Map(), channels });
  const duck = (id: string, source: string): Channel => ({
    ...plain,
    effects: [ducker(id, source)],
  });

  async function transport(tracks: CompiledArrangement, ...channels: Channel[]) {
    const context = await loaded();
    const panners: FakeNode[] = [];
    context.createStereoPanner = () => {
      const panner = new FakeNode(context, 'panner');
      panners.push(panner);
      return panner as unknown as StereoPannerNode;
    };
    const player = new Transport(
      context,
      tracks,
      { start: 0, end: tracks.duration, loop: true },
      mixOf(...channels),
      vi.fn(),
      vi.fn(),
    );
    return { player, panners };
  }
  /** The nodes that a detector listens to, found from the inside of the transport */
  const sources = (player: Transport, detector: FakeNode) =>
    (player as unknown as { buses: { strip: { toned: FakeNode } }[] }).buses.flatMap(
      ({ strip: { toned } }, index) => (feeds(toned, detector) ? [index] : []),
    );

  it('hears a muted source before its fader, and two channels that hear each other make no loop', async () => {
    const { player, panners } = await transport(
      song('pad', 'kick'),
      { ...duck('one', 'kick'), effects: [reverb, ducker('one', 'kick')] },
      { ...duck('two', 'pad'), muted: true },
    );
    const [room, one, two] = processors;
    expect(sources(player, one)).toEqual([1]);
    expect(sources(player, two)).toEqual([0]);
    // The gain of the detector reaches its own channel only.
    expect(reaches(one, panners[0])).toBe(true);
    expect(reaches(one, panners[1])).toBe(false);
    // Neither the inserts nor the fader of the source come before the tap.
    expect(reaches(room, two)).toBe(false);
    const { buses } = player as unknown as {
      buses: { strip: { input: FakeNode; level: FakeNode } }[];
    };
    for (const {
      strip: { input, level },
    } of buses) {
      expect(loops(input)).toBe(false);
      expect(reaches(level, one) || reaches(level, two)).toBe(false);
    }
    player.stop();
    expect(processors.every(({ messages }) => messages.includes('finish'))).toBe(true);
  });

  it('follows its source through a new order, a seek and the end of the source', async () => {
    const pad = duck('one', 'kick');
    const { player } = await transport(song('bass', 'kick', 'pad'), plain, plain, pad);
    expect(sources(player, processors[0])).toEqual([1]);
    player.update(mixOf(pad, plain, plain), song('pad', 'bass', 'kick'));
    expect(sources(player, processors[0])).toEqual([2]);
    expect(processors).toHaveLength(1);

    player.seek(960);
    expect(processors).toHaveLength(2);
    expect(processors[0].messages).toEqual(['finish']);
    expect(sources(player, processors[0])).toEqual([]);
    expect(sources(player, processors[1])).toEqual([2]);

    // The track of the source is gone. The edit of the project bypasses the compressor as well.
    player.update(mixOf(pad, plain), song('pad', 'bass'));
    expect(sources(player, processors[1])).toEqual([]);
    // Undo brings it back.
    player.update(mixOf(pad, plain, plain), song('pad', 'bass', 'kick'));
    expect(sources(player, processors[1])).toEqual([2]);
    player.stop();
  });

  const buses = (player: Transport) =>
    (player as unknown as { buses: { strip: { output: FakeNode; level: FakeNode } }[] }).buses.map(
      ({ strip }) => ({ pan: strip.output, level: strip.level }),
    );
  const late = vocalLatency(48_000) / 48_000;

  it('adds no delay to a song without a late insert', async () => {
    const { player } = await transport(song('pad', 'kick'), duck('one', 'kick'), plain);
    for (const { pan } of buses(player))
      expect([...pan.to].map(({ kind }) => kind)).toEqual(['gain']);
    expect(buses(player)[0].pan.to).toEqual(buses(player)[1].pan.to);
    player.stop();
  });

  it('lets the other channels wait for a vocal processor, and its lanes come later', async () => {
    const volume = [
      { tick: 0, value: 0.2 },
      { tick: 480, value: 1 },
    ];
    const sung: Channel = { ...plain, effects: [vocal], automation: { volume } };
    const other: Channel = { ...plain, automation: { volume } };
    const { player } = await transport(song('voice', 'keys'), sung, other);
    const [voice, keys] = buses(player);
    expect([...voice.pan.to].map(({ kind }) => kind)).toEqual(['gain']);
    const [wait] = keys.pan.to;
    expect(wait.kind).toBe('delay');
    expect(wait.delayTime.value).toBeCloseTo(late);
    const clock = (player as unknown as { context: object }).context;
    expect(masterDelay(clock)).toBeCloseTo(late + limiterLatency(48_000) / 48_000);

    player.queue(1.5);
    const ramp = ({ level }: { level: FakeNode }) =>
      level.gain.linearRampToValueAtTime.mock.calls.at(-1)![1] as number;
    expect(ramp(voice) - ramp(keys)).toBeCloseTo(late);

    // Without the insert the keys come back to their own time, with a fade between the two.
    player.update(mixOf({ ...sung, effects: [] }, other));
    expect(masterDelay(clock)).toBeCloseTo(limiterLatency(48_000) / 48_000);
    expect(keys.pan.to.size).toBe(2);
    player.stop();
  });
});
