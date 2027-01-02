import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../../shared/music.js';
import { compileProject } from '../../shared/project.js';
import { Transport } from '../preview.js';
import type { Mix, Range, TransportSync } from '../preview.js';
import { FakeAccess, FakeAudio, fakeBrowser, FakeInput, FakeOutput, FakeStorage } from './fakes.js';
import { MidiHub } from './hub.js';
import { ClockFollower, ClockIn } from './sync-in.js';
import { syncStatus } from './sync-menu.js';
import { ClockOut, CLOCK, CONTINUE, SONG_POSITION, START, STOP } from './sync-out.js';
import type { SyncHost } from './sync-out.js';
import {
  delayOf,
  loadSync,
  MAX_SYNC_OUTPUTS,
  NO_SYNC,
  parseSync,
  saveSync,
  SYNC_KEY,
  withDelay,
  withSyncOutput,
} from './sync-settings.js';
import type { Flushable } from './voice.js';

const drums = { id: 'out-1', name: 'Drum machine' };
const synth = { id: 'out-2', name: 'Synth' };
const box = { id: 'in-1', name: 'Groovebox' };

const NAMES: Record<number, string> = {
  [CLOCK]: 'clock',
  [START]: 'start',
  [CONTINUE]: 'continue',
  [STOP]: 'stop',
  [SONG_POSITION]: 'position',
};

/** The messages of an output that are not clocks, as `name @ms`, with the position in sixteenths */
const transportLog = (out: FakeOutput, from = 0) =>
  out.sent
    .slice(from)
    .filter(({ data }) => data[0] !== CLOCK)
    .map(({ data, at }) => {
      const place = data[0] === SONG_POSITION ? ` ${data[1] | (data[2] << 7)}` : '';
      return `${NAMES[data[0]]}${place} @${Math.round(at!)}`;
    });

const clocks = (out: FakeOutput, from = 0) =>
  out.sent
    .slice(from)
    .filter(({ data }) => data[0] === CLOCK)
    .map(({ at }) => at!);

describe('the MIDI sync that the browser remembers', () => {
  it('stores the source and the outputs under one key, with IDs and names and nothing else', () => {
    const storage = new FakeStorage();
    const choice = withSyncOutput({ ...NO_SYNC, source: box }, drums, true);
    saveSync(storage, choice);
    expect([...storage.items.keys()]).toEqual([SYNC_KEY]);
    expect(JSON.parse(storage.items.get(SYNC_KEY)!)).toEqual({ source: box, outputs: [drums] });
    expect(loadSync(storage)).toEqual(choice);
  });

  it('forgets damaged data and anything that is not a port', () => {
    expect(parseSync(null)).toEqual(NO_SYNC);
    expect(parseSync('{')).toEqual(NO_SYNC);
    expect(parseSync('[]')).toEqual(NO_SYNC);
    const parsed = parseSync(
      JSON.stringify({
        source: { id: 'in-1', name: 'Groovebox', secret: 'x' },
        outputs: [drums, drums, { id: '' }, 'text', { id: 'out-3' }],
        other: true,
      }),
    );
    expect(parsed).toEqual({ source: box, outputs: [drums, { id: 'out-3', name: 'out-3' }] });
    const many = Array.from({ length: 50 }, (_, at) => ({ id: `out-${at}`, name: `Port ${at}` }));
    expect(parseSync(JSON.stringify({ outputs: many })).outputs).toHaveLength(MAX_SYNC_OUTPUTS);
  });

  it('adds and takes away an output, also one that has a new ID since', () => {
    let choice = withSyncOutput(NO_SYNC, drums, true);
    choice = withSyncOutput(choice, synth, true);
    expect(choice.outputs).toEqual([drums, synth]);
    // Choosing it twice keeps one of it.
    expect(withSyncOutput(choice, synth, true).outputs).toEqual([drums, synth]);
    // The drum machine was plugged in again and got another ID.
    const again = { id: 'out-9', name: 'Drum machine' };
    expect(withSyncOutput(choice, again, false, [again, synth]).outputs).toEqual([synth]);
    expect(withSyncOutput(choice, again, true, [again, synth]).outputs).toEqual([synth, again]);
    // Two devices of one name are told apart by their IDs.
    const twin = { id: 'out-3', name: 'Synth' };
    const both = [drums, synth, twin];
    choice = withSyncOutput(choice, twin, true, both);
    expect(choice.outputs).toEqual([drums, synth, twin]);
    expect(withSyncOutput(choice, synth, false, both).outputs).toEqual([drums, twin]);
    // An output that is not connected is taken away by its own ID.
    expect(withSyncOutput(choice, drums, false, [synth, twin]).outputs).toEqual([synth, twin]);
  });
});

