import { describe, expect, it, vi } from 'vitest';
import { FakeAccess, fakeBrowser, FakeInput, FakeOutput } from './fakes.js';
import { MidiHub } from './hub.js';
import { PORTS_KEY } from './ports.js';

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;

/** A computer with a synth, a drum machine and a keyboard, and a project with two MIDI tracks */
async function studio(options?: Parameters<typeof fakeBrowser>[1]) {
  const synth = new FakeOutput('out-1', 'Synth');
  const drums = new FakeOutput('out-2', 'Drum machine');
  const keys = new FakeInput('in-1', 'Keys');
  const access = new FakeAccess([synth, drums, keys]);
  const browser = fakeBrowser(access, options);
  const hub = new MidiHub(browser.environment);
  const routes = [
    { trackId: 'bass', channel: 2 },
    { trackId: 'drums', channel: 10 },
  ];
  hub.open('song', routes);
  return { synth, drums, keys, access, hub, routes, ...browser };
}

describe('permission to use MIDI devices', () => {
  it('asks the browser for nothing until the user does', async () => {
    const { hub, asked } = await studio();
    expect(hub.snapshot().status).toBe('idle');
    // Opening a project with MIDI tracks looks up the permission and does not ask for it.
    await hub.resume();
    expect(asked).toEqual([]);
    expect(hub.snapshot()).toMatchObject({ status: 'idle', outputs: [], inputs: [] });
    expect(hub.output(hub.slot('bass'))).toBeUndefined();
  });

  it('lists the ports after the user connects', async () => {
    const { hub, asked } = await studio();
    const seen: string[] = [];
    hub.subscribe(() => seen.push(hub.snapshot().status));
    const asking = hub.request();
    expect(hub.snapshot().status).toBe('pending');
    // A second click while the browser asks does not ask again.
    void hub.request();
    await asking;
    expect(asked).toEqual(['access']);
    expect(seen).toContain('pending');
    expect(hub.snapshot()).toMatchObject({
      status: 'ready',
      outputs: [
        { id: 'out-1', name: 'Synth' },
        { id: 'out-2', name: 'Drum machine' },
      ],
      inputs: [{ id: 'in-1', name: 'Keys' }],
    });
    await hub.request();
    expect(asked).toEqual(['access']);
  });

  it('connects without a question where MIDI is already allowed for the site', async () => {
    const { hub, asked } = await studio({ permission: 'granted' });
    await hub.resume();
    expect(asked).toEqual(['access']);
    expect(hub.snapshot().status).toBe('ready');
  });

  it('shows a refusal and lets the user try again', async () => {
    const blocked = await studio({ permission: 'denied' });
    await blocked.hub.resume();
    expect(blocked.asked).toEqual([]);
    expect(blocked.hub.snapshot().status).toBe('denied');

    const refused = await studio({ answer: 'refuse' });
    await refused.hub.request();
    expect(refused.hub.snapshot().status).toBe('denied');
    await refused.hub.request();
    expect(refused.asked).toEqual(['access', 'access']);

    const broken = await studio({ answer: 'break' });
    await broken.hub.request();
    expect(broken.hub.snapshot().status).toBe('failed');
  });

  it('reports a browser without Web MIDI and stays silent there', async () => {
    const hub = new MidiHub({});
    expect(hub.snapshot().status).toBe('unsupported');
    await hub.resume();
    await hub.request();
    expect(hub.snapshot().status).toBe('unsupported');
    hub.open('song', [{ trackId: 'bass', channel: 1 }]);
    expect(() => hub.choose('bass', { output: { id: 'x', name: 'X' } })).not.toThrow();
    expect(hub.output(hub.slot('bass'))).toBeUndefined();
    expect(() => hub.panic('bass')).not.toThrow();
  });

  it('survives a browser whose permission lookup fails', async () => {
    const access = new FakeAccess();
    const hub = new MidiHub({
      requestAccess: () => Promise.resolve(access),
      permission: () => Promise.reject(new TypeError('unknown permission')),
    });
    await hub.resume();
    expect(hub.snapshot().status).toBe('idle');
  });
});

