import { describe, expect, it } from 'vitest';
import { arpeggiate, defaultArpeggio, monophonic } from '../shared/articulation.js';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { compileProject } from '../shared/project.js';
import { playbackEvents } from './preview.js';

const note = (pitch: number, tick = 0, duration = 960) => ({
  pitch,
  tick,
  duration,
  velocity: 100,
});
const chord = [note(67), note(60), note(64)];
const range = { start: 0, end: 960, loop: true };

describe('tempo-synced arpeggio', () => {
  it.each([
    ['up', [60, 64, 67, 60, 64, 67, 60, 64]],
    ['down', [67, 64, 60, 67, 64, 60, 67, 64]],
    ['up-down', [60, 64, 67, 64, 60, 64, 67, 64]],
  ] as const)('plays %s in pitch order and keeps phase on seek', (direction, pitches) => {
    const settings = { ...defaultArpeggio, direction };
    const all = [...arpeggiate(chord, 480, range, settings)];
    expect(all.map((n) => n.pitch)).toEqual(pitches);
    expect(all.map((n) => n.tick)).toEqual([0, 120, 240, 360, 480, 600, 720, 840]);
    expect([...arpeggiate(chord, 480, { ...range, start: 360 }, settings)]).toEqual(all.slice(3));
    expect([...arpeggiate(chord, 480, range, settings)]).toEqual(all);
  });
  it('respects gate, rests, phrase restarts and releases at the loop edge', () => {
    const notes = [note(60, 0, 500), note(64, 0, 500), note(60, 715), note(64, 715)];
    expect([
      ...arpeggiate(
        notes,
        480,
        { start: 0, end: 770 },
        { ...defaultArpeggio, division: 8, gate: 50 },
      ),
    ]).toEqual([note(60, 0, 120), note(64, 240, 120), note(60, 480, 20), note(60, 720, 50)]);
  });
  it('expands octaves within MIDI bounds and skips empty time at 960 PPQ', () => {
    const start = 240 * 100000;
    const notes = [note(103, start), note(115, start)];
    const events = [
      ...arpeggiate(notes, 960, { start: 0, end: start + 960 }, { ...defaultArpeggio, octaves: 3 }),
    ];
    expect(events.map((n) => n.pitch)).toEqual([103, 115, 127, 103]);
    expect(events[1].tick).toBe(start + 240);
  });
  it('leaves drums and the original notes intact when switching presets', () => {
    const song = compileProject(composeProject(DEFAULT_BRIEF, 'fixture'));
    song.tracks = [
      { id: 'pad', name: 'Pad', channel: 1, notes: chord },
      { id: 'kick', name: 'Kick', channel: 9, notes: [note(36)] },
    ];
    const channel = { preset: 'arp' as const, gain: 1, pan: 0, solo: false, muted: false };
    const original = structuredClone(song);
    const events = playbackEvents(song, range, [channel, channel]);
    expect(events.filter((e) => e.track === 0)).toHaveLength(8);
    expect(events.filter((e) => e.track === 1)).toHaveLength(1);
    expect(playbackEvents(song, range, [{ ...channel, preset: 'deep' }, channel])).toHaveLength(4);
    expect(song).toEqual(original);
  });
});

describe('acid bass', () => {
  it('keeps the highest simultaneous pitch and slides only for overlapping notes', () => {
    const input = [note(36), note(40), note(38), note(43, 240, 120), note(45, 360, 120)];
    const original = structuredClone(input);
    expect([...monophonic(input, 960)]).toEqual([
      note(40, 0, 240),
      { ...note(43, 240, 120), slideFrom: 40 },
      note(45, 360, 120),
    ]);
    expect(input).toEqual(original);
  });
});