describe('the delay of a device', () => {
  it('is kept with the sync choice, limited, and found by the name of a device with a new ID', () => {
    const storage = new FakeStorage();
    let choice = withDelay(NO_SYNC, 'clockDelays', drums, -30);
    choice = withDelay(choice, 'clockDelays', drums, -250.4);
    choice = withDelay(choice, 'inputDelays', box, 12);
    saveSync(storage, choice);
    expect(loadSync(storage)).toEqual({
      ...NO_SYNC,
      clockDelays: [{ ...drums, ms: -100 }],
      inputDelays: [{ ...box, ms: 12 }],
    });
    expect(delayOf(choice, 'clockDelays', { id: 'out-9', name: drums.name })).toBe(-100);
    expect(delayOf(choice, 'clockDelays', synth)).toBe(0);
    // An input does not take the delay of an output with its name.
    expect(delayOf(choice, 'inputDelays', drums)).toBe(0);
    const damaged = { clockDelays: [{ ...drums, ms: 'x' }, { ms: 4 }, 3], inputDelays: {} };
    expect(parseSync(JSON.stringify(damaged))).toEqual(NO_SYNC);
  });

  it('is one for the clock of a port and another for the notes of each channel', async () => {
    const out = new FakeOutput(drums.id, drums.name);
    const browser = fakeBrowser(new FakeAccess([out]), { permission: 'granted' });
    const hub = new MidiHub(browser.environment);
    await hub.request();
    hub.open('song', [
      { trackId: 'bass', channel: 2 },
      { trackId: 'kit', channel: 10 },
    ]);
    hub.choose('bass', { output: drums });
    hub.choose('kit', { output: drums });
    hub.chooseDelay('clockDelays', drums, -10);
    hub.chooseDelay('noteDelays', drums, -25, 2);
    hub.chooseDelay('noteDelays', drums, 40, 10);
    const delays = (from: MidiHub) => [undefined, 2, 10, 3].map((at) => from.outputDelay(out, at));
    expect(delays(hub)).toEqual([-10, -25, 40, 0]);
    expect(hub.earliest).toBe(25);
    hub.open('song', [{ trackId: 'kit', channel: 10 }]);
    expect(hub.earliest).toBe(0);
    // They are remembered, and a channel that does not exist is not.
    expect(delays(new MidiHub(browser.environment))).toEqual([-10, -25, 40, 0]);
    const damaged = {
      noteDelays: [
        { ...drums, ms: 5 },
        { ...drums, ms: 5, channel: 17 },
      ],
    };
    expect(parseSync(JSON.stringify(damaged))).toEqual(NO_SYNC);
  });

  it('is not shared by two connected ports of the same name', async () => {
    const one = new FakeOutput('out-1', 'USB MIDI');
    const two = new FakeOutput('out-2', 'USB MIDI');
    const access = new FakeAccess([one, two]);
    const hub = new MidiHub(fakeBrowser(access, { permission: 'granted' }).environment);
    await hub.request();
    hub.chooseDelay('clockDelays', { id: 'out-1', name: 'USB MIDI' }, -30);
    expect([one, two].map((out) => hub.outputDelay(out))).toEqual([-30, 0]);
    hub.chooseDelay('clockDelays', { id: 'out-2', name: 'USB MIDI' }, 15);
    expect([one, two].map((out) => hub.outputDelay(out))).toEqual([-30, 15]);
  });

  it('belongs to the connected device in the hub, also after it got a new ID', async () => {
    const machine = new FakeOutput('out-9', drums.name);
    const access = new FakeAccess([machine, new FakeInput('in-9', box.name)]);
    const hub = new MidiHub(fakeBrowser(access, { permission: 'granted' }).environment);
    await hub.request();
    hub.chooseSyncSource(box);
    hub.chooseDelay('inputDelays', box, 5);
    hub.chooseDelay('inputDelays', { id: 'in-9', name: box.name }, 20);
    hub.chooseDelay('clockDelays', drums, -40);
    // A device that the song does not use holds nothing back.
    expect(hub.earliest).toBe(0);
    hub.chooseSyncOutput(drums, true);
    expect(hub.sourceDelay).toBe(20);
    expect(hub.outputDelay(machine)).toBe(-40);
    expect(hub.earliest).toBe(40);
    hub.chooseDelay('clockDelays', { id: 'out-9', name: drums.name }, 40);
    expect(hub.earliest).toBe(0);
  });
});