describe('ports of a MIDI track', () => {
  it('remembers them in this browser by project and track, as names and IDs only', async () => {
    const { hub, synth, drums, storage } = await studio();
    await hub.request();
    hub.choose('bass', { output: { id: 'out-1', name: 'Synth' } });
    hub.choose('drums', { output: { id: 'out-2', name: 'Drum machine' } });
    hub.choose('bass', { input: { id: 'in-1', name: 'Keys' } });
    expect(hub.output(hub.slot('bass'))).toBe(synth);
    expect(hub.output(hub.slot('drums'))).toBe(drums);
    expect([...storage.items.keys()]).toEqual([PORTS_KEY]);
    expect(JSON.parse(storage.items.get(PORTS_KEY)!)).toEqual({
      tracks: {
        'song/drums': { output: { id: 'out-2', name: 'Drum machine' } },
        'song/bass': {
          output: { id: 'out-1', name: 'Synth' },
          input: { id: 'in-1', name: 'Keys' },
        },
      },
      lastOutput: { id: 'out-2', name: 'Drum machine' },
    });

    // Another project with a track of the same ID has its own ports.
    hub.open('other', [{ trackId: 'bass', channel: 1 }]);
    expect(hub.portsOf('bass')).toEqual({
      output: { id: 'out-2', name: 'Drum machine' },
      input: null,
      omni: false,
    });
    // A track that is not in the open project sends nowhere.
    expect(hub.output(hub.slot('drums'))).toBeUndefined();

    // A later visit finds the choices again.
    const later = new MidiHub({ storage, requestAccess: () => Promise.reject(new Error()) });
    later.open('song', [{ trackId: 'bass', channel: 2 }]);
    expect(later.portsOf('bass').input).toEqual({ id: 'in-1', name: 'Keys' });
  });

  it('follows devices that are plugged in and out, and finds one again by its name', async () => {
    const { hub, access, synth } = await studio();
    await hub.request();
    hub.choose('bass', { output: { id: 'out-1', name: 'Synth' } });
    const changes = vi.fn();
    hub.subscribe(changes);

    access.unplug(synth);
    expect(hub.snapshot().outputs).toEqual([{ id: 'out-2', name: 'Drum machine' }]);
    expect(hub.output(hub.slot('bass'))).toBeUndefined();
    // The choice stays, so the module can name the device that is missing.
    expect(hub.portsOf('bass').output).toEqual({ id: 'out-1', name: 'Synth' });
    expect(changes).toHaveBeenCalledTimes(1);

    // The same device comes back on another socket with a new ID.
    const again = new FakeOutput('out-9', 'Synth');
    access.plug(again);
    expect(hub.snapshot().outputs.map(({ id }) => id)).toEqual(['out-2', 'out-9']);
    expect(hub.output(hub.slot('bass'))).toBe(again);

    // A port that only opens or closes changes no list.
    access.onstatechange?.({});
    expect(changes).toHaveBeenCalledTimes(2);

    const nameless = new FakeOutput('out-7', '');
    access.plug(nameless);
    expect(hub.snapshot().outputs.at(-1)).toEqual({ id: 'out-7', name: 'MIDI device' });
  });

  it('ends everything on the output and channel of a track on Panic', async () => {
    const { hub, drums } = await studio();
    await hub.request();
    hub.choose('drums', { output: { id: 'out-2', name: 'Drum machine' } });
    hub.panic('drums');
    expect(drums.log()).toEqual(['cc 64 0 ch10', 'cc 123 0 ch10', 'cc 120 0 ch10']);
  });
});

