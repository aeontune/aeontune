import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PatternPlay } from '../shared/pattern-play.js';
import type { CompiledArrangement } from '../shared/project.js';
import type { EngineNote, EngineVoice, InstrumentEngine } from './engines/engine.js';
import { FakeOutput } from './midi-io/fakes.js';
import { MidiVoice, SEND_AHEAD } from './midi-io/voice.js';
import { LIVE_RANGE, Transport, TRANSPORT_LEAD } from './preview.js';
import type { Channel, LivePatterns } from './preview.js';

const PPQ = 480;
const BAR = PPQ * 4;
const BPM = 120;
const SECONDS = 2; // of a bar

/** Plays notes like a real voice: what has started stays, and `clear` forgets the rest. */
class FakeVoice implements EngineVoice {
  node = { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode;
  notes: EngineNote[] = [];
  silenced: number[] = [];
  levels: number[] = [];
  constructor(private readonly clock: { currentTime: number }) {}
  set() {}
  level(gain: number) {
    this.levels.push(gain);
  }
  add(note: EngineNote) {
    this.notes.push(note);
  }
  clear() {
    this.notes = this.notes.filter(({ start }) => start <= this.clock.currentTime);
  }
  silence() {
    this.clear();
    const { currentTime } = this.clock;
    this.silenced.push(currentTime);
    this.notes = this.notes.map((note) => ({ ...note, end: Math.min(note.end, currentTime) }));
  }
  finish() {}
  synced = () => Promise.resolve();
  stop() {}
}

/** Patterns with a low note on tick 0 and one on every further bar, held to the end of each bar */
const bars: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7 };
const PITCH: Record<string, number> = {
  one: 41,
  two: 42,
  three: 43,
  four: 44,
  five: 45,
  seven: 47,
};

