import { describe, expect, it } from 'vitest';
import {
  findPort,
  loadPorts,
  MAX_REMEMBERED_TRACKS,
  NO_PORTS,
  parsePorts,
  PORTS_KEY,
  rememberPorts,
  savePorts,
  trackPorts,
} from './ports.js';
import { FakeStorage } from './fakes.js';

const synth = { id: 'out-1', name: 'Synth' };
const keys = { id: 'in-1', name: 'Keys' };

describe('MIDI ports that the browser remembers', () => {
  it('remembers the ports of a track and uses the last output for a track without a choice', () => {
    let memory = rememberPorts(NO_PORTS, 'song/bass', { output: synth });
    memory = rememberPorts(memory, 'song/bass', { input: keys, omni: true });
    expect(trackPorts(memory, 'song/bass')).toEqual({ output: synth, input: keys, omni: true });
    // A new MIDI track starts on the output that was chosen last, and listens to nothing.
    expect(trackPorts(memory, 'song/lead')).toEqual({ output: synth, input: null, omni: false });
    // None is a choice too, and it does not change the output of new tracks.
    memory = rememberPorts(memory, 'song/bass', { output: null, omni: false });
    expect(trackPorts(memory, 'song/bass')).toEqual({ output: null, input: keys, omni: false });
    expect(trackPorts(memory, 'song/lead').output).toEqual(synth);
    expect(memory.tracks['song/bass']).toEqual({ output: null, input: keys });
  });

  it('stores IDs, names and switches and nothing else, under one key of the browser', () => {
    const storage = new FakeStorage();
    const memory = rememberPorts(NO_PORTS, 'song/bass', { output: synth, input: keys });
    savePorts(storage, memory);
    expect([...storage.items.keys()]).toEqual([PORTS_KEY]);
    expect(JSON.parse(storage.items.get(PORTS_KEY)!)).toEqual({
      tracks: { 'song/bass': { output: synth, input: keys } },
      lastOutput: synth,
    });
    expect(loadPorts(storage)).toEqual(memory);
    expect(loadPorts(undefined)).toEqual(NO_PORTS);
    // A browser that refuses storage keeps the choice for the visit.
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadPorts(blocked)).toEqual(NO_PORTS);
    expect(() => savePorts(blocked, memory)).not.toThrow();
  });

  it('forgets damaged data and unknown fields', () => {
    for (const json of [null, '', '{', '[]', '7', '{"tracks":[]}', '{"tracks":{"a":7}}'])
      expect(parsePorts(json)).toEqual(NO_PORTS);
    const parsed = parsePorts(
      JSON.stringify({
        tracks: {
          a: {
            output: { id: 'x', name: 'X', serial: 'secret' },
            input: { name: 'no id' },
            omni: 1,
          },
          b: { output: null, input: { id: 'y' }, omni: true, notes: [60] },
          c: { output: { id: '' } },
        },
        lastOutput: { id: 'x'.repeat(201), name: 'too long' },
        account: 'someone',
      }),
    );
    expect(parsed).toEqual({
      tracks: {
        a: { output: { id: 'x', name: 'X' } },
        b: { output: null, input: { id: 'y', name: 'y' }, omni: true },
      },
    });
  });

  it('keeps the newest tracks and forgets the oldest beyond its limit', () => {
    let memory = NO_PORTS;
    for (let index = 0; index < MAX_REMEMBERED_TRACKS + 5; index++)
      memory = rememberPorts(memory, `song/${index}`, { output: synth });
    memory = rememberPorts(memory, 'song/7', { input: keys });
    const kept = Object.keys(memory.tracks);
    expect(kept).toHaveLength(MAX_REMEMBERED_TRACKS);
    expect(kept.at(-1)).toBe('song/7');
    expect(kept[0]).toBe('song/5');
    expect(kept).not.toContain('song/4');
    expect(parsePorts(JSON.stringify(memory))).toEqual(memory);
  });

  it('finds a port again by its ID, or by its name after the device got a new ID', () => {
    const ports = [
      { id: 'a', name: 'Synth' },
      { id: 'b', name: 'Synth' },
      { id: 'c', name: 'Drums' },
    ];
    expect(findPort(ports, { id: 'b', name: 'Synth' })).toBe(ports[1]);
    expect(findPort(ports, { id: 'gone', name: 'Drums' })).toBe(ports[2]);
    expect(findPort(ports, { id: 'gone', name: 'Synth' })).toBe(ports[0]);
    expect(findPort(ports, { id: 'gone', name: 'Organ' })).toBeUndefined();
    expect(findPort(ports, null)).toBeUndefined();
    expect(findPort(ports, undefined)).toBeUndefined();
  });
});
