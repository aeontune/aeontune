import { describe, expect, it } from 'vitest';
import { voices } from '../drum-sounds.js';
import { beatLoop, BEATS } from './tr808-beats.js';

const RATE = 8000;
const sound = (samples: number[], level = 1) => ({
  buffer: { getChannelData: () => Float32Array.from(samples) },
  level,
});
const pitch = (id: string) => voices.find((voice) => voice.id === id)!.pitches[0];

describe('beats of the listening page', () => {
  it('play every sound of the TR-808 between them, in rows of two bars', () => {
    const played = new Set(BEATS.flatMap(({ rows }) => Object.keys(rows)));
    const machine = voices.filter(({ levels }) => levels['TR-808'] !== undefined);
    expect([...played].sort()).toEqual(machine.map(({ id }) => id).sort());
    for (const { rows } of BEATS)
      for (const row of Object.values(rows)) expect(row).toMatch(/^[xo.]{32}$/);
  });

  it('adds each hit at its step and at its level', () => {
    const beat = { name: 'Test', tempo: 120, rows: { BD: 'x.o.' } };
    const loop = beatLoop(beat, new Map([[pitch('BD'), sound([1, 0.5], 0.5)]]), RATE);
    // A sixteenth at 120 beats per minute is an eighth of a second
    expect(loop).toHaveLength(4000);
    expect([...loop.subarray(0, 3)]).toEqual([0.5, 0.25, 0]);
    expect([...loop.subarray(2000, 2003)]).toEqual([0.25, 0.125, 0]);
  });

  it('brings what rings past the end back at the start', () => {
    const beat = { name: 'Test', tempo: 120, rows: { BD: '...x' } };
    const long = Array.from({ length: 1500 }, () => 1);
    const loop = beatLoop(beat, new Map([[pitch('BD'), sound(long)]]), RATE);
    expect(loop[3999]).toBe(1);
    expect(loop[0]).toBe(1);
    expect(loop[499]).toBe(1);
    expect(loop[500]).toBe(0);
  });

  it('closes an open hat at the next closed one, also around the end of the loop', () => {
    const beat = { name: 'Test', tempo: 120, rows: { CH: 'x...', OH: '..x.' } };
    const long = Array.from({ length: 6000 }, () => 1);
    const sounds = new Map([
      [pitch('CH'), sound([0])],
      [pitch('OH'), sound(long)],
    ]);
    const loop = beatLoop(beat, sounds, RATE);
    expect(loop[2000]).toBe(1);
    expect(loop[3999]).toBe(1);
    // The closed hat is two steps later, at the start of the loop: the open one fades in 5 ms
    expect(loop[20]).toBeCloseTo(0.5, 6);
    expect(loop[40]).toBe(0);
    expect(loop[1999]).toBe(0);
  });

  it('leaves out a sound that the kit does not have', () => {
    const beat = { name: 'Test', tempo: 120, rows: { BD: 'x...' } };
    expect(beatLoop(beat, new Map(), RATE).every((value) => value === 0)).toBe(true);
  });
});