describe('MIDI sync in the hub', () => {
  async function studio() {
    const machine = new FakeOutput(drums.id, drums.name);
    const keys = new FakeOutput(synth.id, synth.name);
    const groovebox = new FakeInput(box.id, box.name);
    const keyboard = new FakeInput('in-2', 'Keys');
    const access = new FakeAccess([machine, keys, groovebox, keyboard]);
    const browser = fakeBrowser(access, { permission: 'granted' });
    const hub = new MidiHub(browser.environment);
    const heard: { data: number[]; at: number | undefined }[] = [];
    hub.onClock = (data, at) => heard.push({ data: Array.from(data), at });
    await hub.request();
    return { hub, access, machine, keys, groovebox, keyboard, heard, ...browser };
  }

  it('is its own master and sends no clock until the user chooses', async () => {
    const { hub, groovebox, heard } = await studio();
    expect(hub.snapshot().sync).toEqual(NO_SYNC);
    expect(hub.synced).toBe(false);
    expect(hub.syncOutputs()).toEqual([]);
    // No input is listened to, so the clock of a device moves nothing.
    expect(groovebox.onmidimessage).toBeNull();
    groovebox.stamped(10, CLOCK);
    expect(heard).toEqual([]);
  });

  it('hears clock, transport and song position of the chosen input, and of no other', async () => {
    const { hub, groovebox, keyboard, heard, storage } = await studio();
    hub.chooseSyncSource(box);
    expect(hub.synced).toBe(true);
    groovebox.stamped(100, START);
    groovebox.stamped(101, CLOCK);
    groovebox.stamped(120, SONG_POSITION, 4, 1);
    groovebox.stamped(121, CONTINUE);
    groovebox.stamped(140, STOP);
    expect(heard).toEqual([
      { data: [START], at: 100 },
      { data: [CLOCK], at: 101 },
      { data: [SONG_POSITION, 4, 1], at: 120 },
      { data: [CONTINUE], at: 121 },
      { data: [STOP], at: 140 },
    ]);
    // Notes of the device, active sensing aside, and the clock of another device are not a clock.
    groovebox.stamped(150, 0x90, 60, 100);
    groovebox.stamped(151, 0xf1, 0);
    groovebox.stamped(152, 0xf0, 1, 2, 0xf7);
    keyboard.stamped(153, CLOCK);
    expect(heard).toHaveLength(5);
    expect(JSON.parse(storage.items.get(SYNC_KEY)!)).toEqual({ source: box, outputs: [] });
    // Back to its own tempo: the input is let go.
    hub.chooseSyncSource(null);
    expect(groovebox.onmidimessage).toBeNull();
    expect(hub.synced).toBe(false);
  });

  it('keeps playing the input of a track through while the same input gives the clock', async () => {
    const { hub, groovebox, keys, heard } = await studio();
    hub.open('song', [{ trackId: 'bass', channel: 2 }]);
    hub.choose('bass', { output: synth, input: box, omni: true });
    hub.chooseSyncSource(box);
    groovebox.stamped(10, 0x90, 60, 100);
    groovebox.stamped(11, CLOCK);
    expect(keys.log()).toEqual(['on 60 100 ch2']);
    expect(heard).toEqual([{ data: [CLOCK], at: 11 }]);
    // The project closes and the clock is still followed.
    hub.close();
    groovebox.stamped(12, CLOCK);
    expect(heard).toHaveLength(2);
  });

  it('sends the clock to the chosen outputs that are connected', async () => {
    const { hub, access, machine, keys, storage } = await studio();
    hub.chooseSyncOutput(drums, true);
    hub.chooseSyncOutput(synth, true);
    expect(hub.syncOutputs()).toEqual([machine, keys]);
    expect(hub.synced).toBe(true);
    access.unplug(machine);
    expect(hub.syncOutputs()).toEqual([keys]);
    // It is remembered, and found by its name when it returns with another ID.
    const back = new FakeOutput('out-7', drums.name);
    access.plug(back);
    expect(hub.syncOutputs()).toEqual([back, keys]);
    hub.chooseSyncOutput(synth, false);
    expect(hub.syncOutputs()).toEqual([back]);
    expect(JSON.parse(storage.items.get(SYNC_KEY)!)).toEqual({ source: null, outputs: [drums] });
  });

  it('finds the choice again in a new visit', async () => {
    const first = await studio();
    first.hub.chooseSyncSource(box);
    first.hub.chooseSyncOutput(drums, true);
    const again = new MidiHub({ ...first.environment });
    expect(again.snapshot().sync).toEqual({ source: box, outputs: [drums] });
    expect(again.synced).toBe(true);
  });
});

const base = { muted: false, solo: false, gain: 0.8, pan: 0, preset: 'pluck' as const };

