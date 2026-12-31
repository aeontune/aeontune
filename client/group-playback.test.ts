import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEffect } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import type { CompiledArrangement, ProjectGroup } from '../shared/project.js';
import { loadEffects } from './effects/node.js';
import { vocalLatency } from './effects/vocal/latency.js';
import { Transport, TRANSPORT_LEAD } from './preview.js';
import type { Channel, Tap } from './preview.js';

type Call = { value: number; time: number };

/** A parameter that refuses what a browser refuses, and remembers its lanes */
class FakeParam {
  value = 1;
  ramps: Call[] = [];
  targets: Call[] = [];
  constructor(readonly owner: FakeNode) {}
  private check(...values: number[]) {
    for (const value of values)
      if (!Number.isFinite(value)) throw new TypeError('The value is not finite');
  }
  setValueAtTime(value: number, time: number) {
    this.check(value, time);
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.check(value, time);
    this.ramps.push({ value, time });
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.check(value, time);
  }
  setTargetAtTime(value: number, time: number, tau: number) {
    this.check(value, time, tau);
    this.targets.push({ value, time });
  }
  cancelScheduledValues(time: number) {
    this.check(time);
    this.ramps = this.ramps.filter((ramp) => ramp.time < time);
  }
}

/** An audio graph that remembers its connections, and that throws where a browser does */
class FakeNode {
  readonly to = new Set<FakeNode>();
  readonly port = { postMessage: () => {} };
  private readonly params = new Map<string, FakeParam>();
  readonly parameters = { get: (name: string) => this.param(name) };
  fftSize = 0;
  constructor(
    readonly context: unknown,
    readonly kind: string,
  ) {
    made.push(this);
  }
  private param(name: string) {
    if (!this.params.has(name)) this.params.set(name, new FakeParam(this));
    return this.params.get(name)!;
  }
  gain = this.param('gain');
  pan = this.param('pan');
  delayTime = this.param('delayTime');
  frequency = this.param('frequency');
  Q = this.param('Q');
  threshold = this.param('threshold');
  knee = this.param('knee');
  ratio = this.param('ratio');
  attack = this.param('attack');
  release = this.param('release');
  getFloatTimeDomainData(samples: Float32Array) {
    samples.fill(0.5);
  }
  connect(target: FakeNode | FakeParam) {
    this.to.add(target instanceof FakeNode ? target : target.owner);
    return target;
  }
  disconnect(target?: FakeNode) {
    if (!target) return this.to.clear();
    if (!this.to.delete(target)) throw new Error('The nodes are not connected');
  }
}

let made: FakeNode[] = [];
const late = vocalLatency(48_000) / 48_000;

async function makeClock() {
  const clock = { currentTime: 0, sampleRate: 48_000 };
  const create = (kind: string) => () => new FakeNode(clock, kind);
  Object.assign(clock, {
    destination: new FakeNode(clock, 'destination'),
    createGain: create('gain'),
    createDelay: create('delay'),
    createBiquadFilter: create('filter'),
    createAnalyser: create('analyser'),
    createStereoPanner: create('panner'),
    createDynamicsCompressor: create('limiter'),
    createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
    audioWorklet: { addModule: () => Promise.resolve() },
  });
  await loadEffects(clock as unknown as BaseAudioContext);
  return clock;
}

const plain: Channel = { preset: 'pluck', gain: 0.6, pan: 0, muted: false, solo: false };
const grouped: Channel = { ...plain, groupId: 'bus' };
const bus: ProjectGroup = { id: 'bus', name: 'Bus', muted: false, solo: false, gain: 0.8, pan: 0 };
const vocal = newEffect('vocal', 'voice');
const duck = (sidechainTrackId: string) =>
  ({ ...newEffect('compressor', 'duck'), sidechainTrackId }) as ChannelEffect;
const song: CompiledArrangement = {
  title: 'Song',
  bpm: 120,
  ppq: 480,
  duration: 1920,
  sections: [],
  tracks: ['one', 'two', 'solo'].map((id, channel) => ({ id, name: id, channel, notes: [] })),
};

interface Strip {
  input: FakeNode;
  toned: FakeNode;
  level: FakeNode;
  output: FakeNode;
}
type Inside = {
  buses: { strip: Strip }[];
  groups: Map<string, { strip: Strip }>;
  leaving: Set<unknown>;
  master: FakeNode;
};