function setup(ids: string[], create?: (voice: FakeVoice) => EngineVoice) {
  const param = () => ({
    value: 0,
    cancelScheduledValues() {},
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const node = () => ({
    ...Object.fromEntries(
      [
        'gain',
        'pan',
        'frequency',
        'Q',
        'delayTime',
        'threshold',
        'knee',
        'ratio',
        'attack',
        'release',
      ].map((name) => [name, param()]),
    ),
    connect: (to: unknown) => to,
    disconnect() {},
  });
  const clicks: number[] = [];
  const clock = {
    currentTime: 10,
    sampleRate: 48_000,
    createGain: node,
    createOscillator: () => {
      let from = 0;
      return {
        ...node(),
        start: (at: number) => clicks.push((from = at)),
        stop: (at?: number) => at ?? clicks.splice(clicks.indexOf(from), 1),
      };
    },
    createDelay: node,
    createBiquadFilter: node,
    createStereoPanner: node,
    createDynamicsCompressor: node,
    createAnalyser: node,
    createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
  };
  const voices: FakeVoice[] = [];
  const engine: InstrumentEngine = {
    id: 'fake',
    label: 'Fake',
    order: 0,
    params: [],
    programs: [],
    load: () => Promise.resolve(),
    create: () => {
      const voice = new FakeVoice(clock);
      voices.push(voice);
      return create?.(voice) ?? voice;
    },
  };
  const song: CompiledArrangement = {
    title: 'Live',
    bpm: BPM,
    ppq: PPQ,
    duration: BAR,
    sections: [],
    tracks: ids.map((id, channel) => ({ id, name: id, channel, notes: [] })),
  };
  const play = new PatternPlay(PPQ, (id) => bars[id] && bars[id] * BAR);
  const pattern = (trackId: string, patternId: string): CompiledArrangement => ({
    ...song,
    duration: bars[patternId] * BAR,
    tracks: song.tracks.map((track) => ({
      ...track,
      notes:
        track.id === trackId
          ? Array.from({ length: bars[patternId] }, (_, bar) => ({
              tick: bar * BAR,
              // Too long on purpose: no note goes on behind its cycle.
              duration: BAR * 2,
              pitch: PITCH[patternId] + (bar ? 24 : 0),
              velocity: 100,
            }))
          : [],
    })),
  });
  const channel: Channel = {
    preset: 'pluck',
    engine: { engine, values: {} },
    gain: 0.6,
    pan: 0,
    muted: false,
    solo: false,
  };
  const mix = (changes: Partial<Channel> = {}) => ({
    master: 1,
    kits: new Map(),
    channels: ids.map(() => ({ ...channel, ...changes })),
  });
  const finished = vi.fn();
  const start = (
    sync?: ConstructorParameters<typeof Transport>[8],
    more?: Partial<LivePatterns>,
  ) => {
    const player = new Transport(
      clock as unknown as BaseAudioContext,
      song,
      LIVE_RANGE,
      mix(),
      vi.fn(),
      finished,
      0,
      undefined,
      sync,
      { play, pattern, ...more },
    );
    player.start();
    return player;
  };
  const zero = clock.currentTime + TRANSPORT_LEAD;
  return {
    clock,
    play,
    pattern,
    start,
    mix,
    voices,
    finished,
    /** The beats of the transport that clicked, counted from 0 */
    clicked: () => clicks.map((at) => Number((((at - zero) / SECONDS) * 4).toFixed(6))),
    /** Go on to a bar of the transport, counted from 1, at 120 BPM */
    until(bar: number) {
      const end = zero + (bar - 1) * SECONDS;
      while (clock.currentTime < end - 1e-9) {
        clock.currentTime = Math.min(end, clock.currentTime + 0.03);
        vi.advanceTimersByTime(30);
      }
    },
    /** The bars at which a voice starts each pattern over, as `pitch@bar` */
    firsts: (voice: FakeVoice, before = Infinity) =>
      voice.notes
        .map(({ pitch, start }) => [pitch, (start - zero) / SECONDS + 1] as const)
        .filter(([pitch, bar]) => pitch < 60 && bar < before - 1e-6)
        .map(([pitch, bar]) => `${pitch}@${Number(bar.toFixed(6))}`),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a transport that plays launched patterns', () => {
  it('plays a count-in, then a pattern over backing of other lengths, and each keeps its place', () => {
    const { play, start, voices, until, firsts, clicked } = setup(['rec', 'a', 'b', 'c']);
    for (const [id, slot] of Object.entries({ rec: 'four', a: 'one', b: 'three', c: 'five' }))
      play.launch(id, slot, BAR);
    const player = start(undefined, { click: (tick) => tick < BAR });
    until(6);
    player.launch('b', 'two');
    until(14);
    expect(clicked()).toEqual([0, 1, 2, 3]);
    // Bar 1 is the count-in, so the pattern comes around at bars 6 and 10.
    expect(firsts(voices[0], 14)).toEqual(['44@2', '44@6', '44@10']);
    expect(firsts(voices[1], 5)).toEqual(['41@2', '41@3', '41@4']);
    expect(firsts(voices[2], 14)).toEqual(['43@2', '43@5', '42@8', '42@10', '42@12']);
    expect(firsts(voices[3], 14)).toEqual(['45@2', '45@7', '45@12']);
    player.stop();
  });

  it('starts a cycle with what the pass before it left', () => {
    const { play, start, until, firsts, voices, pattern } = setup(['rec']);
    play.launch('rec', 'one', 0);
    const asked: number[] = [];
    const player = start(undefined, {
      upcoming: (trackId, _, tick) => {
        asked.push(tick / BAR);
        return tick === BAR ? pattern(trackId, 'two') : undefined;
      },
    });
    until(2.5);
    expect(firsts(voices[0], 2.5)).toEqual(['41@1', '42@2']);
    expect(asked).toEqual([0, 1]);
    player.stop();
  });

  it('clicks once on each beat, also after the project changed', () => {
    const { play, start, until, clicked, mix } = setup(['rec']);
    play.launch('rec', 'one', 0);
    const player = start(undefined, { click: () => true });
    until(1.3);
    player.update(mix({ preset: 'pad' as never }));
    until(3);
    const beats = clicked().filter((beat) => beat < 8);
    expect(beats).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    player.stop();
  });

  it('starts all staged patterns on the first beat and repeats each by itself', () => {
    const { play, start, voices, until, firsts, finished } = setup(['a', 'b', 'c']);
    play.launch('a', 'three', 0);
    play.launch('b', 'five', 0);
    play.launch('c', 'seven', 0);
    const player = start();
    until(106);
    const every = (pitch: number, count: number) =>
      Array.from({ length: Math.ceil(105 / count) }, (_, n) => `${pitch}@${n * count + 1}`);
    expect(firsts(voices[0], 106)).toEqual(every(43, 3));
    expect(firsts(voices[1], 106)).toEqual(every(45, 5));
    expect(firsts(voices[2], 106)).toEqual(every(47, 7));
    // One note on each bar, without a gap or a second one
    expect(
      voices.map(({ notes }) => notes.filter(({ start }) => start < 10.05 + 210 - 1e-6).length),
    ).toEqual([105, 105, 105]);
    for (const { notes } of voices)
      notes
        .slice(1)
        .forEach(({ start }, index) => expect(start - notes[index].start).toBeCloseTo(2));
    expect(finished).not.toHaveBeenCalled();
    player.stop();
  });

  it('plays the cycle to its end, releases its notes there and starts the next at its first tick', () => {
    const { play, start, voices, until, firsts } = setup(['a', 'b']);
    play.launch('a', 'three', 0);
    play.launch('b', 'four', 0);
    const player = start();
    until(2.5);
    player.launch('a', 'one');
    player.launch('b', 'two');
    until(8);
    expect(firsts(voices[0], 8)).toEqual(['43@1', '41@4', '41@5', '41@6', '41@7']);
    expect(firsts(voices[1], 8)).toEqual(['44@1', '42@5', '42@7']);
    const last = voices[1].notes.find(({ pitch, start }) => pitch === 68 && start > 16)!;
    expect(last.end).toBeCloseTo(10.05 + 4 * SECONDS, 9);
    player.stop();
  });

  it('takes the start of the old pattern back where it was queued already', () => {
    const { play, start, voices, until, firsts } = setup(['a', 'b']);
    play.launch('a', 'one', 0);
    play.launch('b', 'one', 0);
    const player = start();
    // The queue reaches 180 ms ahead, over the end of the cycle 60 ms away.
    until(2.97);
    expect(firsts(voices[0])).toEqual(['41@1', '41@2', '41@3']);
    player.launch('a', 'two');
    expect(firsts(voices[0])).toEqual(['41@1', '41@2', '42@3']);
    player.cancelLaunch('a');
    expect(firsts(voices[0])).toEqual(['41@1', '41@2', '41@3']);
    player.launch('a', null);
    expect(firsts(voices[0])).toEqual(['41@1', '41@2']);
    until(5);
    expect(firsts(voices[0], 5)).toEqual(['41@1', '41@2']);
    expect(firsts(voices[1], 5)).toEqual(['41@1', '41@2', '41@3', '41@4']);
    player.stop();
  });

  it('launches on the next bar of a running transport and stops a track at once', () => {
    const { play, start, voices, until, firsts, clock, finished } = setup(['a', 'b']);
    play.launch('a', 'four', 0);
    const player = start();
    until(2.3);
    player.launch('b', 'two');
    until(4.5);
    expect(firsts(voices[1], 4.5)).toEqual(['42@3']);
    player.launch('b', 'one');
    player.stopTrack('b');
    expect(voices[1].silenced).toEqual([clock.currentTime]);
    expect(play.state('b', 4 * BAR)).toEqual({});
    player.stopTrack('a');
    until(7);
    expect(firsts(voices[0], 7)).toEqual(['44@1']);
    expect(firsts(voices[1], 7)).toEqual(['42@3']);
    // The transport goes on, and so does its count of bars.
    expect(finished).not.toHaveBeenCalled();
    player.launch('a', 'one');
    until(8.5);
    expect(firsts(voices[0], 8.5)).toEqual(['44@1', '41@8']);
    player.stop();
  });

  it('keeps the phases over changes of the tempo', () => {
    const { play, start, voices, clock, until } = setup(['a', 'b']);
    play.launch('a', 'three', 0);
    play.launch('b', 'five', 0);
    const player = start();
    until(4.2);
    const beats = () => voices.map(({ notes }) => notes.map(({ beat }) => beat! / 4 + 1));
    for (const bpm of [150, 90, 133.3, 120]) {
      player.setTempo(bpm);
      for (let step = 0; step < 300; step++) {
        clock.currentTime += 0.03;
        vi.advanceTimersByTime(30);
      }
    }
    for (const heard of beats()) {
      expect(heard.length).toBeGreaterThan(20);
      expect(heard).toEqual(heard.map((_, index) => index + 1));
    }
    const firstOf = (voice: FakeVoice) =>
      voice.notes.filter(({ pitch }) => pitch < 60).map(({ beat }) => beat! / 4);
    expect(firstOf(voices[0]).every((bar) => bar % 3 === 0)).toBe(true);
    expect(firstOf(voices[1]).every((bar) => bar % 5 === 0)).toBe(true);
    player.stop();
  });

  it('goes on counting while a track is muted', () => {
    const { play, start, voices, until, firsts, mix } = setup(['a']);
    play.launch('a', 'three', 0);
    const player = start();
    until(2);
    player.update(mix({ muted: true }));
    until(5.25);
    player.update(mix());
    until(8);
    expect(voices[0].levels).toContain(0);
    expect(voices[0].levels.at(-1)).toBe(0.6);
    expect(firsts(voices[0], 8)).toEqual(['43@1', '43@4', '43@7']);
    player.stop();
  });

  it('follows an edit of the song without notes that double or go missing', () => {
    const { play, start, voices, until, mix } = setup(['a']);
    play.launch('a', 'three', 0);
    const player = start();
    until(3.95);
    const tracks = [{ id: 'a', name: 'a', channel: 0, notes: [] }];
    player.update(mix(), {
      title: 'Edited',
      bpm: BPM,
      ppq: PPQ,
      duration: BAR,
      sections: [],
      tracks,
    });
    until(6);
    expect(voices[0].notes.map(({ beat }) => beat! / 4 + 1).filter((bar) => bar < 6)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    player.stop();
  });

  it('leaves no note hanging or doubled on external gear', () => {
    const out = new FakeOutput('out', 'Gear');
    const setupClock = { current: undefined as { currentTime: number } | undefined };
    const voicesOf: MidiVoice[] = [];
    const context = {
      get currentTime() {
        return setupClock.current!.currentTime;
      },
      createGain: () => ({ connect() {}, disconnect() {} }),
    } as unknown as BaseAudioContext;
    const { clock, play, start, until } = setup(['a'], () => {
      const voice = new MidiVoice(
        context,
        { channel: 1, slot: 0 },
        {
          output: () => out,
          now: () => setupClock.current!.currentTime * 1000,
          hidden: () => false,
          watch: () => {},
          unwatch: () => {},
        },
      );
      voicesOf.push(voice);
      return voice;
    });
    setupClock.current = clock;
    play.launch('a', 'one', 0);
    const player = start();
    const go = (bar: number) => {
      until(bar);
      voicesOf[0].flush();
    };
    for (let bar = 1; bar < 2.965; bar += 0.02) go(bar);
    // 80 ms before the bar its note is on the way, so the choice waits for the next cycle.
    expect(SEND_AHEAD).toBeGreaterThan(0.08);
    player.launch('a', 'two');
    expect(play.state('a', 2 * BAR - 10).next).toEqual({ slot: 'two', at: 3 * BAR });
    for (let bar = 2.98; bar < 4.5; bar += 0.02) go(bar);
    player.stop();
    const sounding = new Map<number, number>();
    for (const { data } of out.sent) {
      const [status, pitch] = data;
      if ((status & 0xf0) === 0x90) {
        expect(sounding.get(pitch) ?? 0).toBe(0);
        sounding.set(pitch, 1);
      } else if ((status & 0xf0) === 0x80) sounding.set(pitch, 0);
    }
    expect([...sounding.values()].every((count) => count === 0)).toBe(true);
    expect(
      out
        .log()
        .filter((line) => line.startsWith('on'))
        .map((line) => line.split(' ')[1]),
    ).toEqual(['41', '41', '41', '42']);
  });
});