/** A song of four bars at 120 BPM, where a beat is half a second, with one silent track */
function stage(range: Partial<Range> = {}) {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const clock = new FakeAudio(5000);
  const song = compileProject(composeProject({ ...DEFAULT_BRIEF, bpm: 120 }, 'fixture'));
  const beat = song.ppq;
  song.tracks = [{ id: 'lead', name: 'Lead', channel: 1, notes: [] }];
  song.duration = 16 * beat;
  const mix: Mix = { master: 1, kits: new Map(), channels: [base] };
  const watched = new Set<Flushable>();
  const outputs: FakeOutput[] = [];
  const host: SyncHost = {
    outputs: () => outputs,
    now: clock.now,
    hidden: () => false,
    watch: (sender) => void watched.add(sender),
    unwatch: (sender) => void watched.delete(sender),
    sent: { until: 0 },
  };
  const finished = vi.fn();
  const play = (sync: TransportSync, at = 0) =>
    new Transport(
      clock as unknown as AudioContext,
      song,
      { start: 0, end: song.duration, loop: false, ...range },
      mix,
      vi.fn(),
      finished,
      at,
      undefined,
      sync,
    );
  /** Let the audio clock run to a time in seconds, with the timers of the page. */
  const run = (until: number, each?: () => void) => {
    while (clock.currentTime < until - 1e-9) {
      clock.currentTime = Math.min(until, Math.round((clock.currentTime + 0.01) * 1000) / 1000);
      each?.();
      vi.advanceTimersByTime(10);
      for (const sender of [...watched]) sender.flush();
    }
  };
  return { clock, song, beat, host, outputs, watched, finished, play, run };
}

