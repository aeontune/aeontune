import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../../shared/music.js';
import { compileProject } from '../../shared/project.js';
import midi from '../engines/midi/engine.js';
import type { InstrumentEngine } from '../engines/engine.js';
import { Transport } from '../preview.js';
import type { Channel, Mix } from '../preview.js';
import { FakeClock, fakeHost, FakeOutput } from './fakes.js';
import { MidiVoice } from './voice.js';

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

class FakeAudio extends FakeClock {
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

const base = { muted: false, solo: false, gain: 0.8, pan: 0, preset: 'pluck' as const };

/**
 * A loop of one bar at 120 BPM, where a beat is half a second. A drum track and a bass track play
 * MIDI on channels 10 and 2 of one output, and a third track plays a sound of the browser.
 */
function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const clock = new FakeAudio(5000);
  const out = new FakeOutput('out-1', 'Gear');
  const { host, watched } = fakeHost(clock, out);
  const engine: InstrumentEngine = {
    ...midi,
    create: (context, values) => new MidiVoice(context as unknown as FakeClock, values, host),
  };
  const song = compileProject(composeProject({ ...DEFAULT_BRIEF, bpm: 120 }, 'fixture'));
  const beat = song.ppq;
  song.tracks = [
    {
      id: 'drums',
      name: 'Drums',
      channel: 9,
      notes: [0, 1, 2, 3].map((at) => ({
        pitch: 36,
        velocity: 127,
        tick: at * beat,
        duration: 60,
      })),
    },
    {
      id: 'bass',
      name: 'Bass',
      channel: 1,
      // The second note is held to the end of the loop and beyond it.
      notes: [
        { pitch: 40, velocity: 100, tick: 0, duration: beat },
        { pitch: 40, velocity: 64, tick: 2 * beat, duration: 4 * beat },
      ],
    },
    {
      id: 'lead',
      name: 'Lead',
      channel: 2,
      notes: [{ pitch: 72, velocity: 100, tick: beat, duration: beat }],
    },
  ];
  const sound = (channel: number, slot: number): Channel => ({
    ...base,
    engine: { engine, values: { channel, slot } },
  });
  const mix: Mix = { master: 1, kits: new Map(), channels: [sound(10, 0), sound(2, 1), base] };
  const finished = vi.fn();
  const player = new Transport(
    clock as unknown as AudioContext,
    song,
    { start: 0, end: 4 * beat, loop: true },
    mix,
    vi.fn(),
    finished,
  );
  /** Let the audio clock run to a time in seconds, with the timers of the page. */
  const run = (until: number) => {
    while (clock.currentTime < until - 1e-9) {
      clock.currentTime = Math.min(until, Math.round((clock.currentTime + 0.01) * 1000) / 1000);
      vi.advanceTimersByTime(10);
      for (const voice of [...watched]) voice.flush();
    }
  };
  /** Messages of one channel as `kind pitch @ms`, with the time since playback started */
  const heard = (channel: number, from = 0) =>
    out.sent
      .slice(from)
      .filter(({ data }) => (data[0] & 15) === channel - 1)
      .map(({ data, at }) => {
        const kind = { 0x80: 'off', 0x90: 'on', 0xb0: 'cc' }[data[0] & 0xf0];
        return `${kind} ${data[1]} @${Math.round(at! - 5050)}`;
      });
  return { clock, out, host, song, beat, mix, sound, player, finished, run, heard };
}