async function play(channels: Channel[], groups: ProjectGroup[] = [bus], tap?: Tap) {
  const clock = await makeClock();
  const mix = (next: Channel[], groups: ProjectGroup[]) => ({
    master: 1,
    kits: new Map(),
    channels: next,
    groups,
  });
  const finished = vi.fn();
  const player = new Transport(
    clock as unknown as BaseAudioContext,
    song,
    { start: 0, end: song.duration, loop: false },
    mix(channels, groups),
    vi.fn(),
    finished,
    0,
    tap,
  );
  const inside = player as unknown as Inside;
  return {
    clock,
    player,
    finished,
    inside,
    strips: () => inside.buses.map(({ strip }) => strip),
    group: (id = 'bus') => inside.groups.get(id)!.strip,
    update: (next: Channel[], groups: ProjectGroup[]) => player.update(mix(next, groups)),
    run(until: number) {
      while (clock.currentTime < until - 1e-9) {
        clock.currentTime = Math.min(until, clock.currentTime + 0.03);
        vi.advanceTimersByTime(30);
      }
    },
  };
}

/** The longest and the shortest wait on the ways from one node to another, through delays */
function waits(from: FakeNode, to: FakeNode): number[] {
  if (from === to) return [0];
  return [...from.to].flatMap((next) =>
    waits(next, to).map((time) => time + (next.kind === 'delay' ? next.delayTime.value : 0)),
  );
}
const reaches = (from: FakeNode, to: FakeNode) => waits(from, to).length > 0;

