import { describe, expect, it } from 'vitest';
import { takeFrameRange } from './take-range.js';

describe('recorded take ranges', () => {
  const range = (pass: number, latency = 0.01) =>
    takeFrameRange({
      firstTime: 11,
      firstBoundary: 10,
      period: 2,
      pass,
      latency,
      sampleRate: 48_000,
    });

  it('starts a mid-loop take at its first sample after latency compensation', () => {
    expect(range(0)).toEqual({ from: 480, limit: 48_480 });
  });

  it('gives adjacent passes the same exact boundary, even when the pump skips cycles', () => {
    expect(range(1).from).toBe(range(0).limit);
    expect(range(3).from).toBe(range(2).limit);
    expect(range(3).limit - range(3).from).toBe(96_000);
  });

  it('starts the next take at the cutoff when stopping exactly at wrap', () => {
    expect(range(1, 0).from).toBe(48_000);
    expect(range(0, 0).limit).toBe(48_000);
  });
});