describe('the MIDI clock that the studio sends', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts the gear with the song and ticks 24 times in a beat on the audio clock', () => {
    const { clock, host, outputs, play, run } = stage();
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host));
    player.start();
    run(1.049);
    // Playback starts 50 ms after the click, which is 5050 ms on the clock of the page.
    expect(transportLog(machine)).toEqual(['start @5049']);
    const ticks = clocks(machine);
    expect(ticks[0]).toBeCloseTo(5050, 6);
    expect(ticks[24]).toBeCloseTo(5550, 6);
    expect(ticks[48]).toBeCloseTo(6050, 6);
    for (let at = 1; at < ticks.length; at++)
      expect(ticks[at] - ticks[at - 1]).toBeCloseTo(500 / 24, 6);
    // Nothing is handed over more than a moment ahead, so a stop can still be in time.
    expect(Math.max(...ticks)).toBeLessThanOrEqual(clock.now() + 100);
    // Start comes before the clock that it counts from.
    expect(machine.sent[0].data).toEqual([START]);
    player.stop();
    expect(transportLog(machine)).toEqual(['start @5049', 'stop @6049']);
    const sent = machine.sent.length;
    run(2);
    expect(machine.sent).toHaveLength(sent);
  });

  it('times each output by its own delay and hands early gear its clock in time', () => {
    const { clock, host, outputs, play, run } = stage();
    const early = new FakeOutput(drums.id, drums.name);
    const late = new FakeOutput(synth.id, synth.name);
    outputs.push(early, late);
    let first = -80;
    host.delay = (out) => (out === early ? first : 30);
    const handed: number[] = [];
    const send = early.send.bind(early);
    early.send = (data, at) => {
      handed.push(at! - clock.now());
      send(data, at);
    };
    const out = new ClockOut(clock, host);
    const sync: TransportSync = {
      located: (timeline, why) => out.located(timeline, why),
      stopped: () => out.stopped(),
      lead: () => 0.08,
    };
    const player = play(sync);
    player.start();
    run(1);
    // The song starts 130 ms after the click, so that the early gear is not late.
    expect(transportLog(early)).toEqual(['start @5049']);
    expect(transportLog(late)).toEqual(['start @5159']);
    expect(clocks(early)[0]).toBeCloseTo(5050, 6);
    expect(clocks(late)[0]).toBeCloseTo(5160, 6);
    expect(Math.min(...handed)).toBeGreaterThan(0);
    // A delay that changes while the song plays loses no clock and keeps their order.
    first = -20;
    run(1.5);
    first = -90;
    run(3);
    const ticks = clocks(early);
    expect(ticks).toHaveLength(clocks(late).length);
    for (let at = 1; at < ticks.length; at++)
      expect(ticks[at]).toBeGreaterThanOrEqual(ticks[at - 1]);
    expect(clocks(late).at(-1)! - ticks.at(-1)!).toBeCloseTo(120, 6);
    player.stop();
  });

  it('sends nothing without a chosen output', () => {
    const { clock, host, play, run, watched } = stage();
    const player = play(new ClockOut(clock, host));
    player.start();
    run(1);
    expect(host.sent.until).toBe(0);
    player.stop();
    expect(watched.size).toBe(0);
  });

  it('stops the gear at a seek and lets it go on from the new place on a sixteenth', () => {
    const { clock, host, outputs, play, run, beat } = stage();
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host));
    player.start();
    run(1.2);
    const from = machine.sent.length;
    const before = Math.max(...clocks(machine));
    // To a place between two sixteenths of bar 3
    player.seek(8 * beat + 30);
    run(1.6);
    const log = transportLog(machine, from);
    expect(log[0]).toBe('stop @6200');
    expect(log).toHaveLength(3);
    const [, position, go] = log;
    const sixteenth = Number(/^position (\d+) /.exec(position)?.[1]);
    expect(sixteenth).toBe(33);
    // Continue comes a millisecond before the clock at which the song is on that sixteenth.
    const at = Number(/^continue @(\d+)$/.exec(go)?.[1]);
    const ticks = clocks(machine, from);
    const first = ticks.find((tick) => Math.abs(tick - (at + 1)) < 1)!;
    expect(player.tickAt((first - 5000) / 1000 + 1e-6)).toBe((sixteenth * beat) / 4);
    // The clock of the new place begins after every clock that was already handed over.
    expect(Math.min(...ticks)).toBeGreaterThan(before + 10);
    for (let index = 1; index < ticks.length; index++)
      expect(ticks[index] - ticks[index - 1]).toBeCloseTo(500 / 24, 6);
    player.stop();
  });

  it('starts a song that plays from the middle with its position and Continue', () => {
    const { clock, host, outputs, play, run, beat } = stage();
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host), 4 * beat);
    player.start();
    run(0.2);
    expect(transportLog(machine)).toEqual(['position 16 @5000', 'continue @5049']);
    expect(clocks(machine)[0]).toBeCloseTo(5050, 6);
    player.stop();
  });

  it('stops the gear at a pause and gives it its place again at the resume', () => {
    const { clock, host, outputs, play, run, beat } = stage();
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host));
    player.start();
    run(1.2);
    let from = machine.sent.length;
    clock.setState('suspended');
    expect(transportLog(machine, from)).toEqual(['stop @6200']);
    from = machine.sent.length;
    vi.advanceTimersByTime(500);
    expect(machine.sent).toHaveLength(from);
    clock.setState('running');
    run(1.6);
    const log = transportLog(machine, from);
    expect(log).toHaveLength(2);
    const sixteenth = Number(/^position (\d+) /.exec(log[0])?.[1]);
    const at = Number(/^continue @(\d+)$/.exec(log[1])?.[1]);
    expect(player.tickAt((at + 1 - 5000) / 1000 + 1e-6)).toBe((sixteenth * beat) / 4);
    player.stop();
  });

  it('lets an output join a song that plays, and stops one that is no longer chosen', () => {
    const { clock, host, outputs, play, run, beat } = stage();
    const machine = new FakeOutput(drums.id, drums.name);
    const keys = new FakeOutput(synth.id, synth.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host));
    player.start();
    run(1.2);
    outputs.push(keys);
    run(1.6);
    const log = transportLog(keys);
    expect(log).toHaveLength(2);
    const sixteenth = Number(/^position (\d+) /.exec(log[0])?.[1]);
    const at = Number(/^continue @(\d+)$/.exec(log[1])?.[1]);
    expect(player.tickAt((at + 1 - 5000) / 1000 + 1e-6)).toBe((sixteenth * beat) / 4);
    // The drum machine heard nothing of it.
    expect(transportLog(machine)).toEqual(['start @5049']);
    outputs.splice(0, 1);
    run(1.7);
    expect(transportLog(machine).at(-1)).toMatch(/^stop @/);
    const sent = machine.sent.length;
    run(2);
    expect(machine.sent).toHaveLength(sent);
    player.stop();
  });

  it('never lets a Stop overtake a Start that is still on its way', () => {
    const { clock, host, outputs, play, run, beat } = stage();
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host));
    player.start();
    // Start is handed over with a stamp of 49 ms from now. The song jumps 20 ms later.
    run(0.02);
    player.seek(2 * beat);
    run(0.5);
    const log = transportLog(machine);
    expect(log.slice(0, 2)).toEqual(['start @5049', 'stop @5049']);
    // By their stamps the gear gets Start, then Stop before the first clock, then its new place.
    const order = machine.sent
      .map(({ data, at }, index) => ({ kind: NAMES[data[0]], at: at!, index }))
      .sort((a, b) => a.at - b.at || a.index - b.index)
      .filter(({ kind }, index, all) => kind !== 'clock' || all[index - 1]?.kind !== 'clock')
      .map(({ kind }) => kind);
    expect(order).toEqual(['start', 'stop', 'clock', 'position', 'clock', 'continue', 'clock']);
    const stamps = machine.sent.filter(({ data }) => data[0] !== CLOCK).map(({ at }) => at!);
    expect(stamps[1] - stamps[0]).toBeCloseTo(0.25, 6);
    expect(stamps[1]).toBeLessThan(clocks(machine)[0]);
    player.stop();
  });

  it('runs on through the passes of a loop without a new position', () => {
    const { clock, host, outputs, play, run, beat } = stage({ end: 2 * 480, loop: true });
    expect(beat).toBe(480);
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    const player = play(new ClockOut(clock, host));
    player.start();
    // Three passes of a second each
    run(3.2);
    expect(transportLog(machine)).toEqual(['start @5049']);
    const ticks = clocks(machine);
    for (let at = 1; at < ticks.length; at++)
      expect(ticks[at] - ticks[at - 1]).toBeCloseTo(500 / 24, 6);
    player.stop();
  });

  it('stops the gear when the song is over', () => {
    const { clock, host, outputs, play, run, finished } = stage({ end: 2 * 480 });
    const machine = new FakeOutput(drums.id, drums.name);
    outputs.push(machine);
    play(new ClockOut(clock, host)).start();
    run(1.2);
    expect(finished).toHaveBeenCalled();
    expect(transportLog(machine)).toEqual(['start @5049', 'stop @6050']);
  });
});