beforeEach(() => {
  made = [];
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('groups in playback', () => {
  it('sends the tracks of a group through its channel and leaves the others on the master', async () => {
    const { player, strips, group, inside } = await play([grouped, grouped, plain]);
    const [one, two, solo] = strips();
    expect(reaches(one.output, group().input)).toBe(true);
    expect(reaches(two.output, group().input)).toBe(true);
    expect(reaches(solo.output, group().input)).toBe(false);
    // One way to the master each, so nothing is heard twice
    for (const { output } of [one, two, solo]) expect(waits(output, inside.master)).toEqual([0]);
    expect(group().level.gain.value).toBe(0.8);
    player.stop();
  });

  it('silences a group at its fader and keeps the faders of its tracks', async () => {
    const { player, strips, group, update } = await play([grouped, grouped, plain]);
    const levels = () =>
      [...strips(), group()].map(({ level }) => level.gain.targets.at(-1)!.value);
    update([grouped, grouped, plain], [{ ...bus, muted: true }]);
    expect(levels()).toEqual([0.6, 0.6, 0.6, 0]);
    // The meters of its tracks stand still, because nobody hears them.
    expect([0, 1, 2].map((track) => player.peak(track))).toEqual([0, 0, 0.5]);
    expect(player.peak({ group: 'bus' })).toBe(0.5);
    update([grouped, grouped, plain], [{ ...bus, solo: true }]);
    expect(levels()).toEqual([0.6, 0.6, 0, 0.8]);
    update([{ ...grouped, solo: true }, grouped, plain], [bus]);
    expect(levels()).toEqual([0.6, 0, 0, 0.8]);
    update([grouped, grouped, { ...plain, solo: true }], [bus]);
    expect(levels()).toEqual([0.6, 0.6, 0.6, 0]);
    player.stop();
  });

  it('moves the fader of a group by its lane, on top of the lanes of its tracks', async () => {
    const volume = (value: number) => [
      { tick: 0, value: 0 },
      { tick: 480, value },
    ];
    const track: Channel = { ...grouped, automation: { volume: volume(0.5) } };
    const lanes = { ...bus, automation: { volume: volume(1) } };
    const { player, strips, group, run } = await play([track, grouped, plain], [lanes]);
    player.start();
    run(1);
    const peak = (strip: Strip) => Math.max(...strip.level.gain.ramps.map(({ value }) => value));
    expect(peak(strips()[0])).toBeCloseTo(0.5);
    expect(peak(group())).toBeCloseTo(1);
    player.stop();
  });

  it('keeps a late track in time with its group and with the tracks outside', async () => {
    const sung = { ...grouped, effects: [vocal] };
    const { player, strips, group, inside } = await play([sung, grouped, plain]);
    const [voice, keys, solo] = strips();
    expect(waits(voice.output, inside.master)).toEqual([0]);
    expect(waits(keys.output, group().input)[0]).toBeCloseTo(late);
    expect(waits(keys.output, inside.master)[0]).toBeCloseTo(late);
    expect(waits(solo.output, inside.master)[0]).toBeCloseTo(late);
    player.stop();
  });

  it('adds the delay of a group to that of its tracks', async () => {
    const sung = { ...grouped, effects: [vocal] };
    const double = { ...bus, effects: [{ ...vocal, id: 'both' }] };
    const { player, strips, group, inside } = await play([sung, grouped, plain], [double]);
    const [voice, keys, solo] = strips();
    expect(waits(voice.output, group().input)).toEqual([0]);
    expect(waits(keys.output, group().input)[0]).toBeCloseTo(late);
    expect(waits(group().output, inside.master)).toEqual([0]);
    expect(waits(solo.output, inside.master)[0]).toBeCloseTo(2 * late);
    player.stop();
  });

  it('writes the lanes of a group as late as it hears its tracks', async () => {
    const cutoff = [
      { tick: 0, value: 0 },
      { tick: 480, value: 1 },
    ];
    const lanes: ProjectGroup = {
      ...bus,
      automation: { volume: cutoff, cutoff },
      filter: { mode: 'lowpass', enabled: true, cutoff: 1, resonance: 0 },
    };
    const sung = { ...grouped, effects: [vocal] };
    const { player, group, run, update, clock } = await play([sung, grouped, plain], [lanes]);
    player.start();
    run(0.7);
    const fader = group().level.gain;
    const beat = TRANSPORT_LEAD + 0.5;
    expect(fader.ramps.at(-1)!.time).toBeCloseTo(beat + late);
    player.seek(0);
    run(clock.currentTime + 0.5);
    const again = fader.ramps.at(-1)!.time;
    // Without the late insert everything comes at its own time again.
    const now = clock.currentTime;
    player.seek(0);
    update([grouped, grouped, plain], [lanes]);
    run(now + 0.6);
    expect(fader.ramps.at(-1)!.time).toBeCloseTo(now + 0.025 + 0.5);
    expect(again).toBeGreaterThan(beat);
    player.stop();
  });

  it('hears a group behind its equalizer, also a muted one', async () => {
    const pad = { ...plain, effects: [duck('bus')] };
    const { player, group } = await play([grouped, grouped, pad], [{ ...bus, muted: true }]);
    const detector = made.find(({ kind }) => kind === 'channel-compressor')!;
    expect(reaches(group().toned, detector)).toBe(true);
    expect(reaches(group().level, detector)).toBe(false);
    player.stop();
  });

  it('lets the kick that ducks a group wait for the latest track of the group', async () => {
    const ducked = { ...bus, effects: [duck('solo')] };
    const sung = { ...grouped, effects: [vocal] };
    const { player, strips, update } = await play([grouped, grouped, plain], [ducked]);
    const detector = made.find(({ kind }) => kind === 'channel-compressor')!;
    const kick = () => waits(strips()[2].toned, detector);
    expect(kick()).toEqual([0]);
    update([sung, grouped, plain], [ducked]);
    expect(kick()).toHaveLength(1);
    expect(kick()[0]).toBeCloseTo(late);
    update([grouped, grouped, plain], [ducked]);
    expect(kick()).toEqual([0]);
    player.stop();
  });

  it('takes tracks into a group and lets them out while the song plays', async () => {
    const { player, strips, group, inside, run, update } = await play([plain, plain, plain], []);
    player.start();
    run(0.3);
    const [one] = strips();
    update([grouped, plain, plain], [bus]);
    // The old way fades out beside the new one.
    expect(waits(one.output, inside.master)).toHaveLength(2);
    run(0.6);
    expect(waits(one.output, inside.master)).toEqual([0]);
    expect(reaches(one.output, group().input)).toBe(true);

    // The group is deleted, and its track plays on without it.
    const old = group();
    update([plain, plain, plain], []);
    expect(inside.groups.size).toBe(0);
    expect(reaches(old.input, inside.master)).toBe(true);
    run(1);
    expect(inside.leaving.size).toBe(0);
    expect(reaches(old.input, inside.master)).toBe(false);
    expect(reaches(one.output, old.input)).toBe(false);
    expect(waits(one.output, inside.master)).toEqual([0]);
    player.stop();
  });

  it('plays a song with a deleted group to its end', async () => {
    const effects = [duck('solo'), { ...vocal, id: 'late' }];
    const { player, run, update, finished } = await play(
      [grouped, grouped, plain],
      [{ ...bus, effects }],
    );
    player.start();
    run(0.5);
    player.seek(960);
    update([plain, plain, plain], []);
    player.seek(0);
    update([grouped, grouped, plain], [{ ...bus, effects }]);
    run(0.6);
    update([plain, plain, plain], []);
    run(3.5);
    expect(finished).toHaveBeenCalledExactlyOnceWith();
  });

  it('gives a render one group alone, or one track without its group', async () => {
    const heard = async (tap: Tap) => {
      const { player, clock, strips, group } = await play([grouped, grouped, plain], [bus], tap);
      const { destination } = clock as unknown as { destination: FakeNode };
      const direct = [...strips(), group()].map(({ output }) => output.to.has(destination));
      player.stop();
      return direct;
    };
    expect(await heard({ group: 'bus' })).toEqual([false, false, false, true]);
    expect(await heard({ track: 0 })).toEqual([true, false, false, false]);
  });
});
