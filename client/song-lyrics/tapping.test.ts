import { describe, expect, it } from 'vitest';
import { readRows } from '../../shared/song-lyrics.js';
import { heardTime } from './heard-time.js';
import { tapEnd, tapLine, tappedLyrics } from './tapping.js';
import type { Taps } from './tapping.js';

const BAR = 1920;
const rows = readRows('[Intro]\n[Verse]\nTin moon\nSlow water\n[Chorus]\nPaper boats');
let count = 0;
const newId = (prefix: string) => `${prefix}-${count++}`;
const project = { ppq: 480 as const, durationTicks: 32 * BAR };

describe('tap timing', () => {
  it('starts the lines in order and ends one before a pause', () => {
    let taps: Taps = [];
    taps = tapLine(taps, 100, 3);
    taps = tapEnd(taps, 900);
    taps = tapLine(taps, 1500, 3);
    taps = tapLine(taps, 3900, 3);
    expect(tapLine(taps, 9000, 3)).toBe(taps);
    const { lines, sections } = tappedLyrics(project, rows, taps, newId);
    expect(
      lines.map(({ text, startTick, durationTicks }) => [text, startTick, durationTicks]),
    ).toEqual([
      ['Tin moon', 100, 800],
      ['Slow water', 1500, 2400],
      // The last line has no tapped end.
      ['Paper boats', 3900, 4 * BAR],
    ]);
    expect(sections.map(({ label, startTick }) => [label, startTick])).toEqual([
      ['Verse', 0],
      ['Chorus', 2 * BAR],
    ]);
  });

  it('refuses a tap before the last one, and drops an end that the next line passes', () => {
    const taps: Taps = [{ start: 1000, end: 3000 }];
    expect(tapLine(taps, 1000, 3)).toBe(taps);
    expect(tapEnd(taps, 500)).toBe(taps);
    expect(tapLine(taps, 2000, 3)).toEqual([{ start: 1000 }, { start: 2000 }]);
    expect(tapEnd([], 500)).toEqual([]);
  });

  it('keeps the lines that have a time, and ends them inside the project', () => {
    const taps: Taps = [{ start: project.durationTicks - 200 }];
    const { lines, sections } = tappedLyrics(project, rows, taps, newId);
    expect(lines).toMatchObject([{ text: 'Tin moon', durationTicks: 200 }]);
    expect(sections.map(({ label }) => label)).toEqual(['Verse']);
  });
});

describe('the time that is heard', () => {
  const clock = { currentTime: 10, outputLatency: 0.2, baseLatency: 0.01, state: 'running' };
  it('is behind the audio clock by the latency and the age of the key press', () => {
    expect(heardTime(clock, 5000)).toBeCloseTo(9.8);
    expect(heardTime(clock, 5000, 4950)).toBeCloseTo(9.75);
    expect(heardTime({ ...clock, outputLatency: undefined }, 5000)).toBeCloseTo(9.99);
    expect(heardTime({ currentTime: 10, state: 'running' }, 5000)).toBe(10);
  });
  it('does not depend on the time of the press while the clock is paused', () => {
    expect(heardTime({ ...clock, state: 'suspended' }, 5000, 4000)).toBeCloseTo(9.8);
  });
});