/** Send the clocks of a device that are due, with the times at which they arrived. */
function device(bpm: number, receive: (data: number[], at: number) => void) {
  const interval = 60_000 / 24 / bpm;
  let next: number | undefined;
  let sent = 0;
  return {
    interval,
    /** Clocks from a time on, with Start before the first where the device starts its song */
    begin(at: number, start = true) {
      if (start) receive([START], at - 1);
      next = at;
    },
    /** The clocks up to a time of the page */
    until(now: number) {
      while (next !== undefined && next <= now) {
        receive([CLOCK], next);
        next += interval;
        sent++;
      }
    },
    get sent() {
      return sent;
    },
  };
}

describe('the MIDI clock of another device', () => {
  it('measures the tempo and tells where the device is between two clocks', () => {
    const clock = new ClockIn();
    const begun: number[] = [];
    clock.listen({ begin: (pulses) => begun.push(pulses), stop: () => begun.push(-1) });
    const seen: (number | undefined)[] = [];
    clock.subscribe(() => seen.push(clock.snapshot().bpm));
    const box = device(126, (data, at) => clock.receive(data, at));
    // The device sends its clock while it is stopped, as most do.
    box.begin(1000, false);
    box.until(1500);
    expect(clock.bpm).toBeCloseTo(126, 6);
    expect(clock.snapshot()).toEqual({ bpm: 126, running: false });
    expect(clock.positionAt(1500)).toBeUndefined();
    expect(begun).toEqual([]);
    // Start, and the next clock is the first of the song.
    clock.receive([START], 1500);
    box.until(1520);
    expect(begun).toEqual([0]);
    expect(clock.snapshot().running).toBe(true);
    const first = 1000 + Math.ceil(500 / box.interval) * box.interval;
    expect(clock.positionAt(first)).toBeCloseTo(0, 6);
    box.until(first + 10.5 * box.interval);
    expect(clock.positionAt(first + 10.5 * box.interval)).toBeCloseTo(10.5, 6);
    // The tempo was told once and not again for every clock.
    expect(seen.filter((bpm) => bpm === 126).length).toBeLessThanOrEqual(2);
  });

  it('follows Stop, the song position and Continue', () => {
    const clock = new ClockIn();
    const events: string[] = [];
    clock.listen({
      begin: (pulses) => events.push(`begin ${pulses}`),
      stop: () => events.push('stop'),
    });
    const box = device(120, (data, at) => clock.receive(data, at));
    box.begin(1000);
    box.until(1200);
    clock.receive([STOP], 1201);
    expect(clock.snapshot().running).toBe(false);
    expect(clock.positionAt(1202)).toBeUndefined();
    // Bar 3 is 32 sixteenths in, which is 192 clocks.
    clock.receive([SONG_POSITION, 32, 0], 1210);
    clock.receive([CONTINUE], 1215);
    box.until(1300);
    expect(events).toEqual(['begin 0', 'stop', 'begin 192']);
    // Continue without a position goes on where the device stopped.
    const stoppedAt = events.length;
    clock.receive([STOP], 1301);
    clock.receive([CONTINUE], 1302);
    box.until(1340);
    const resumed = Number(/^begin (\d+)$/.exec(events[stoppedAt + 1])?.[1]);
    expect(events[stoppedAt]).toBe('stop');
    expect(resumed).toBeGreaterThan(192);
    expect(resumed).toBeLessThan(192 + 6);
  });

  it('gives up a clock that went silent, and measures a new one from the start', () => {
    const clock = new ClockIn();
    const box = device(120, (data, at) => clock.receive(data, at));
    box.begin(1000);
    box.until(1400);
    expect(clock.positionAt(1400)).toBeDefined();
    // The cable was pulled: no Stop, and no more clocks.
    expect(clock.positionAt(1800)).toBeUndefined();
    clock.check(1500);
    expect(clock.snapshot().bpm).toBe(120);
    clock.check(1800);
    expect(clock.snapshot().bpm).toBeUndefined();
    // A tempo is not told from one or two clocks.
    clock.receive([CLOCK], 3000);
    clock.receive([CLOCK], 3010);
    expect(clock.bpm).toBeUndefined();
    clock.reset();
    expect(clock.snapshot()).toEqual({ running: false });
  });

  it('takes no tempo from clocks that are too fast or too slow to be one', () => {
    const clock = new ClockIn();
    for (let at = 0; at < 20; at++) clock.receive([CLOCK], 1000 + at);
    expect(clock.bpm).toBeUndefined();
  });
});

