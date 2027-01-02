import { loadHiisi } from './hiisi-node.js';
import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { composeProject, DEFAULT_BRIEF, GENRES } from '../shared/music.js';
import { defaultArpeggio } from '../shared/articulation.js';
import { compileProject } from '../shared/project.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { defaultPreset, makeNoise } from './instruments.js';
import { drumRows, trackKit, voices } from './drum-kit.js';
import { playbackEvents, Transport, TRANSPORT_LEAD } from './preview.js';
import type { Tap } from './preview.js';
import { engineValues, formatValue } from './engines/engine.js';
import type { EngineNote, EngineVoice, InstrumentEngine } from './engines/engine.js';
import { NO_LANE } from './engines/lane-controls.js';

describe('compact drum kits', () => {
  it('shows the sounds of the drum machine first and keeps other notes', () => {
    const rows = [...drumRows('tr-909', [{ pitch: 56 }, { pitch: 36 }, { pitch: 35 }])];
    expect(rows.slice(0, 5).map(([, name]) => name)).toEqual([
      'Kick',
      'Snare',
      'Clap',
      'Closed hi-hat',
      'Open hi-hat',
    ]);
    expect(rows.slice(11)).toEqual([
      [35, 'Acoustic bass drum'],
      [56, 'Cowbell'],
    ]);
    expect(drumRows('tr-808', [])).toHaveLength(16);
    expect(trackKit({ presetId: null })).toBe('tr-808');
    expect(trackKit({ presetId: 'tr-909' })).toBe('tr-909');
  });

  it.each([
    ['tr-808', 16],
    ['tr-909', 11],
  ] as const)('maps %s drum notes to distinct PCM samples', (kit, count) => {
    const pitches = new Set<number>();
    const kitVoices = voices.filter((voice) => voice.levels[kit] !== undefined);
    expect(kitVoices).toHaveLength(count);
    for (const voice of kitVoices) {
      expect(voice.levels[kit]).toBeGreaterThan(0);
      for (const pitch of voice.pitches) {
        expect(pitches.has(pitch)).toBe(false);
        pitches.add(pitch);
      }
      const wav = readFileSync('client/samples/' + kit.slice(3) + '/' + voice.id + '.wav');
      expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
      expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
      expect(wav.readUInt16LE(20)).toBe(1);
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(44100);
      expect(wav.readUInt16LE(34)).toBe(16);
      expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
    }
    for (const pitch of [35, 36, 37, 38, 39, 42, 44, 46, 49]) expect(pitches.has(pitch)).toBe(true);
  });
});

const channel = {
  kit: 'tr-808' as const,
  gain: 0.6,
  pan: 0,
  solo: false,
  muted: false,
  preset: 'pluck' as const,
};

