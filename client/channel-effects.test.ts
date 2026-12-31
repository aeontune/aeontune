import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEffect } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import type { CompiledArrangement } from '../shared/project.js';
import { ChannelEffects, monoTrim } from './channel-effects.js';
import { loadEffects } from './effects/node.js';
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

describe('sidechains in playback', () => {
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
});