describe('a transport that follows the clock of another device', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('plays the place and the tempo of the device that started it', () => {
    const { clock, play, run, beat } = stage();
    const input = new ClockIn();
    let asked: number | undefined;
    const stopped = vi.fn();
    input.listen({ begin: (pulses) => (asked = pulses), stop: stopped });
    const box = device(126, (data, at) => input.receive(data, at));
    const each = () => box.until(clock.now());
    // The device starts its song at 5100 ms of the page.
    box.begin(5100);
    run(0.11, each);
    expect(asked).toBe(0);
    // Loading the sounds takes a moment, and the song starts late.
    run(0.3, each);
    const follower = new ClockFollower(
      clock,
      input,
      { now: clock.now, following: () => true },
      asked,
    );
    const player = play(follower);
    player.start();
    run(3, each);
    // Where the device is now, in ticks of the song: 20 ticks to a clock
    const theirs = () => input.positionAt(clock.now())! * (beat / 24);
    expect(player.elapsed(clock.currentTime)).toBeCloseTo(theirs(), 0);
    expect(player.bpm).toBeGreaterThan(125.5);
    expect(player.bpm).toBeLessThan(126.5);
    // It stays there.
    run(8, each);
    expect(Math.abs(player.elapsed(clock.currentTime) - theirs())).toBeLessThan(1.5);
    // Stop of the device reaches the one who holds the transport.
    input.receive([STOP], clock.now());
    expect(stopped).toHaveBeenCalledTimes(1);
    player.stop();
  });

  it('plays as much later than the clock as the delay of the input says', () => {
    const { clock, play, run, beat } = stage();
    const input = new ClockIn();
    const box = device(120, (data, at) => input.receive(data, at));
    const each = () => box.until(clock.now());
    box.begin(5100);
    run(0.3, each);
    let delay = 60;
    const host = { now: clock.now, following: () => true, delay: () => delay };
    const player = play(new ClockFollower(clock, input, host, 0));
    player.start();
    // A beat is half a second.
    const behind = () =>
      (input.positionAt(clock.now())! / 24 - player.elapsed(clock.currentTime) / beat) * 500;
    run(4, each);
    expect(Math.abs(behind() - 60)).toBeLessThan(2);
    delay = -25;
    run(8, each);
    expect(Math.abs(behind() + 25)).toBeLessThan(2);
    player.stop();
  });

  it('keeps the place of a song that was started in the studio and takes tempo and beat', () => {
    const { clock, play, run, beat } = stage();
    const input = new ClockIn();
    const box = device(110, (data, at) => input.receive(data, at));
    const each = () => box.until(clock.now());
    box.begin(5003);
    run(1.33, each);
    // The user starts bar 2 while the device is somewhere in its first bar.
    const player = play(
      new ClockFollower(clock, input, { now: clock.now, following: () => true }),
      4 * beat,
    );
    player.start();
    run(5, each);
    expect(player.bpm).toBeGreaterThan(109.5);
    expect(player.bpm).toBeLessThan(110.5);
    const ours = player.elapsed(clock.currentTime);
    const theirs = input.positionAt(clock.now())! * (beat / 24);
    // On the beat of the device, in a bar of its own
    const apart = (((ours - theirs) % beat) + beat) % beat;
    expect(Math.min(apart, beat - apart)).toBeLessThan(1.5);
    expect(ours).toBeGreaterThan(4 * beat);
    expect(Math.abs(ours - theirs)).toBeGreaterThan(beat / 2);
    player.stop();
  });

  it('plays the tempo of the project again when no input gives the clock', () => {
    const { clock, play, run } = stage();
    const input = new ClockIn();
    const box = device(140, (data, at) => input.receive(data, at));
    const each = () => box.until(clock.now());
    let following = true;
    box.begin(5000);
    const player = play(
      new ClockFollower(clock, input, { now: clock.now, following: () => following }),
    );
    player.start();
    run(2, each);
    expect(player.bpm).toBeGreaterThan(139);
    following = false;
    run(2.1, each);
    expect(player.bpm).toBe(120);
    player.stop();
  });

  it('plays on in the tempo that it has when the clock is lost', () => {
    const { clock, play, run } = stage();
    const input = new ClockIn();
    const box = device(100, (data, at) => input.receive(data, at));
    let connected = true;
    const each = () => connected && box.until(clock.now());
    box.begin(5000);
    const player = play(new ClockFollower(clock, input, { now: clock.now, following: () => true }));
    player.start();
    run(3, each);
    const tempo = player.bpm;
    expect(tempo).toBeGreaterThan(99.5);
    expect(tempo).toBeLessThan(100.5);
    connected = false;
    run(4, each);
    expect(player.bpm).toBe(tempo);
    player.stop();
  });

  it('ends a song that the device has already played past', () => {
    const { clock, play, run, finished } = stage({ end: 2 * 480 });
    const input = new ClockIn();
    const box = device(120, (data, at) => input.receive(data, at));
    const each = () => box.until(clock.now());
    box.begin(5000);
    run(1.5, each);
    // The song of one second starts when the device is a second and a half into its own.
    const player = play(
      new ClockFollower(clock, input, { now: clock.now, following: () => true }, 0),
    );
    player.start();
    run(1.8, each);
    expect(finished).toHaveBeenCalled();
  });
});