describe('MIDI tracks in playback', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends drum and melodic notes on their channels, in time with the audio clock', () => {
    const { clock, out, player, run, heard } = setup();
    player.start();
    run(1.4);
    // Playback starts 50 ms after the click. A beat is 500 ms and a drum hit 62.5 ms long.
    expect(heard(10)).toEqual([
      'on 36 @0',
      'off 36 @63',
      'on 36 @500',
      'off 36 @563',
      'on 36 @1000',
      'off 36 @1063',
    ]);
    expect(heard(2)).toEqual(['on 40 @0', 'off 40 @500', 'on 40 @1000']);
    expect(out.sent.find(({ data }) => data[0] === 0x99)?.data).toEqual([0x99, 36, 127]);
    expect(out.sent.filter(({ data }) => data[0] === 0x91).map(({ data }) => data[2])).toEqual([
      100, 64,
    ]);
    // Only the third track made a sound in the browser.
    expect(clock.sources).toBe(1);
    player.stop();
  });

  it('ends a held note at the wrap of the loop before it starts again', () => {
    const { player, run, heard } = setup();
    player.start();
    run(4.2);
    expect(heard(2)).toEqual([
      'on 40 @0',
      'off 40 @500',
      'on 40 @1000',
      // The loop is two seconds long, and the note would last two more.
      'off 40 @2000',
      'on 40 @2000',
      'off 40 @2500',
      'on 40 @3000',
      'off 40 @4000',
      'on 40 @4000',
    ]);
    player.stop();
  });

  it('holds the notes of a muted track back, and of the others while a track plays solo', () => {
    const { player, mix, run, heard, out } = setup();
    const [drums, bass, lead] = mix.channels;
    player.start();
    run(1.2);
    // The bass holds a note. Muting ends it at once.
    let from = out.sent.length;
    player.update({ ...mix, channels: [drums, { ...bass, muted: true }, lead] });
    expect(heard(2, from)).toEqual(['off 40 @1150']);
    run(2.4);
    expect(heard(2, from)).toEqual(['off 40 @1150']);
    expect(heard(10, from).filter((line) => line.startsWith('on'))).toEqual([
      'on 36 @1500',
      'on 36 @2000',
    ]);
    // Solo on the lead silences both MIDI tracks.
    from = out.sent.length;
    player.update({ ...mix, channels: [drums, bass, { ...lead, solo: true }] });
    run(3.4);
    expect(out.sent.slice(from).filter(({ data }) => (data[0] & 0xf0) === 0x90)).toEqual([]);
    // Without mute and solo the next notes play again.
    player.update(mix);
    run(4.2);
    expect(heard(2, from).at(-1)).toBe('on 40 @4000');
    player.stop();
  });

  it('leaves no note sounding after a seek, a pause, a removed track or a stop', () => {
    const { clock, player, mix, song, beat, run, heard, out } = setup();
    /** Channel and pitch of the notes that the gear holds now, by the stamps of the messages */
    const sounding = () => {
      const held = new Set<string>();
      for (const { data, at } of out.sent) {
        if (at! > clock.now()) continue;
        const key = `${data[0] & 15}:${data[1]}`;
        if ((data[0] & 0xf0) === 0x90) held.add(key);
        if ((data[0] & 0xf0) === 0x80) held.delete(key);
      }
      return [...held];
    };
    player.start();
    run(1.2);
    expect(sounding()).toEqual(['1:40']);

    // Seek: the loop moves to the first two beats.
    player.changeLoopRange(0, 2 * beat);
    expect(sounding()).toEqual([]);
    // The note of the new place is on its way, after the note off of the old one.
    expect(heard(2).slice(-2)).toEqual(['off 40 @1150', 'on 40 @1175']);
    run(1.3);
    expect(sounding()).toEqual(['1:40']);

    // Pause stops the audio clock.
    clock.setState('suspended');
    expect(sounding()).toEqual([]);
    const paused = out.sent.length;
    vi.advanceTimersByTime(500);
    expect(out.sent).toHaveLength(paused);
    clock.setState('running');
    run(2.4);
    expect(sounding()).toEqual(['1:40']);

    // The bass track is removed while its note sounds.
    const from = out.sent.length;
    player.update(
      { ...mix, channels: mix.channels.slice(0, 1) },
      { ...song, tracks: song.tracks.slice(0, 1) },
    );
    expect(sounding()).toEqual([]);
    expect(heard(2, from).some((line) => line.startsWith('cc 123'))).toBe(true);

    run(2.6);
    player.stop();
    expect(sounding()).toEqual([]);
    expect(heard(10).at(-1)).toMatch(/^cc 123 /);
    const stopped = out.sent.length;
    clock.currentTime = 5;
    vi.advanceTimersByTime(1000);
    expect(out.sent).toHaveLength(stopped);
  });

  it('moves a track to another channel and to another sound while it plays', () => {
    const { player, mix, sound, run, heard, out } = setup();
    const [drums, , lead] = mix.channels;
    player.start();
    run(1.2);
    let from = out.sent.length;
    player.update({ ...mix, channels: [drums, sound(5, 1), lead] });
    run(2.2);
    // The held note ends on the channel that it started on.
    expect(heard(2, from)).toEqual(['off 40 @2000']);
    expect(heard(5, from)).toEqual(['on 40 @2000']);
    // A sound of the browser takes the track over, and the gear falls silent.
    from = out.sent.length;
    player.update({ ...mix, channels: [drums, base, lead] });
    expect(heard(5, from)).toEqual(['off 40 @2150', 'cc 123 @2150']);
    player.stop();
  });
});