describe('input of a MIDI track', () => {
  async function playing() {
    const all = await studio();
    await all.hub.request();
    all.hub.choose('bass', { output: { id: 'out-1', name: 'Synth' } });
    all.hub.choose('drums', { output: { id: 'out-2', name: 'Drum machine' } });
    return all;
  }

  it('listens only to the inputs that a track uses', async () => {
    const { hub, keys, access } = await playing();
    expect(keys.onmidimessage).toBeNull();
    hub.choose('bass', { input: { id: 'in-1', name: 'Keys' } });
    expect(keys.onmidimessage).not.toBeNull();
    const pads = new FakeInput('in-2', 'Pads');
    access.plug(pads);
    expect(pads.onmidimessage).toBeNull();
    hub.choose('bass', { input: null });
    expect(keys.onmidimessage).toBeNull();
    expect(keys.closed).toBe(1);
  });

  it('plays the channel of the track through to its output', async () => {
    const { hub, keys, synth, drums } = await playing();
    hub.choose('bass', { input: { id: 'in-1', name: 'Keys' } });
    keys.play(NOTE_ON | 1, 48, 90);
    keys.play(0xe0 | 1, 0, 80);
    keys.play(NOTE_OFF | 1, 48, 0);
    // Another channel, a running status byte and the clock of the device do not pass.
    keys.play(NOTE_ON | 0, 50, 90);
    keys.play(50, 90);
    keys.play(0xf8);
    keys.play(0xf0, 1, 2, 0xf7);
    expect(synth.log()).toEqual(['on 48 90 ch2', 'bend 0 80 ch2', 'off 48 ch2']);
    expect(synth.sent.every(({ at }) => at === undefined)).toBe(true);
    expect(drums.sent).toEqual([]);
  });

  it('plays every channel through on the channel of the track where the user asks for it', async () => {
    const { hub, keys, drums } = await playing();
    hub.choose('drums', { input: { id: 'in-1', name: 'Keys' }, omni: true });
    keys.play(NOTE_ON | 0, 36, 127);
    keys.play(NOTE_ON | 0, 36, 0);
    expect(drums.log()).toEqual(['on 36 127 ch10', 'on 36 0 ch10']);
  });

  it('lifts held keys and the pedal when the ports, the channel or the project change', async () => {
    const { hub, keys, synth, drums, routes } = await playing();
    const hold = () => {
      keys.play(NOTE_ON | 1, 48, 90);
      keys.play(0xb0 | 1, 64, 127);
    };
    hub.choose('bass', { input: { id: 'in-1', name: 'Keys' } });

    // Another output: the note off goes where the note on went.
    hold();
    hub.choose('bass', { output: { id: 'out-2', name: 'Drum machine' } });
    expect(synth.log().slice(-2)).toEqual(['off 48 ch2', 'cc 64 0 ch2']);
    expect(drums.sent).toEqual([]);
    // The key is still down on the keyboard. Lifting it sends nothing more to the old output.
    keys.play(NOTE_OFF | 1, 48, 0);
    expect(synth.sent).toHaveLength(4);
    hub.choose('bass', { output: { id: 'out-1', name: 'Synth' } });
    synth.sent.length = 0;
    drums.sent.length = 0;

    // Another channel of the track
    hold();
    hub.open('song', [{ trackId: 'bass', channel: 5 }, routes[1]]);
    expect(synth.log().slice(-2)).toEqual(['off 48 ch2', 'cc 64 0 ch2']);
    keys.play(NOTE_ON | 4, 50, 70);
    expect(synth.log().at(-1)).toBe('on 50 70 ch5');

    // The track leaves the project, or the project closes.
    hub.open('song', [routes[1]]);
    expect(synth.log().at(-1)).toBe('off 50 ch5');
    expect(keys.onmidimessage).toBeNull();
    hub.open('song', routes);
    hold();
    hub.close();
    expect(synth.log().slice(-2)).toEqual(['off 48 ch2', 'cc 64 0 ch2']);
    expect(keys.onmidimessage).toBeNull();
  });

  it('lifts held keys when the keyboard is unplugged or the page goes away', async () => {
    const { hub, keys, synth, access } = await playing();
    hub.choose('bass', { input: { id: 'in-1', name: 'Keys' } });
    keys.play(NOTE_ON | 1, 48, 90);
    access.unplug(keys);
    expect(synth.log()).toEqual(['on 48 90 ch2', 'off 48 ch2']);
    expect(keys.onmidimessage).toBeNull();

    // It is heard again when it returns, without a new choice.
    const again = new FakeInput('in-5', 'Keys');
    access.plug(again);
    again.play(NOTE_ON | 1, 52, 90);
    hub.releaseAll();
    expect(synth.log().slice(2)).toEqual(['on 52 90 ch2', 'off 52 ch2']);
    // A released pedal is not lifted again.
    again.play(0xb0 | 1, 64, 127);
    again.play(0xb0 | 1, 64, 0);
    synth.sent.length = 0;
    hub.releaseAll();
    expect(synth.sent).toEqual([]);
  });

  it('plays nothing through without an output and does not fail on one that went away', async () => {
    const { hub, keys, synth, access } = await playing();
    hub.choose('bass', { input: { id: 'in-1', name: 'Keys' }, output: null });
    keys.play(NOTE_ON | 1, 48, 90);
    expect(synth.sent).toEqual([]);
    hub.choose('bass', { output: { id: 'out-1', name: 'Synth' } });
    keys.play(NOTE_ON | 1, 48, 90);
    access.unplug(synth);
    expect(() => keys.play(NOTE_OFF | 1, 48, 0)).not.toThrow();
    expect(() => hub.releaseAll()).not.toThrow();
  });
});

describe('studio recording keyboard', () => {
  it('delivers the chosen keyboard events and signals disconnection without changing ports', async () => {
    const { hub, keys, access } = await studio();
    const other = new FakeInput('in-2', 'Other keys');
    access.plug(other);
    await hub.request();
    const messages = vi.fn();
    const disconnected = vi.fn();
    const detach = hub.listenKeyboard(
      keys.id,
      (data, at) => messages([...Array.from(data)], at),
      disconnected,
    );
    other.play(NOTE_ON, 48, 90);
    keys.stamped(1000, NOTE_ON, 60, 100);
    expect(messages.mock.calls).toEqual([[[NOTE_ON, 60, 100], 1000]]);
    access.unplug(keys);
    expect(disconnected).toHaveBeenCalledOnce();
    other.play(NOTE_OFF, 60, 0);
    expect(messages).toHaveBeenCalledOnce();
    detach();
    access.plug(keys);
    keys.play(NOTE_ON, 67, 100);
    expect(messages).toHaveBeenCalledOnce();
  });
});