describe('a transport whose tempo changes', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the place that plays and goes on faster or slower from there', () => {
    const { play, run, beat } = stage();
    const located: string[] = [];
    const player = play({
      located: (timeline, why) =>
        located.push(`${why} ${Math.round(60 / timeline.secondsPerTick / timeline.ppq)}`),
      stopped: () => located.push('stopped'),
    });
    player.start();
    run(1.05);
    // Two beats in a second at 120 BPM
    expect(player.position()).toBe(2 * beat);
    player.setTempo(60);
    expect(player.position()).toBe(2 * beat);
    expect(player.bpm).toBe(60);
    run(2.05);
    expect(player.position()).toBe(3 * beat);
    // The tempo of now is no change.
    player.setTempo(60);
    player.setTempo(Number.NaN);
    player.setTempo(0);
    expect(located).toEqual(['start 120', 'tempo 60']);
    player.stop();
    player.stop();
    expect(located.at(-1)).toBe('stopped');
    expect(located.filter((line) => line === 'stopped')).toHaveLength(1);
  });

  it('jumps to a place that is given for a time of the audio clock', () => {
    const { clock, play, run, beat } = stage({ end: 4 * 480, loop: true });
    const player = play({ located: () => undefined, stopped: () => undefined });
    player.start();
    run(1);
    // Beat 3 and a half should have played at the time of now. The jump is heard 25 ms later.
    player.align(3.5 * beat, clock.currentTime);
    run(1.025);
    expect(player.elapsed(clock.currentTime)).toBeCloseTo(3.5 * beat + 0.025 * 2 * beat, 6);
    // A loop wraps the place.
    player.align(9 * beat, clock.currentTime);
    run(1.1);
    expect(player.position()).toBeGreaterThanOrEqual(beat);
    expect(player.position()).toBeLessThan(2 * beat);
    player.stop();
  });
});

describe('what the sync menu says', () => {
  const ports = { inputs: [box], outputs: [drums, synth] };
  const state = (sync = NO_SYNC, status: Parameters<typeof syncStatus>[0]['status'] = 'ready') => ({
    status,
    ...ports,
    sync,
  });
  const stopped = { running: false };

  it('tells why there is no sync without Web MIDI or without permission', () => {
    expect(syncStatus(state(NO_SYNC, 'unsupported'), stopped)).toMatchObject({
      text: expect.stringContaining('no Web MIDI'),
      problem: true,
    });
    expect(syncStatus(state(NO_SYNC, 'denied'), stopped).problem).toBe(true);
    expect(syncStatus(state(NO_SYNC, 'failed'), stopped).problem).toBe(true);
    expect(syncStatus(state(NO_SYNC, 'idle'), stopped).problem).toBe(false);
    expect(syncStatus(state(NO_SYNC, 'pending'), stopped).text).toContain('Waiting');
  });

  it('tells where the tempo comes from and where the clock goes', () => {
    expect(syncStatus(state(), stopped)).toEqual({
      text: 'AeonTune keeps the tempo of the project. No output gets the clock.',
      problem: false,
    });
    expect(syncStatus(state({ source: null, outputs: [drums, synth] }), stopped).text).toBe(
      'AeonTune keeps the tempo of the project. Sends the clock to Drum machine, Synth.',
    );
    expect(syncStatus(state({ source: box, outputs: [] }), stopped).text).toBe(
      'Waiting for the clock of Groovebox. Start it on the device. No output gets the clock.',
    );
    expect(
      syncStatus(state({ source: box, outputs: [synth] }), { bpm: 126, running: true }),
    ).toEqual({
      text: 'Follows Groovebox at 126.0 BPM. Sends the clock to Synth.',
      problem: false,
    });
  });

  it('names the devices that are not connected', () => {
    const away = { id: 'in-9', name: 'Sequencer' };
    const gone = { id: 'out-9', name: 'Sampler' };
    expect(syncStatus(state({ source: away, outputs: [drums, gone] }), stopped)).toEqual({
      text: 'Sequencer is not connected. The studio keeps its own tempo until it returns. Sends the clock to Drum machine. Sampler is not connected.',
      problem: true,
    });
  });
});
