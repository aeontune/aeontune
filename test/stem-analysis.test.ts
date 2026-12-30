import { describe, expect, it } from 'vitest';
import {
  analyzeStems,
  barLines,
  changes,
  clock,
  findDownbeat,
  report,
} from '../tools/stem-analysis.js';
import type { Stem } from '../tools/stem-analysis.js';

const RATE = 8000;
const BPM = 120;
const BEAT = 60 / BPM;
const BARS = 16;

/** Chords of C major, one for each bar */
const CHORDS = [
  [48, 52, 55],
  [45, 48, 52],
  [41, 45, 48],
  [43, 47, 50],
];

/**
 * A song whose bar 1 starts at `start` seconds: a click on every beat, a chord that changes on
 * every bar and a bass that plays from bar 5 to bar 12.
 */
function song(start: number): Stem[] {
  const total = Math.round((start + BARS * 4 * BEAT) * RATE);
  const drums = new Float32Array(total);
  const keys = new Float32Array(total);
  const bass = new Float32Array(total);
  for (let beat = -4; beat < BARS * 4; beat += 1) {
    const from = Math.round((start + beat * BEAT) * RATE);
    for (let i = 0; i < 400; i += 1)
      if (from + i >= 0 && from + i < total)
        drums[from + i] = 0.6 * Math.exp(-i / 80) * Math.sin(i * 1.3);
  }
  for (let i = Math.max(0, Math.round(start * RATE)); i < total; i += 1) {
    const time = i / RATE - start;
    const bar = Math.floor(time / (4 * BEAT));
    const chord = CHORDS[bar % 4];
    const tone = (pitch: number) => Math.sin(2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) * time);
    keys[i] = 0.08 * chord.reduce((sum, pitch) => sum + tone(pitch), 0);
    if (bar >= 4 && bar < 12) bass[i] = 0.2 * tone(chord[0] - 12);
  }
  return [
    { name: '2 Drums', samples: drums },
    { name: '3 Bass', samples: bass },
    { name: '5 Keyboard', samples: keys },
  ];
}

describe('stem analysis', () => {
  it('finds the tempo, the bar lines and the key of a song that starts late', () => {
    // Bar 1 is two beats and 130 ms into the recording.
    const { grid, downbeat, bars, keys, drift } = analyzeStems(
      song(2 * BEAT + 0.13),
      RATE,
      BPM + 1,
    );
    expect(grid.bpm).toBeCloseTo(BPM, 1);
    expect(downbeat).toMatchObject({ beat: 2, clear: true });
    expect(Math.abs(bars.start - (2 * BEAT + 0.13))).toBeLessThan(0.02);
    expect(bars.count).toBe(BARS);
    expect(keys[0].key).toBe('C major');
    for (const { ms } of drift) expect(Math.abs(ms ?? 0)).toBeLessThan(15);
  });

  it('puts the first beat at 0 and not a beat later when a song starts at once', () => {
    const { bars } = analyzeStems(song(0), RATE, BPM);
    expect(Math.abs(bars.start)).toBeLessThan(0.03);
    expect(bars.count).toBe(BARS);
  });

  it('tells where a stem comes in and drops out', () => {
    const analysis = analyzeStems(song(0.1), RATE, BPM);
    expect(analysis.changes).toEqual([
      { bar: 5, starts: ['3 Bass'], stops: [] },
      { bar: 13, starts: [], stops: ['3 Bass'] },
    ]);
    const text = report('Test song', BPM, analysis);
    expect(text).toContain('# Test song');
    expect(text).toMatch(/bar {3}5 {2}0:08\.1 {2}\+3 Bass/);
  });

  it('takes the bar line that it is given', () => {
    const { downbeat, bars } = analyzeStems(song(0.1), RATE, BPM, 3);
    expect(downbeat).toMatchObject({ beat: 3, clear: true });
    expect(bars.start).toBeCloseTo(0.1 + 3 * BEAT, 1);
  });

  it('says that the bar line is unclear when no harmony changes', () => {
    const still = Array.from({ length: 32 }, () => new Float64Array(12).fill(1));
    expect(findDownbeat(still).clear).toBe(false);
  });

  it('leaves out a stem that sounds or rests for one bar only', () => {
    const levels = [-60, -60, -20, -60, -60, -20, -20, -20];
    expect(changes([{ name: 'Brass', levels }])).toEqual([
      { bar: 6, starts: ['Brass'], stops: [] },
    ]);
  });

  it('counts whole bars and writes minutes without 60 seconds', () => {
    expect(barLines({ bpm: 120, firstBeat: 0.5 }, 1, 9.1)).toEqual({
      start: 1,
      length: 2,
      count: 4,
    });
    expect(clock(59.97)).toBe('1:00.0');
  });

  it('refuses a song without stems', () => {
    expect(() => analyzeStems([], RATE, BPM)).toThrow('no stems');
  });
});
