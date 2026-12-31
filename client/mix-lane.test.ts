import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { automationValue, laneOfPan, panOfLane } from '../shared/automation.js';
import { newEffect } from '../shared/channel-effects.js';
import type { AutomationPoint, CompiledArrangement } from '../shared/project.js';
import { monoTrim } from './channel-effects.js';
import { loadEffects } from './effects/node.js';
import { NO_POINTS, panSteps } from './mix-lane.js';
import { everHeard, Transport, TRANSPORT_LEAD } from './preview.js';
import type { Channel, Range } from './preview.js';

type Event = { kind: 'set' | 'linear' | 'target'; time: number; value: number; tau?: number };

/** An AudioParam that plays its events, so that a test can read its value at any time */
class FakeParam {
  events: Event[] = [];
  value = 1;
  calls = 0;
  constructor(readonly owner: FakeNode) {}
  private add(event: Event) {
    this.calls++;
    // An event stands behind those of the same time.
    const place = this.events.findIndex(({ time }) => time > event.time);
    this.events.splice(place < 0 ? this.events.length : place, 0, event);
  }
  setValueAtTime(value: number, time: number) {
    this.add({ kind: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.add({ kind: 'linear', value, time });
  }
  exponentialRampToValueAtTime() {}
  setTargetAtTime(value: number, time: number, tau: number) {
    this.add({ kind: 'target', value, time, tau });
  }
  cancelScheduledValues(from: number) {
    this.calls++;
    this.events = this.events.filter(({ time }) => time < from);
  }
  at(time: number) {
    let value = this.value;
    let since = -Infinity;
    let target: Event | undefined;
    const settle = (now: number) =>
      target
        ? target.value + (value - target.value) * Math.exp((since - now) / target.tau!)
        : value;
    for (const event of this.events) {
      if (event.time > time) {
        if (event.kind !== 'linear') break;
        const from = settle(since);
        return from + ((event.value - from) * (time - since)) / (event.time - since);
      }
      value = event.kind === 'target' ? settle(event.time) : event.value;
      target = event.kind === 'target' ? event : undefined;
      since = event.time;
    }
    return settle(time);
  }
}

class FakeNode {
  readonly port = { postMessage: () => {} };
  readonly params = new Map<string, FakeParam>();
  readonly parameters = { get: (name: string) => this.param(name) };
  connect = (target: unknown) => target;
  disconnect() {}
  param(name: string) {
    if (!this.params.has(name)) this.params.set(name, new FakeParam(this));
    return this.params.get(name)!;
  }
  get gain() {
    return this.param('gain');
  }
  get pan() {
    return this.param('pan');
  }
  get delayTime() {
    return this.param('delayTime');
  }
  threshold = {};
  knee = {};
  ratio = {};
  attack = {};
  release = {};
}

const create = () => new FakeNode();
function makeClock() {
  return {
    currentTime: 0,
    sampleRate: 48_000,
    destination: create(),
    createGain: create,
    createDelay: create,
    createStereoPanner: create,
    createDynamicsCompressor: create,
    createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
    audioWorklet: { addModule: () => Promise.resolve() },
  };
}

interface Bus {
  level: FakeNode;
  pan: FakeNode;
  effects: { panTrim?: FakeParam };
}

const BEAT = 480;
/** 120 BPM: a beat is half a second. */
const song: CompiledArrangement = {
  title: 'Song',
  bpm: 120,
  ppq: BEAT,
  duration: 8 * BEAT,
  sections: [],
  tracks: [
    { id: 'pad', name: 'Pad', channel: 0, notes: [] },
    { id: 'voice', name: 'Voice', channel: 1, notes: [], audio: [] },
  ],
};
const plain: Channel = { preset: 'pluck', gain: 0.6, pan: 0.2, muted: false, solo: false };
const volume: AutomationPoint[] = [
  { tick: BEAT, value: 0.2 },
  { tick: 3 * BEAT, value: 1 },
  { tick: 6 * BEAT, value: 0 },
];
const pan: AutomationPoint[] = [
  { tick: 0, value: 0 },
  { tick: 4 * BEAT, value: 1 },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function play(
  channel: Channel,
  { range, at, clock = makeClock() }: { range?: Range; at?: number; clock?: unknown } = {},
) {
  const context = clock as ReturnType<typeof makeClock>;
  const mix = (...channels: Channel[]) => ({ master: 1, kits: new Map(), channels });
  const player = new Transport(
    context as unknown as BaseAudioContext,
    song,
    range ?? { start: 0, end: song.duration, loop: false },
    mix(channel, plain),
    vi.fn(),
    vi.fn(),
    at,
  );
  const [{ strip }] = (
    player as unknown as { buses: { strip: Omit<Bus, 'pan'> & { output: FakeNode } }[] }
  ).buses;
  const bus = { level: strip.level, pan: strip.output, effects: strip.effects };
  return {
    player,
    clock: context,
    bus,
    update: (next: Channel, other = plain) => player.update(mix(next, other)),
    /** Let the clock run in steps of the timer, as in playback */
    run(until: number) {
      while (context.currentTime < until - 1e-9) {
        context.currentTime = Math.min(until, context.currentTime + 0.03);
        vi.advanceTimersByTime(30);
      }
    },
  };
}
const seconds = (tick: number) => TRANSPORT_LEAD + (tick / BEAT) * 0.5;
const automated: Channel = { ...plain, automation: { volume, pan } };

describe('volume and pan lanes in playback', () => {
  it('leaves a channel without them to its fader and pan, as before', () => {
    const { player, bus, update, run } = play(plain);
    player.start();
    run(1);
    update({ ...plain, gain: 0.3, pan: -1 });
    player.seek(4 * BEAT);
    for (const [param, value] of [
      [bus.level.gain, 0.3],
      [bus.pan.pan, -1],
    ] as const) {
      expect(param.events.map(({ kind }) => kind)).toEqual(['target', 'target']);
      expect(param.events.at(-1)).toMatchObject({ time: 1, value, tau: 0.006 });
    }
    player.stop();
  });

  it('moves the fader and the pan by the clock, and keeps the fader up to the first point', () => {
    const { player, bus, run } = play(automated);
    player.start();
    run(3.5);
    for (let tick = 0; tick < 6.5 * BEAT; tick += 60) {
      // A step at the first point, where the fader hands over to the lane
      const time = seconds(tick) + 1e-6;
      expect(bus.level.gain.at(time)).toBeCloseTo(automationValue(volume, tick, 0.6), 4);
      expect(bus.pan.pan.at(time)).toBeCloseTo(panOfLane(automationValue(pan, tick, 0)), 4);
    }
    expect(bus.level.gain.at(seconds(BEAT) - 0.001)).toBe(0.6);
    player.stop();
  });

  it('gives an offline render the same movement as playback', () => {
    const live = play(automated);
    live.player.start();
    live.run(3.9);
    const offline = play(automated);
    for (offline.clock.currentTime = 0; offline.clock.currentTime < 6; offline.clock.currentTime++)
      offline.player.queue(offline.clock.currentTime + 2);
    // Firefox queues everything before the start.
    const whole = play(automated);
    whole.player.queue(Infinity);
    for (let time = TRANSPORT_LEAD; time < 3.9; time += 0.011) {
      for (const { bus } of [offline, whole]) {
        expect(bus.level.gain.at(time)).toBeCloseTo(live.bus.level.gain.at(time), 6);
        expect(bus.pan.pan.at(time)).toBeCloseTo(live.bus.pan.pan.at(time), 6);
      }
    }
    // The tails behind the song keep its last level.
    expect(offline.bus.level.gain.at(7)).toBe(0);
    expect(offline.bus.pan.pan.at(7)).toBe(1);
    live.player.stop();
  });

  it('starts in the middle of the song and jumps at the moment when the new place sounds', () => {
    const { player, bus, run, clock } = play(automated, { at: 2 * BEAT });
    player.start();
    expect(bus.level.gain.at(TRANSPORT_LEAD)).toBeCloseTo(0.6, 5);
    expect(bus.pan.pan.at(TRANSPORT_LEAD)).toBeCloseTo(0, 5);
    run(0.3);
    const before = bus.level.gain.at(0.3);
    expect(before).toBeCloseTo(automationValue(volume, 2.5 * BEAT, 0), 5);
    player.seek(5 * BEAT);
    // The old place fades out at its own level.
    expect(bus.level.gain.at(clock.currentTime + 0.024)).toBeCloseTo(before, 5);
    const sounds = clock.currentTime + 0.025;
    for (const beats of [5, 5.5, 5.9])
      expect(bus.level.gain.at(sounds + (beats - 5) / 2 + 1e-6)).toBeCloseTo(
        automationValue(volume, beats * BEAT, 0),
        4,
      );
    // Back before the first point, where the fader rules
    player.seek(0);
    expect(bus.level.gain.at(sounds + 1e-6)).toBe(0.6);
    player.stop();
  });

  it('starts the lane again on every pass of a loop, also after the loop moved', () => {
    const range = { start: 2 * BEAT, end: 4 * BEAT, loop: true };
    const { player, bus, run, clock } = play(automated, { range });
    player.start();
    run(3);
    const lane = (tick: number) => automationValue(volume, tick, 0);
    for (const pass of [0, 1, 2]) {
      const start = TRANSPORT_LEAD + pass;
      expect(bus.level.gain.at(start + 1e-6)).toBeCloseTo(lane(2 * BEAT), 4);
      expect(bus.level.gain.at(start + 0.5)).toBeCloseTo(lane(3 * BEAT), 4);
      expect(bus.level.gain.at(start + 1 - 1e-4)).toBeCloseTo(lane(4 * BEAT), 3);
      expect(bus.pan.pan.at(start + 0.25)).toBeCloseTo(panOfLane(2.5 / 4), 4);
    }
    // The playhead is outside of the new loop, so that it starts over.
    player.changeLoopRange(5 * BEAT, 6 * BEAT);
    const start = clock.currentTime + 0.025;
    run(4);
    expect(bus.level.gain.at(start + 1e-6)).toBeCloseTo(lane(5 * BEAT), 4);
    expect(bus.level.gain.at(start + 0.5 + 0.25)).toBeCloseTo(lane(5.5 * BEAT), 4);
    player.stop();
  });

  it('keeps the lane on the notes when the tempo changes', () => {
    const { player, bus, run } = play(automated);
    player.start();
    run(TRANSPORT_LEAD + 0.75);
    const before = bus.level.gain.at(TRANSPORT_LEAD + 0.75);
    player.setTempo(60);
    expect(bus.level.gain.at(TRANSPORT_LEAD + 0.75)).toBeCloseTo(before, 6);
    // One beat later, which now lasts a second
    expect(bus.level.gain.at(TRANSPORT_LEAD + 1.75)).toBeCloseTo(
      automationValue(volume, 2.5 * BEAT, 0),
      5,
    );
    player.stop();
  });

  it('glides from what is heard when a lane is edited, taken over or left', () => {
    const { player, bus, run, clock, update } = play(automated);
    player.start();
    run(0.8);
    const now = clock.currentTime;
    const { gain } = bus.level;
    const heard = gain.at(now);
    const smooth = (to: number) => {
      expect(gain.at(now)).toBeCloseTo(heard, 5);
      for (let time = now; time < now + 0.05; time += 0.001)
        expect(Math.abs(gain.at(time + 0.001) - gain.at(time))).toBeLessThan(0.16);
      expect(gain.at(now + 0.05)).toBeCloseTo(to, 2);
    };
    // The same lane in a new project revision writes nothing.
    const calls = gain.calls;
    update({ ...automated, automation: { volume: volume.map((point) => ({ ...point })), pan } });
    expect(gain.calls).toBe(calls);

    update({ ...automated, automation: { volume: [{ tick: 0, value: 0.9 }], pan } });
    smooth(0.9);
    // The change is not heard yet, so the fader takes over from the level before it.
    update({ ...plain, gain: 0.1 });
    smooth(0.1);
    update(automated);
    expect(gain.at(now + 0.02)).toBeCloseTo(
      automationValue(volume, ((now + 0.02 - TRANSPORT_LEAD) / 0.5) * BEAT, 0),
      4,
    );
    player.stop();
  });

  it('puts mute and solo above the lane and comes back at the place of the song', () => {
    const { player, bus, run, clock, update } = play(automated);
    const { gain } = bus.level;
    player.start();
    run(0.6);
    update({ ...automated, muted: true });
    expect(gain.at(0.65)).toBeCloseTo(0, 3);
    run(1);
    expect(gain.at(1.1)).toBeCloseTo(0, 5);
    update(automated);
    const place = (time: number) => ((time - TRANSPORT_LEAD) / 0.5) * BEAT;
    expect(gain.at(1.1)).toBeCloseTo(automationValue(volume, place(1.1), 0), 4);
    update(automated, { ...plain, solo: true });
    expect(gain.at(clock.currentTime + 0.06)).toBeCloseTo(0, 3);
    player.stop();
  });

  it('knows which channels are heard with a lane', () => {
    const lane = (...points: [number, number][]) => ({
      volume: points.map(([tick, value]) => ({ tick, value })),
    });
    const off = { ...plain, gain: 0 };
    expect(everHeard(off, false)).toBe(false);
    expect(everHeard({ ...off, automation: lane([0, 0], [9, 0.5]) }, false)).toBe(true);
    expect(everHeard({ ...plain, automation: lane([0, 0]) }, false)).toBe(false);
    // The fader is heard before the first point.
    expect(everHeard({ ...plain, automation: lane([9, 0]) }, false)).toBe(true);
    expect(everHeard({ ...automated, muted: true }, false)).toBe(false);
    expect(everHeard(automated, true)).toBe(false);
  });
});

describe('a pan lane behind a reverb', () => {
  const room = newEffect('reverb', 'room');
  async function reverberant(channel: Channel) {
    const clock = makeClock();
    await loadEffects(clock as unknown as BaseAudioContext);
    return play(channel, { clock });
  }
  /** How far the correction of a mono channel is from the pan that is heard, in decibels */
  function error({ bus }: { bus: Bus }, time: number) {
    const wanted = monoTrim(bus.pan.pan.at(time));
    return Math.abs(20 * Math.log10((1 + bus.effects.panTrim!.at(time)) / wanted));
  }

  it('steps through the center and the places between, on the same line', () => {
    const steps = panSteps(pan);
    expect(steps).toHaveLength(17);
    expect(steps.map(({ value }) => value)).toContain(0.5);
    for (const { tick, value } of steps) expect(automationValue(pan, tick, 0)).toBeCloseTo(value);
    const back = [
      { tick: 0, value: 0.55 },
      { tick: 100, value: 0.45 },
      { tick: 200, value: 0.45 },
    ];
    expect(panSteps(back).map(({ value }) => value)).toEqual([0.55, 0.5, 0.45, 0.45]);
    expect(panSteps(NO_POINTS)).toEqual([]);
  });

  it('keeps the level of a mono channel wherever the lane is, also after a seek', async () => {
    const voice = await reverberant({ ...automated, effects: [room] });
    voice.player.start();
    voice.run(1);
    for (let time = TRANSPORT_LEAD; time < 3; time += 0.007)
      expect(error(voice, time)).toBeLessThan(0.04);
    expect(voice.bus.effects.panTrim!.at(TRANSPORT_LEAD)).toBeCloseTo(monoTrim(-1) - 1);

    // A jump builds the reverb and its correction anew.
    const before = voice.bus.effects.panTrim;
    voice.player.seek(3 * BEAT);
    expect(voice.bus.effects.panTrim).not.toBe(before);
    const sounds = voice.clock.currentTime + 0.025;
    for (let time = sounds + 1e-6; time < sounds + 0.4; time += 0.007)
      expect(error(voice, time)).toBeLessThan(0.04);
    voice.player.stop();
  });

  it('takes over a reverb that comes while the song plays, and hands it back to the knob', async () => {
    const voice = await reverberant(automated);
    voice.player.start();
    voice.run(1);
    expect(voice.bus.effects.panTrim).toBeUndefined();
    voice.update({ ...automated, effects: [room] });
    for (let time = 1; time < 1.5; time += 0.007) expect(error(voice, time)).toBeLessThan(0.05);

    voice.run(1.2);
    voice.update({ ...plain, effects: [room] });
    expect(voice.bus.pan.pan.at(1.3)).toBeCloseTo(0.2, 4);
    expect(voice.bus.effects.panTrim!.at(1.3)).toBeCloseTo(monoTrim(0.2) - 1, 4);
    voice.player.stop();
  });

  it('follows the knob on a channel without a lane', async () => {
    const voice = await reverberant({ ...plain, effects: [room] });
    voice.player.start();
    voice.run(0.5);
    voice.update({ ...plain, pan: laneOfPan(1), effects: [room] });
    const trim = voice.bus.effects.panTrim!;
    expect(trim.events.map(({ kind }) => kind)).toEqual(['target']);
    expect(trim.at(0.6)).toBeCloseTo(monoTrim(1) - 1, 4);
    voice.player.stop();
  });
});
