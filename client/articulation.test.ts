import { describe, expect, it } from 'vitest';
import { arpeggiate, defaultArpeggio, monophonic } from '../shared/articulation.js';
import { composeProject, DEFAULT_BRIEF } from '../shared/music.js';
import { compileProject } from '../shared/project.js';
import type { InstrumentEngine } from './engines/engine.js';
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
  it('plays a random order that depends only on the seed and the step', () => {
    const bars = { start: 0, end: 480 * 8, loop: true };
    const held = [60, 64, 67, 72].map((pitch) => note(pitch, 0, bars.end));
    const settings = { ...defaultArpeggio, direction: 'random' as const, seed: 7 };
    const all = [...arpeggiate(held, 480, bars, settings)];
    expect(all).toHaveLength(32);
    expect(new Set(all.map((n) => n.pitch))).toEqual(new Set([60, 64, 67, 72]));
    expect(all.map((n) => n.tick)).toEqual(all.map((_, index) => index * 120));
    // The same notes on every pass and from every seek, and other notes with another seed
    expect([...arpeggiate(held, 480, bars, settings)]).toEqual(all);
    expect([...arpeggiate(held, 480, { ...bars, start: 1200 }, settings)]).toEqual(all.slice(10));
    const other = [...arpeggiate(held, 480, bars, { ...settings, seed: 8 })];
    expect(other.map((n) => n.pitch)).not.toEqual(all.map((n) => n.pitch));
    const unseeded = { ...defaultArpeggio, direction: 'random' as const };
    expect([...arpeggiate(held, 480, bars, unseeded)]).toEqual([
      ...arpeggiate(held, 480, bars, { ...unseeded, seed: 0 }),
    ]);
    // Not an order that goes round: few notes follow themselves, and every note leads to others.
    const repeats = all.filter((n, index) => index > 0 && n.pitch === all[index - 1].pitch);
    expect(repeats.length).toBeLessThan(4);
    const after60 = all.filter((_, index) => index > 0 && all[index - 1].pitch === 60);
    expect(new Set(after60.map((n) => n.pitch)).size).toBeGreaterThan(1);
    // One held note has nothing to choose from.
    const single = [...arpeggiate([note(60)], 480, range, settings)];
    expect(single.map((n) => n.pitch)).toEqual(Array(8).fill(60));
  });
  it.each([
    [4, [0, 480]],
    [8, [0, 240, 480, 720]],
    [12, [0, 160, 320, 480, 640, 800]],
    [16, [0, 120, 240, 360, 480, 600, 720, 840]],
    [24, [0, 80, 160, 240, 320, 400, 480, 560, 640, 720, 800, 880]],
    [32, [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660, 720, 780, 840, 900]],
  ] as const)('steps %i times in a whole note, triplets included', (division, ticks) => {
    const settings = { ...defaultArpeggio, division, gate: 50 };
    const steps = [...arpeggiate(chord, 480, range, settings)];
    expect(steps.map((n) => n.tick)).toEqual(ticks);
    expect(new Set(steps.map((n) => n.duration))).toEqual(new Set([960 / division]));
    expect(steps.map((n) => n.pitch).slice(0, 2)).toEqual([60, 64]);
    // The steps stay whole ticks at the finer resolution as well.
    const long = chord.map((n) => ({ ...n, duration: 1920 }));
    const fine = [...arpeggiate(long, 960, { ...range, end: 1920 }, settings)];
    expect(fine.map((n) => n.tick)).toEqual(ticks.map((tick) => tick * 2));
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
    const plain = { preset: 'pluck' as const, gain: 1, pan: 0, solo: false, muted: false };
    const engine = { arpeggio: () => defaultArpeggio } as unknown as InstrumentEngine;
    const channel = { ...plain, engine: { engine, values: {} } };
    const original = structuredClone(song);
    const events = playbackEvents(song, range, [channel, channel]);
    expect(events.filter((e) => e.track === 0)).toHaveLength(8);
    expect(events.filter((e) => e.track === 1)).toHaveLength(1);
    expect(playbackEvents(song, range, [plain, channel])).toHaveLength(4);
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