describe('Web Audio playback', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it('respects saved preset IDs', () => {
    expect(defaultPreset(null)).toBe('pluck');
    expect(defaultPreset('otava')).toBe('pluck');
    expect(defaultPreset('acid')).toBe('acid');
  });

  it.each(GENRES)('schedules the four-bar %s fixture chronologically', (genre) => {
    const song = compileProject(composeProject({ ...DEFAULT_BRIEF, genre }, 'fixture'));
    const start = song.sections[1].tick;
    const end = start + 16 * song.ppq;
    const events = playbackEvents(song, { start, end, loop: false });
    expect(events.filter((event) => event.track === 0).map((event) => event.tick)).toEqual(
      Array.from({ length: 16 }, (_, i) => start + i * song.ppq),
    );
    expect(
      events.every(
        (event, i) =>
          event.tick >= start && event.tick < end && (!i || events[i - 1].tick <= event.tick),
      ),
    ).toBe(true);
  });

  it('resumes sustaining synth notes on seek without retriggering old drum hits', () => {
    const song = compileProject(composeProject(DEFAULT_BRIEF, 'fixture'));
    const note = { pitch: 36, velocity: 100, tick: 0, duration: 480 };
    song.tracks = [
      { id: 'a', name: 'A', channel: 9, notes: [note] },
      { id: 'b', name: 'B', channel: 0, notes: [note] },
    ];
    expect(playbackEvents(song, { start: 240, end: 480, loop: false })).toEqual([
      { track: 1, tick: 240, note },
    ]);
  });

  function fixture() {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    const starts: number[] = [];
    const stops: number[][] = [];
    const peaks: number[] = [];
    const filters: ReturnType<typeof node>[] = [];
    const delays: ReturnType<typeof node>[] = [];
    const shapers: ReturnType<typeof node>[] = [];
    const sourceNodes: ReturnType<typeof node>[] = [];
    function node() {
      const stopTimes: number[] = [];
      const connected = new Set<unknown>();
      const parameter = {
        cancelScheduledValues: vi.fn(),
        setTargetAtTime: vi.fn(),
        setValueAtTime: (level: number) => peaks.push(level),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      };
      return {
        gain: parameter,
        pan: parameter,
        frequency: { ...parameter, setValueAtTime: vi.fn() },
        Q: { ...parameter, setValueAtTime: vi.fn() },
        delayTime: { ...parameter },
        threshold: {},
        knee: {},
        ratio: {},
        attack: {},
        release: {},
        connect: vi.fn((destination: unknown) => {
          connected.add(destination);
          return destination;
        }),
        disconnect: vi.fn((destination?: unknown) => {
          if (destination === undefined) connected.clear();
          else if (!connected.delete(destination))
            throw new Error('Not connected, as in a browser');
        }),
        start: (when: number) => {
          starts.push(when);
          stops.push(stopTimes);
        },
        stop: (when: number) => stopTimes.push(when),
      };
    }
    const clock = {
      currentTime: 3,
      sampleRate: 48_000,
      createGain: node,
      createOscillator: node,
      createDelay: () => {
        const delay = node();
        delays.push(delay);
        return delay;
      },
      createWaveShaper: () => {
        const shaper = node();
        shapers.push(shaper);
        return shaper;
      },
      createBiquadFilter: () => {
        const filter = node();
        filters.push(filter);
        return filter;
      },
      createBufferSource: () => {
        const source = node();
        sourceNodes.push(source);
        return source;
      },
      createStereoPanner: node,
      createDynamicsCompressor: node,
      createBuffer: () => ({ getChannelData: () => new Float32Array(100) }),
    };
    const song = compileProject(composeProject({ ...DEFAULT_BRIEF, bpm: 120 }, 'fixture'));
    const note = { pitch: 46, velocity: 100, tick: 0, duration: 100 };
    song.tracks = [
      { id: 'a', name: 'A', channel: 9, notes: [note] },
      {
        id: 'b',
        name: 'B',
        channel: 9,
        notes: [{ ...note, pitch: 42, tick: song.ppq / 2, velocity: 50 }],
      },
    ];
    const buffer = { duration: 1 } as AudioBuffer;
    const samples = new Map([
      [42, { buffer, level: 0.6 }],
      [46, { buffer, level: 0.6 }],
    ]);
    const mix = {
      master: 1,
      channels: [channel, channel],
      kits: new Map([['tr-808' as const, samples]]),
    };
    const finished = vi.fn();
    const player = new Transport(
      clock as unknown as AudioContext,
      song,
      { start: 0, end: song.ppq, loop: true },
      mix,
      vi.fn(),
      finished,
    );
    return {
      player,
      clock,
      song,
      mix,
      finished,
      starts,
      stops,
      peaks,
      filters,
      sourceNodes,
      delays,
      shapers,
    };
  }

  it('ends a song when the studio stops it again as it hears of the end', () => {
    const { clock, song, mix } = fixture();
    const tone = {
      lowCut: { cutoff: 0.4, slope: 24 },
      eq: { low: { hz: 100, gainDb: 3 } },
    } as const;
    const channels = [channel, { ...channel, tone }];
    let ended = 0;
    const player: Transport = new Transport(
      clock as unknown as AudioContext,
      song,
      { start: 0, end: song.ppq, loop: false },
      { ...mix, channels },
      vi.fn(),
      () => {
        player.stop();
        ended++;
      },
    );
    player.start();
    clock.currentTime += 2;
    vi.advanceTimersByTime(100);
    expect(ended).toBe(1);
  });

  it('queues an offline render without a timer and starts nothing behind the end', () => {
    const { clock, song, mix, starts } = fixture();
    vi.clearAllTimers();
    clock.currentTime = 0;
    const finished = vi.fn();
    const range = { start: 0, end: song.ppq, loop: false };
    const player = new Transport(
      clock as unknown as AudioContext,
      song,
      range,
      mix,
      vi.fn(),
      finished,
      0,
      'master',
    );
    expect(starts).toEqual([]);
    player.queue(0.2);
    // The first tick plays after the lead, in which the mixer settles.
    expect(starts).toEqual([TRANSPORT_LEAD]);
    clock.currentTime = 0.25;
    player.queue(10);
    expect(starts).toEqual([TRANSPORT_LEAD, TRANSPORT_LEAD + 0.25]);
    // The render goes on for the tails, and the song does not start again in them.
    clock.currentTime = TRANSPORT_LEAD + 0.51;
    player.queue(20);
    clock.currentTime = 7;
    player.queue(Infinity);
    expect(starts).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(finished).not.toHaveBeenCalled();
    player.stop();
  });

  it('plays the kick of a channel with its own shape and that of another as the kit has it', () => {
    const { clock, song, mix, sourceNodes } = fixture();
    vi.clearAllTimers();
    const buffer = (length: number) => {
      const data = new Float32Array(length);
      return { length, sampleRate: 48_000, duration: length / 48_000, getChannelData: () => data };
    };
    const kick = buffer(4800);
    const context = {
      ...clock,
      currentTime: 0,
      createBuffer: vi.fn((_: number, length: number) => buffer(length)),
    };
    const hits = [35, 36].map((pitch, step) => ({
      pitch,
      velocity: 100,
      tick: (step * song.ppq) / 4,
      duration: 10,
    }));
    const drums = song.tracks.map((track) => ({ ...track, notes: hits }));
    const sample = { buffer: kick as unknown as AudioBuffer, level: 0.5 };
    const hex = { ...channel, kit: 'hex' as const };
    const player = new Transport(
      context as unknown as AudioContext,
      { ...song, tracks: drums },
      { start: 0, end: song.ppq, loop: false },
      {
        ...mix,
        channels: [{ ...hex, drumShapes: { 36: { length: 2 } } }, hex],
        kits: new Map([['hex' as const, new Map([35, 36].map((pitch) => [pitch, sample]))]]),
      },
      vi.fn(),
      vi.fn(),
      0,
      'master',
    );
    // The shaped kick is ready before the first hit. The other buffer is the noise.
    expect(context.createBuffer).toHaveBeenCalledTimes(2);
    player.queue(1);
    const played = sourceNodes.map((source) => (source as { buffer?: unknown }).buffer);
    expect(played).toHaveLength(4);
    expect(played.filter((item) => item === kick)).toHaveLength(2);
    const [shaped, again] = played.filter((item) => item !== kick) as { length: number }[];
    expect(shaped.length).toBeGreaterThan(48_000 / 2);
    expect(again).toBe(shaped);
    expect(context.createBuffer).toHaveBeenCalledTimes(2);
    player.stop();
  });

  it('cuts a long open hat with the closed one of its track, whatever their lengths are', () => {
    const { clock, song, mix, stops } = fixture();
    vi.clearAllTimers();
    const buffer = (length: number) => {
      const data = new Float32Array(length);
      return { length, sampleRate: 48_000, duration: length / 48_000, getChannelData: () => data };
    };
    const context = {
      ...clock,
      currentTime: 0,
      createBuffer: (_: number, length: number) => buffer(length),
    };
    const at = (pitch: number, step: number) => ({
      pitch,
      velocity: 100,
      tick: (step * song.ppq) / 4,
      duration: 10,
    });
    const notes = [at(46, 0), at(42, 1), at(42, 3)];
    const sample = { buffer: buffer(4800) as unknown as AudioBuffer, level: 0.5 };
    const player = new Transport(
      context as unknown as AudioContext,
      { ...song, tracks: [{ ...song.tracks[0], notes }] },
      { start: 0, end: song.ppq, loop: false },
      {
        ...mix,
        channels: [
          {
            ...channel,
            kit: 'kohina',
            // The open hat lasts 0.8 s and the closed one 0.16 s. A step is 0.125 s.
            drumShapes: { 42: { length: 4 }, 46: { length: 4, tone: 3 } },
          },
        ],
        kits: new Map([['kohina' as const, new Map([42, 46].map((pitch) => [pitch, sample]))]]),
      },
      vi.fn(),
      vi.fn(),
      0,
      'master',
    );
    player.queue(1);
    // The open hat is told its own end, the end of the range, and then that of the closed one.
    const step = 0.125;
    const [open, closed, last] = stops as unknown as number[][];
    expect(open).toEqual([TRANSPORT_LEAD + 4 * step, TRANSPORT_LEAD + step]);
    // The closed one is over before the next, and nothing follows the last.
    expect(closed).toHaveLength(1);
    expect(closed[0]).toBeCloseTo(TRANSPORT_LEAD + step + 0.185, 3);
    expect(last).toHaveLength(1);
    player.stop();
  });

  it('lets an offline render hear the master, one channel or one instrument', () => {
    function heard(tap: Tap | undefined) {
      const { clock, song, mix } = fixture();
      const destination = {};
      const made = { gain: [] as unknown[], pan: [] as unknown[], limiter: [] as unknown[] };
      const tracked = <T>(create: () => T, list: unknown[]) => {
        return () => {
          const node = create();
          list.push(node);
          return node;
        };
      };
      Object.assign(clock, {
        destination,
        createGain: tracked(clock.createGain, made.gain),
        createStereoPanner: tracked(clock.createStereoPanner, made.pan),
        createDynamicsCompressor: tracked(clock.createDynamicsCompressor, made.limiter),
      });
      type Node = { connect: ReturnType<typeof vi.fn>; gain: { value?: number } };
      const range = { start: 0, end: song.ppq, loop: false };
      const channels = [channel, { ...channel, gain: 0.25, pan: -0.5, muted: true }];
      const player = new Transport(
        clock as unknown as AudioContext,
        song,
        range,
        { ...mix, master: 0.7, channels },
        vi.fn(),
        vi.fn(),
        0,
        tap,
      );
      const connected = (nodes: unknown[]) =>
        (nodes as Node[]).map((node) => node.connect.mock.calls.some(([to]) => to === destination));
      player.stop();
      return {
        gains: connected(made.gain),
        pans: connected(made.pan),
        limiter: connected(made.limiter),
        made: made as unknown as { gain: Node[]; pan: { pan: { value?: number } }[] },
      };
    }
    // The master, and six gains of each of the two channels: input, dry, behind the filter, level,
    // behind the tone and the place in the sum. This clock has not loaded the limiter, so the compressor node of
    // the browser stands in for it. `master-bus.test.ts` has the limiter.
    const master = heard('master');
    expect(master.limiter).toEqual([true]);
    expect([...master.gains, ...master.pans]).not.toContain(true);
    expect(heard(undefined).limiter).toEqual([true]);
    // New channels start at their settings and do not fade to them from unity.
    expect(master.made.gain[0].gain.value).toBe(0.7);
    expect(master.made.gain[4].gain.value).toBe(0.6);
    expect(master.made.gain[10].gain.value).toBe(0);
    expect(master.made.pan[1].pan.value).toBe(-0.5);

    // One track is heard before the master bus, so its render makes no limiter.
    const mixed = heard({ track: 1 });
    expect(mixed.limiter).toEqual([]);
    expect(mixed.pans).toEqual([false, true]);
    expect(mixed.gains).not.toContain(true);

    const raw = heard({ track: 1, raw: true });
    expect(raw.limiter).toEqual([]);
    expect(raw.pans).toEqual([false, false]);
    // The input of the second channel
    expect(raw.gains.indexOf(true)).toBe(7);
    expect(raw.gains.filter(Boolean)).toHaveLength(1);
  });

  it('routes ordered inserts after the filter and cleans up delay feedback when removed or seeking', () => {
    const { player, clock, mix, song, sourceNodes, filters, delays, shapers, starts } = fixture();
    const filter = { mode: 'lowpass', enabled: true, resonance: 0, cutoff: 0.6 } as const;
    const delay = {
      id: 'echo',
      type: 'delay',
      timeMs: 200,
      mix: 50,
      feedback: 40,
      bypass: false,
    } as const;
    const drive = { id: 'drive', type: 'overdrive', mix: 30, driveDb: 9, bypass: false } as const;
    const update = (effects: ChannelEffect[]) =>
      player.update({ ...mix, channels: [{ ...channel, filter, effects }, channel] });
    update([delay, drive]);
    player.start();
    clock.currentTime = 3.2;
    vi.advanceTimersByTime(30);
    type Node = (typeof sourceNodes)[number];
    const latest = (node: Node) => node.connect.mock.lastCall?.[0] as Node;
    // The low cut and the equalizer, which are not used here, are a plain connection.
    const filterOutput = latest(latest(latest(filters[0])));
    const delayInput = latest(filterOutput);
    const delayWet = delays[0].connect.mock.calls[0][0] as Node;
    const feedback = latest(delays[0]);
    expect(feedback.connect).toHaveBeenCalledWith(delays[0]);
    expect(latest(delayInput)).toBe(delays[0]);
    const driveInput = latest(latest(delayWet));
    expect(latest(latest(driveInput))).toBe(shapers[0]);
    const secondTrackInput = latest(latest(sourceNodes[1]));
    expect(latest(latest(latest(secondTrackInput)))).not.toBe(filterOutput);

    const notesBefore = starts.length;
    update([drive, { ...delay, bypass: true }]);
    expect(latest(filterOutput)).toBe(driveInput);
    expect(delayWet.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 3.2, 0.008);
    expect(delays).toHaveLength(1);
    expect(starts).toHaveLength(notesBefore);

    player.changeLoopRange(song.ppq / 2, song.ppq);
    expect(delays).toHaveLength(2);
    expect(feedback.disconnect).toHaveBeenCalled();
    update([drive]);
    expect(delays[1].disconnect).toHaveBeenCalled();
    const fader = latest(latest(latest(shapers[1])));
    update([]);
    expect(latest(filterOutput)).toBe(fader);
    player.stop();
  });

  it('filters only the configured channel and bypasses it without replacing playing notes', () => {
    const { player, clock, mix, filters, sourceNodes } = fixture();
    const filter = { enabled: true, mode: 'highpass', cutoff: 0.5, resonance: 0.25 } as const;
    player.update({ ...mix, channels: [{ ...channel, filter }, channel] });
    player.start();
    clock.currentTime = 3.2;
    vi.advanceTimersByTime(30);
    expect(filters).toHaveLength(1);
    expect(filters[0]).toHaveProperty('type', 'highpass');
    type Node = (typeof sourceNodes)[number];
    const connected = (node: Node) => node.connect.mock.calls.map(([target]) => target as Node);
    const inputs = sourceNodes.map((source) => connected(connected(source)[0])[0]);
    expect(connected(inputs[0])).toContain(filters[0]);
    expect(connected(inputs[1])).not.toContain(filters[0]);
    expect(filters[0].frequency.setValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(Math.sqrt(80 * 20_000)),
      3.05,
    );
    const dry = connected(inputs[0])[0];
    const wet = connected(filters[0])[0];
    const sourceCount = sourceNodes.length;
    player.update({
      ...mix,
      channels: [{ ...channel, filter: { ...filter, enabled: false } }, channel],
    });
    expect(dry.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 3.2, 0.006);
    expect(wet.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 3.2, 0.006);
    expect(sourceNodes).toHaveLength(sourceCount);
    player.stop();
  });

  it('restarts channel filter automation at the loop boundary and resolves a new range', () => {
    const { player, clock, mix, song, filters } = fixture();
    const automation = {
      cutoff: [{ tick: song.ppq / 2, value: 0.5 }],
      resonance: [
        { tick: 0, value: 0 },
        { tick: song.ppq / 2, value: 0.5 },
      ],
    };
    player.update({
      ...mix,
      channels: [
        {
          ...channel,
          automation,
          filter: { enabled: true, mode: 'lowpass', cutoff: 0, resonance: 0 },
        },
        channel,
      ],
    });
    player.start();
    const { frequency, Q } = filters[0];
    expect(frequency.setValueAtTime).toHaveBeenCalledWith(80, 3.05);
    expect(frequency.setValueAtTime).toHaveBeenCalledWith(expect.closeTo(1264.91), 3.3);
    expect(Q.linearRampToValueAtTime).toHaveBeenCalledWith(9, 3.3);
    clock.currentTime = 3.5;
    vi.advanceTimersByTime(30);
    expect(frequency.setValueAtTime).toHaveBeenCalledWith(80, 3.55);
    clock.currentTime = 3.6;
    player.changeLoopRange(song.ppq / 2, song.ppq);
    expect(frequency.cancelScheduledValues).toHaveBeenLastCalledWith(3.6);
    expect(frequency.setValueAtTime).toHaveBeenLastCalledWith(expect.closeTo(1264.91), 3.625);
    expect(Q.setValueAtTime).toHaveBeenLastCalledWith(9, 3.625);
    player.stop();
  });

  it('keeps legacy filter automation on individual voices', () => {
    const { player, mix, filters, sourceNodes } = fixture();
    player.update({
      ...mix,
      channels: [{ ...channel, automation: { resonance: [{ tick: 0, value: 1 }] } }, channel],
    });
    player.start();
    expect(filters).toHaveLength(1);
    expect(sourceNodes[0].connect).toHaveBeenCalledWith(filters[0]);
    expect(filters[0]).toHaveProperty('type', 'lowpass');
    expect(filters[0].frequency.setValueAtTime).toHaveBeenCalledWith(20_000, 3.05);
    expect(filters[0].Q.setValueAtTime).toHaveBeenCalledWith(18, 3.05);
    player.stop();
  });

  it('moves a live loop boundary and replaces queued notes from the old range', () => {
    const { player, song, clock, starts, stops } = fixture();
    player.start();
    player.changeLoopRange(song.ppq / 2, song.ppq);
    expect(stops[0].at(-1)).toBeUndefined();
    expect(starts[1]).toBeCloseTo(3.025);
    expect(player.position()).toBe(song.ppq / 2);
    clock.currentTime = 3.2;
    vi.advanceTimersByTime(30);
    expect(starts[2]).toBeCloseTo(3.275);
    player.stop();
  });

  it('plays a Hiisi track as one voice whose lanes turn its own knobs', async () => {
    type Sent = { type: string; notes?: { start: number; end: number; slide: boolean }[] };
    const sent: Sent[] = [];
    const params = new Map<string, Record<string, ReturnType<typeof vi.fn>>>();
    class FakeNode {
      port = { postMessage: (message: Sent) => sent.push(message) };
      parameters = {
        get: (name: string) => {
          if (!params.has(name))
            params.set(name, {
              setValueAtTime: vi.fn(),
              cancelScheduledValues: vi.fn(),
              linearRampToValueAtTime: vi.fn(),
            });
          return params.get(name);
        },
      };
      connect = vi.fn();
    }
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    try {
      const { player, song, clock, starts, mix } = fixture();
      const audioWorklet = { addModule: () => Promise.resolve() };
      await loadHiisi(Object.assign(clock, { audioWorklet }) as unknown as AudioContext);
      const q = song.ppq / 4;
      const tracks = [
        {
          id: 'bass',
          name: 'Bass',
          channel: 0,
          notes: [
            { pitch: 36, tick: 0, duration: q, velocity: 100, slide: true },
            { pitch: 48, tick: q, duration: q, velocity: 120 },
          ],
        },
      ];
      const filter = { enabled: true, mode: 'lowpass', cutoff: 1, resonance: 0 } as const;
      const automation = {
        cutoff: [{ tick: 0, value: 0.25 }],
        envMod: [{ tick: 0, value: 0.9 }],
      };
      const acid = { ...channel, preset: 'acid', filter, automation } as const;
      player.start();
      player.update({ ...mix, channels: [acid] }, { ...song, tracks });
      clock.currentTime = 3.1;
      vi.advanceTimersByTime(30);
      const notes = sent.flatMap((message) => message.notes ?? []);
      expect(notes).toMatchObject([
        { start: 3.05, slide: false, accent: false },
        { slide: true, accent: true, pitch: 48 },
      ]);
      expect(notes[0].end).toBeCloseTo(notes[1].start);
      expect(params.get('cutoff')?.setValueAtTime).toHaveBeenCalledWith(0.25, 3.05);
      // Every knob has a lane. One without points keeps the value of the panel.
      expect(params.get('envMod')?.setValueAtTime).toHaveBeenCalledWith(0.9, 3.05);
      expect(params.get('accent')?.setValueAtTime).toHaveBeenCalledWith(DEFAULT_TB303.accent, 3.05);
      expect(starts).toHaveLength(1); // the drum hit from before the change

      sent.length = 0;
      player.update({ ...mix, channels: [{ ...acid, acid: { ...DEFAULT_TB303, decay: 1 } }] });
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(30);
      expect(params.get('decay')?.setValueAtTime).toHaveBeenLastCalledWith(1, 3.1);
      expect(params.get('envMod')?.setValueAtTime).toHaveBeenLastCalledWith(0.9, 3.1);
      player.stop();
      expect(sent.map(({ type }) => type)).toEqual(['silence', 'finish']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('turns the knobs of an engine that lists its lanes, and not the channel filter', () => {
    const { player, clock, song, mix, filters } = fixture();
    const params = new Map(
      ['cutoff', 'accent'].map((name) => [
        name,
        {
          setValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
        },
      ]),
    );
    const voice = {
      node: { connect: vi.fn(), disconnect: vi.fn() },
      lane: (name: string) => params.get(name),
      ...Object.fromEntries(
        ['set', 'add', 'clear', 'silence', 'finish', 'stop'].map((name) => [name, vi.fn()]),
      ),
    } as unknown as EngineVoice;
    const engine = {
      id: 'own',
      params: [],
      programs: [],
      lanes: ['cutoff', 'accent'],
      create: () => voice,
    } as unknown as InstrumentEngine;
    const sound = {
      ...channel,
      engine: { engine, values: { cutoff: 0.4, accent: 0.6 } },
      filter: { enabled: true, mode: 'lowpass', cutoff: 1, resonance: 0 },
      automation: { cutoff: [{ tick: 0, value: 0.25 }] },
    } as const;
    const written = (name: string) => params.get(name)!.setValueAtTime;
    player.start();
    player.update({ ...mix, channels: [sound, channel] }, song);
    clock.currentTime = 3.1;
    vi.advanceTimersByTime(30);
    expect(written('cutoff')).toHaveBeenCalledWith(0.25, 3.05);
    // A lane without points keeps the knob of the panel, and the channel filter stays open.
    expect(written('accent')).toHaveBeenCalledWith(0.6, 3.05);
    expect(filters[0].frequency.setValueAtTime).toHaveBeenCalledWith(20_000, 3.05);

    // A knob that turns while the song plays is written from there.
    const turned = { ...sound, engine: { engine, values: { cutoff: 0.4, accent: 1 } } };
    player.update({ ...mix, channels: [turned, channel] }, song);
    vi.advanceTimersByTime(30);
    expect(written('accent')).toHaveBeenLastCalledWith(1, 3.1);
    expect(written('cutoff')).toHaveBeenLastCalledWith(0.25, 3.1);

    // So is a lane that changed, and the lanes after a jump.
    const automation = { cutoff: [{ tick: 0, value: 0.75 }] };
    player.update({ ...mix, channels: [{ ...turned, automation }, channel] }, song);
    vi.advanceTimersByTime(30);
    expect(written('cutoff')).toHaveBeenLastCalledWith(0.75, 3.1);
    const before = written('cutoff').mock.calls.length;
    player.seek(0);
    vi.advanceTimersByTime(30);
    expect(written('cutoff').mock.calls.length).toBeGreaterThan(before);
    player.stop();
  });

  it('turns controls of an engine with lanes in their own values', () => {
    const { player, clock, song, mix } = fixture();
    const params = new Map(
      ['depth', 'rate'].map((name) => [
        name,
        {
          setValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
        },
      ]),
    );
    const voice = {
      node: { connect: vi.fn(), disconnect: vi.fn() },
      lane: (name: string) => params.get(name),
      ...Object.fromEntries(
        ['set', 'add', 'clear', 'silence', 'finish', 'stop'].map((name) => [name, vi.fn()]),
      ),
    } as unknown as EngineVoice;
    const engine = {
      id: 'own',
      params: [
        { id: 'depth', label: 'Depth', group: 'Wobble', min: 0, max: 1, initial: 0 },
        {
          id: 'rate',
          label: 'Rate',
          group: 'Wobble',
          min: 0,
          max: 3,
          initial: 0,
          options: ['1/2', '1/4', '1/8', '1/16'],
        },
      ],
      programs: [],
      automated: ['depth', 'rate'],
      create: () => voice,
    } as unknown as InstrumentEngine;
    const values = { depth: 0.4, rate: 1 };
    const sound = { ...channel, engine: { engine, values } };
    const written = (name: string) => params.get(name)!.setValueAtTime;
    // The voice reads a parameter once in 128 samples, so a lane is that much ahead of the notes.
    const early = (seconds: number) => expect.closeTo(seconds - 128 / 48_000, 6) as number;

    // Without a lane nothing is written, and the voice keeps the values of the panel.
    player.start();
    player.update({ ...mix, channels: [sound, channel] }, song);
    clock.currentTime = 3.1;
    vi.advanceTimersByTime(30);
    for (const name of params.keys()) expect(written(name)).not.toHaveBeenCalled();

    const automation = {
      'own.rate': [
        { tick: 0, value: 2 },
        { tick: song.ppq / 2, value: 3 },
      ],
      'own.gone': [{ tick: 0, value: 1 }],
    };
    player.update({ ...mix, channels: [{ ...sound, automation }, channel] }, song);
    expect(written('rate').mock.calls).toEqual([
      [2, 3.1],
      [3, early(3.3)],
    ]);
    expect(params.get('rate')!.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(written('depth')).not.toHaveBeenCalled();
    // The next pass starts over.
    clock.currentTime = 3.5;
    vi.advanceTimersByTime(30);
    expect(written('rate')).toHaveBeenCalledWith(2, early(3.55));

    // Without its lane the control goes back to the panel.
    written('rate').mockClear();
    player.update({ ...mix, channels: [sound, channel] }, song);
    expect(params.get('rate')!.cancelScheduledValues).toHaveBeenLastCalledWith(3.5);
    expect(written('rate').mock.calls).toEqual([[NO_LANE, 3.5]]);
    vi.advanceTimersByTime(30);
    expect(written('rate')).toHaveBeenCalledTimes(1);
    player.stop();
  });

  it('waits in an offline render until every voice has its notes', async () => {
    const { clock, song, mix } = fixture();
    let arrive = () => {};
    const voice = {
      node: { connect: vi.fn(), disconnect: vi.fn() },
      ...Object.fromEntries(
        ['set', 'add', 'clear', 'silence', 'finish', 'stop'].map((name) => [name, vi.fn()]),
      ),
      synced: () => new Promise<void>((resolve) => (arrive = resolve)),
    } as unknown as EngineVoice;
    const engine = {
      id: 'slow',
      params: [],
      programs: [],
      create: () => voice,
    } as unknown as InstrumentEngine;
    const player = new Transport(
      clock as unknown as AudioContext,
      {
        ...song,
        tracks: song.tracks.map((track, index) => (index ? track : { ...track, channel: 0 })),
      },
      { start: 0, end: song.ppq, loop: false },
      { ...mix, channels: [{ ...channel, engine: { engine, values: {} } }, channel] },
      vi.fn(),
      vi.fn(),
      0,
      'master',
    );
    player.queue(1);
    let ready = false;
    const wait = player.synced().then(() => (ready = true));
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    expect(ready).toBe(false);
    arrive();
    await wait;
    expect(ready).toBe(true);
    player.stop();
  });

  it('adds the channels of an offline render in pairs, and those of playback as they come', () => {
    const { clock, song, mix } = fixture();
    const mixers = (tap?: Tap) => {
      const inputs = new Map<unknown, number>();
      const pans: { connect: { mock: { calls: unknown[][] } } }[] = [];
      const player = new Transport(
        {
          ...clock,
          createStereoPanner: () => {
            const pan = clock.createStereoPanner();
            pans.push(pan);
            return pan;
          },
        } as unknown as AudioContext,
        song,
        { start: 0, end: song.ppq, loop: false },
        mix,
        vi.fn(),
        vi.fn(),
        0,
        tap,
      );
      for (const pan of pans) {
        const [to] = pan.connect.mock.calls[0];
        inputs.set(to, (inputs.get(to) ?? 0) + 1);
      }
      player.stop();
      return [...inputs.values()];
    };
    expect(mixers()).toEqual([2]);
    expect(mixers('master')).toEqual([1, 1]);
  });

  it('makes the same noise for simple drum sounds every time', () => {
    const noise = () => {
      const samples = new Float32Array(1000);
      makeNoise({
        sampleRate: 1000,
        createBuffer: () => ({ getChannelData: () => samples }),
      } as unknown as BaseAudioContext);
      return samples;
    };
    const first = noise();
    expect(noise()).toEqual(first);
    expect(new Set(first).size).toBeGreaterThan(900);
    expect(Math.max(...first)).toBeLessThanOrEqual(1);
    expect(Math.min(...first)).toBeLessThan(-0.9);
  });

  it('plays a synth engine track as one voice and turns its controls', () => {
    const { player, song, clock, starts, mix } = fixture();
    const calls: unknown[][] = [];
    const log =
      (name: string) =>
      (...values: unknown[]) =>
        calls.push([name, ...values]);
    const voice: EngineVoice = {
      node: { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode,
      set: log('set'),
      add: log('add'),
      clear: log('clear'),
      silence: log('silence'),
      finish: log('finish'),
      stop: log('stop'),
      synced: () => Promise.resolve(),
    };
    const engine: InstrumentEngine = {
      id: 'test-synth',
      label: 'Test synth',
      order: 0,
      params: [
        { id: 'cutoff', label: 'Cutoff', group: 'Filter', min: 0, max: 1, initial: 0.5 },
        {
          id: 'mono',
          label: 'Mono',
          group: 'Voice',
          min: 0,
          max: 1,
          initial: 0,
          options: ['Off', 'On'],
        },
      ],
      programs: [{ id: 'init', name: 'Init', category: 'Lead', values: { cutoff: 0.8 } }],
      load: () => Promise.resolve(),
      create: (_context, values, bpm) => (calls.push(['create', values, bpm]), voice),
      monophonic: (values) => values.mono === 1,
    };
    expect(engineValues(engine)).toEqual({ cutoff: 0.8, mono: 0 });
    expect(engineValues(engine, { program: 'gone', values: { cutoff: 7, mono: 0.6 } })).toEqual({
      cutoff: 1,
      mono: 1,
    });
    expect(formatValue(engine.params[0], 0.25)).toBe('25%');
    expect(formatValue(engine.params[1], 1)).toBe('On');

    const q = song.ppq / 4;
    const tracks = [
      {
        id: 'lead',
        name: 'Lead',
        channel: 0,
        notes: [
          { pitch: 60, tick: 0, duration: q * 2, velocity: 127 },
          { pitch: 64, tick: q, duration: q, velocity: 64 },
        ],
      },
    ];
    const values = engineValues(engine);
    const sound = { ...channel, kit: undefined, engine: { engine, values } };
    player.start();
    player.update({ ...mix, channels: [sound] }, { ...song, tracks });
    clock.currentTime = 3.1;
    vi.advanceTimersByTime(30);
    expect(calls[0]).toEqual(['create', values, song.bpm]);
    expect(voice.node.connect).toHaveBeenCalledTimes(1);
    const notes = calls.filter(([name]) => name === 'add').map(([, note]) => note as EngineNote);
    expect(notes).toMatchObject([
      { start: 3.05, pitch: 60, velocity: 1 },
      { pitch: 64, velocity: 64 / 127 },
    ]);
    // Each note says where in the song it starts, for patterns that follow the bars.
    expect(notes[1].beat).toBe(q / song.ppq);
    // Polyphonic: the first note keeps its length under the second.
    expect(notes[0].end).toBeGreaterThan(notes[1].start);
    expect(starts).toHaveLength(1); // the drum hit from before the change

    // A turned control reaches the voice. Mono queues the coming note again, as a glide.
    calls.length = 0;
    const mono = { ...values, mono: 1 };
    player.update({ ...mix, channels: [{ ...sound, engine: { engine, values: mono } }] });
    expect(calls.map(([name]) => name)).toEqual(['set', 'clear', 'add']);
    expect(calls[0][1]).toBe(mono);
    expect(calls[2][1]).toMatchObject({ pitch: 64, slideFrom: 60 });
    player.stop();
    expect(calls.at(-1)).toEqual(['stop']);
  });

  /** A synth engine whose voice logs what playback sends to it */
  function loggedEngine(calls: unknown[][]) {
    const log =
      (name: string) =>
      (...values: unknown[]) =>
        calls.push([name, ...values]);
    const voice: EngineVoice = {
      node: { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode,
      set: log('set'),
      add: log('add'),
      clear: log('clear'),
      silence: log('silence'),
      finish: log('finish'),
      stop: log('stop'),
      synced: () => Promise.resolve(),
    };
    const engine: InstrumentEngine = {
      id: 'logged-synth',
      label: 'Logged synth',
      order: 0,
      params: [
        {
          id: 'arp',
          label: 'Arp',
          group: 'Arp',
          min: 0,
          max: 1,
          initial: 0,
          options: ['Off', 'On'],
        },
      ],
      programs: [{ id: 'init', name: 'Init', category: 'Pad', values: {} }],
      load: () => Promise.resolve(),
      create: () => voice,
      arpeggio: (values) => (values.arp === 1 ? defaultArpeggio : undefined),
    };
    const added = () =>
      calls.filter(([name]) => name === 'add').map(([, note]) => note as EngineNote);
    return { engine, added };
  }

  it('starts a held note late after the page stalled and leaves out what it missed', () => {
    const { player, song, clock, starts, mix } = fixture();
    const calls: unknown[][] = [];
    const { engine, added } = loggedEngine(calls);
    const beat = song.ppq;
    const tracks = [
      {
        id: 'pad',
        name: 'Pad',
        channel: 0,
        notes: [
          // Two seconds from the second beat, and a short note with it
          { pitch: 60, tick: beat, duration: 4 * beat, velocity: 100 },
          { pitch: 72, tick: beat, duration: beat / 4, velocity: 100 },
        ],
      },
      {
        id: 'kick',
        name: 'Kick',
        channel: 9,
        notes: [{ pitch: 36, tick: beat, duration: 100, velocity: 100 }],
      },
    ];
    const sound = { ...channel, kit: undefined, engine: { engine, values: engineValues(engine) } };
    player.start();
    player.update({ ...mix, channels: [sound, channel] }, { ...song, tracks });
    player.changeLoopRange(0, 16 * beat, false);
    expect(added()).toEqual([]);
    const hits = starts.length;
    // The page hangs from before the second beat at 3.525 until 3.9.
    clock.currentTime = 3.9;
    vi.advanceTimersByTime(30);
    // The long note sounds from now to its own end. The short note and the kick are over.
    expect(added()).toHaveLength(1);
    expect(added()[0]).toMatchObject({ start: 3.9, pitch: 60 });
    expect(added()[0].end).toBeCloseTo(5.525);
    expect(starts).toHaveLength(hits);
    player.stop();
  });

  it('sounds a held chord at once when its track stops arpeggiating', () => {
    const { player, song, clock, mix } = fixture();
    const calls: unknown[][] = [];
    const { engine, added } = loggedEngine(calls);
    const tracks = [
      {
        id: 'pad',
        name: 'Pad',
        channel: 0,
        notes: [60, 64, 67].map((pitch) => ({
          pitch,
          tick: 0,
          duration: 8 * song.ppq,
          velocity: 100,
        })),
      },
    ];
    const sound = (arp: number) => ({
      ...channel,
      kit: undefined,
      engine: { engine, values: { arp } },
    });
    player.start();
    player.update({ ...mix, channels: [sound(1)] }, { ...song, tracks });
    player.changeLoopRange(0, 16 * song.ppq, false);
    clock.currentTime = 3.6;
    vi.advanceTimersByTime(30);
    // Steps of the arpeggio so far, each a short note
    expect(added().length).toBeGreaterThan(3);
    expect(added().every(({ start, end }) => end - start < 0.2)).toBe(true);
    calls.length = 0;
    player.update({ ...mix, channels: [sound(0)] });
    // The chord has no note sounding, so all three start now and last to their end at 7.025.
    expect(calls.map(([name]) => name)).toEqual(['set', 'clear', 'add', 'add', 'add']);
    expect(added().map(({ pitch }) => pitch)).toEqual([60, 64, 67]);
    for (const note of added()) {
      expect(note.start).toBeCloseTo(3.6);
      expect(note.end).toBeCloseTo(7.025);
    }
    // A change that keeps the track sustained does not start the chord again.
    calls.length = 0;
    player.update({ ...mix, channels: [{ ...sound(0), gain: 0.4 }] });
    expect(added()).toEqual([]);
    player.stop();
  });

  it('keeps every track on its own bus when the tracks change their order while playing', () => {
    const { player, song, clock, starts, sourceNodes, filters, mix } = fixture();
    const log: string[] = [];
    const voice: EngineVoice = {
      node: { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode,
      set: () => log.push('set'),
      add: (note) => log.push('add ' + note.pitch),
      clear: () => log.push('clear'),
      silence: () => log.push('silence'),
      finish: () => log.push('finish'),
      stop: () => log.push('stop'),
      synced: () => Promise.resolve(),
    };
    const engine: InstrumentEngine = {
      id: 'test-synth',
      label: 'Test synth',
      order: 0,
      params: [],
      programs: [{ id: 'init', name: 'Init', category: 'Lead', values: {} }],
      load: () => Promise.resolve(),
      create: () => (log.push('create'), voice),
    };
    const q = song.ppq / 4;
    const drums = song.tracks[0];
    const lead = {
      id: 'lead',
      name: 'Lead',
      channel: 0,
      notes: [
        { pitch: 60, tick: 0, duration: q, velocity: 100 },
        { pitch: 64, tick: q * 2, duration: q, velocity: 100 },
      ],
    };
    const filter = { enabled: true, mode: 'lowpass', cutoff: 0.4, resonance: 0 } as const;
    const drumChannel = { ...channel, gain: 0.3, filter };
    const leadChannel = { ...channel, kit: undefined, gain: 0.9, engine: { engine, values: {} } };
    player.start();
    player.update(
      { ...mix, channels: [drumChannel, leadChannel] },
      { ...song, tracks: [drums, lead] },
    );
    clock.currentTime = 3.06;
    vi.advanceTimersByTime(30);
    expect(log).toEqual(['create', 'clear', 'add 60']);
    expect(filters).toHaveLength(1);
    const hits = starts.length;
    const sounding = sourceNodes.length;

    // The lead moves above the drums: one voice, one filter, and no note starts again.
    log.length = 0;
    player.update(
      { ...mix, channels: [leadChannel, drumChannel] },
      { ...song, tracks: [lead, drums] },
    );
    expect(log).toEqual(['clear']);
    expect(filters).toHaveLength(1);
    expect(starts).toHaveLength(hits);
    expect(sourceNodes).toHaveLength(sounding);
    expect(voice.node.disconnect).not.toHaveBeenCalled();

    // The next note of the lead still reaches its voice, on the same clock.
    clock.currentTime = 3.05 + q * 2 * (60 / song.bpm / song.ppq) - 0.05;
    vi.advanceTimersByTime(30);
    expect(log).toEqual(['clear', 'add 64']);
    expect(player.position()).toBeGreaterThan(q);
    player.stop();
  });

  it('fades held voices on sound changes and starts arps on the next grid step', () => {
    const { player, song, clock, starts, stops, mix } = fixture();
    const tracks = [
      {
        id: 'bass',
        name: 'Bass',
        channel: 0,
        notes: [{ pitch: 36, tick: 0, duration: song.ppq, velocity: 100 }],
      },
    ];
    player.start();
    player.update({ ...mix, channels: [channel] }, { ...song, tracks });
    clock.currentTime = 3.1;
    player.update({ ...mix, channels: [{ ...channel, preset: 'acid' }] });
    expect(starts.at(-1)).toBeCloseTo(3.1);
    expect(stops.at(-2)?.at(-1)).toBeCloseTo(3.11);
    // An engine that cannot load its voice still arpeggiates, on the sound of an oscillator.
    const arp = {
      create: () => undefined,
      arpeggio: () => defaultArpeggio,
    } as unknown as InstrumentEngine;
    player.update({ ...mix, channels: [{ ...channel, engine: { engine: arp, values: {} } }] });
    expect(starts.at(-1)).toBeCloseTo(3.175);
    expect(stops.at(-2)?.at(-1)).toBeCloseTo(3.11);
    expect(stops.at(-1)?.[0]).toBeCloseTo(3.175 + 0.125 * 0.65);
    clock.currentTime = 3.49;
    vi.advanceTimersByTime(30);
    expect(starts.at(-1)).toBeCloseTo(3.55);
    player.stop();
    expect(stops.at(-1)?.at(-1)).toBeUndefined();
  });

  it('replaces upcoming hits across a loop boundary without resetting the playhead', () => {
    const { player, clock, song, mix, starts, stops, finished } = fixture();
    player.start();
    clock.currentTime = 3.47;
    vi.advanceTimersByTime(30);
    expect(starts[1]).toBeCloseTo(3.55);
    const before = player.position();
    const empty = { ...song, tracks: [] };
    player.update({ ...mix, channels: [] }, empty);
    expect(stops[1]).toHaveLength(2);
    expect(stops[1].at(-1)).toBeUndefined();
    expect(player.position()).toBe(before);
    player.update(mix, song);
    expect(starts[2]).toBeCloseTo(3.55);
    clock.currentTime = 3.59;
    player.update(mix, { ...song });
    expect(starts).toHaveLength(3);
    clock.currentTime = 3.74;
    vi.advanceTimersByTime(30);
    expect(starts[3]).toBeCloseTo(3.8);
    player.setLoop(false);
    clock.currentTime = 4.06;
    vi.advanceTimersByTime(30);
    expect(finished).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('buffers hidden tabs and skips missed beats after a stall', () => {
    const tab = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', tab);
    const { player, clock, starts } = fixture();
    player.start();
    tab.hidden = true;
    tab.dispatchEvent(new Event('visibilitychange'));
    expect(starts).toHaveLength(6);
    vi.advanceTimersByTime(1000);
    expect(starts).toHaveLength(6);
    clock.currentTime = 31.98;
    tab.hidden = false;
    tab.dispatchEvent(new Event('visibilitychange'));
    expect(starts).toHaveLength(7);
    expect(starts[6]).toBeCloseTo(32.05);
    player.stop();
    clock.currentTime = 32.23;
    tab.dispatchEvent(new Event('visibilitychange'));
    expect(starts).toHaveLength(7);
  });

  it('starts at a tick inside its range and plays on from a tick that it is moved to', () => {
    const { clock, song, mix, starts } = fixture();
    const finished = vi.fn();
    const half = song.ppq / 2;
    // A quarter note is half a second. The hits are at its start and at its middle.
    const player = new Transport(
      clock as unknown as AudioContext,
      song,
      { start: 0, end: song.ppq, loop: false },
      mix,
      vi.fn(),
      finished,
      half,
    );
    player.start();
    expect(starts).toEqual([3.05]);
    // The playhead waits on its tick for the lead before the first sound.
    expect(player.position()).toBe(half);
    clock.currentTime = 3.06;
    expect(player.position()).toBeGreaterThan(half);
    // The range ends a quarter of a second later, without the hit that was before the start.
    clock.currentTime = 3.29;
    vi.advanceTimersByTime(30);
    expect(finished).not.toHaveBeenCalled();
    clock.currentTime = 3.31;
    vi.advanceTimersByTime(30);
    expect(finished).toHaveBeenCalledOnce();
    expect(starts).toEqual([3.05]);

    const loop = fixture();
    loop.player.start();
    expect(loop.starts).toEqual([3.05]);
    loop.clock.currentTime = 3.1;
    loop.player.seek(half);
    expect(loop.starts[1]).toBeCloseTo(3.125);
    expect(loop.starts).toHaveLength(2);
    loop.clock.currentTime = 3.125;
    expect(loop.player.position()).toBe(half);
    // The loop goes on from the new place: its start comes a quarter of a second later.
    loop.clock.currentTime = 3.3;
    vi.advanceTimersByTime(30);
    expect(loop.starts[2]).toBeCloseTo(3.375);
    // A tick outside the range stays inside it.
    loop.player.seek(song.ppq * 8);
    expect(loop.player.position()).toBeLessThan(song.ppq);
    loop.player.stop();
  });

  it.each([97, 117, 143.5])('captures exact cycle boundaries at %s BPM', (bpm) => {
    const { clock, song, mix } = fixture();
    const start = 205;
    const end = 913;
    const entry = 417;
    const secondsPerTick = 60 / bpm / song.ppq;
    const begin = clock.currentTime + TRANSPORT_LEAD;
    const anchor = begin - (entry - start) * secondsPerTick;
    const player = new Transport(
      clock as unknown as AudioContext,
      { ...song, bpm },
      { start, end, loop: true },
      mix,
      vi.fn(),
      vi.fn(),
      entry,
    );
    expect(player.capturePlace()).toMatchObject({ tick: entry, cycle: 0 });
    for (const cycle of [1, 2, 19]) {
      const boundary = anchor + cycle * ((end - start) * secondsPerTick);
      expect(player.capturePlace(boundary - secondsPerTick / 4)).toMatchObject({
        cycle: cycle - 1,
        tick: end - 1,
      });
      expect(player.capturePlace(boundary)).toEqual({
        start,
        end,
        loop: true,
        cycle,
        tick: start,
        boundary,
        period: (end - start) * secondsPerTick,
      });
    }
    player.stop();
  });

  it('captures the exclusive end tick when recording without a loop', () => {
    const { clock, song, mix } = fixture();
    const player = new Transport(
      clock as unknown as AudioContext,
      song,
      { start: 120, end: 480, loop: false },
      mix,
      vi.fn(),
      vi.fn(),
      240,
    );
    expect(player.capturePlace()).toMatchObject({ cycle: 0, tick: 240 });
    expect(player.capturePlace(clock.currentTime + 1)).toMatchObject({ cycle: 0, tick: 480 });
    player.stop();
  });

  it('uses the audio clock across loops, chokes the open hat of a track and scales velocity', () => {
    const { player, clock, song, mix, starts, stops, peaks } = fixture();
    // Both hats on the first track
    const [first, second] = song.tracks;
    first.notes.push(...second.notes.splice(0));
    player.update(mix, { ...song });
    player.start();
    vi.advanceTimersByTime(2000);
    expect(starts).toEqual([3.05]);
    clock.currentTime = 3.21;
    vi.advanceTimersByTime(30);
    expect(stops[0].at(-1)).toBeCloseTo(3.3);
    expect(peaks[0]).toBeCloseTo(2 * peaks[2]);
    clock.currentTime = 3.47;
    vi.advanceTimersByTime(30);
    expect(starts[2]).toBeCloseTo(3.55);
    player.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets the hats of two drum tracks sound together', () => {
    const { player, clock, song, mix, starts, stops } = fixture();
    const [open, closed] = song.tracks;
    // A closed hat on the tick of the open one, and one while it rings
    closed.notes.unshift({ ...closed.notes[0], tick: 0 });
    player.update(mix, { ...song });
    player.start();
    clock.currentTime = 3.21;
    vi.advanceTimersByTime(30);
    expect(starts).toHaveLength(3);
    expect(starts[1]).toBe(starts[0]);
    // The open hat rings to the end of the range, and the second closed hat cuts only the first.
    expect(stops[0]).toEqual([expect.closeTo(3.55)]);
    expect(stops[1].at(-1)).toBeCloseTo(3.3);

    // An edit cancels the closed hat to come, and each ringing hat gets its own end back.
    closed.notes.pop();
    player.update(mix, { ...song, tracks: [closed, open] });
    expect(stops[0].at(-1)).toBeCloseTo(3.55);
    expect(stops[1].at(-1)).toBeCloseTo(3.55);

    // Each track still cuts its own hat, also after the tracks have changed places.
    const cut = { ...closed.notes[0], tick: (song.ppq * 3) / 4 };
    player.update(mix, { ...song, tracks: [closed, { ...open, notes: [...open.notes, cut] }] });
    clock.currentTime = 3.33;
    vi.advanceTimersByTime(30);
    expect(stops[0].at(-1)).toBeCloseTo(3.425);
    expect(stops[1].at(-1)).toBeCloseTo(3.55);
    player.stop();
  });
});
