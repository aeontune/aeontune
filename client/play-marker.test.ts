import { describe, expect, it } from 'vitest';
import { barAndBeat, markerStep, markerTick } from './play-marker.js';

const PPQ = 480;
const BAR = PPQ * 4;

describe('place of the play marker', () => {
  it('goes to the nearest beat of a wide bar and stays inside the song', () => {
    const duration = 8 * BAR;
    expect(markerTick(0, 80, PPQ, duration)).toBe(0);
    expect(markerTick(80 * 4 + 22, 80, PPQ, duration)).toBe(4 * BAR + PPQ);
    expect(markerTick(80 * 4 + 31, 80, PPQ, duration)).toBe(4 * BAR + 2 * PPQ);
    expect(markerTick(-50, 80, PPQ, duration)).toBe(0);
    // The last place of the marker is the last beat that still plays.
    expect(markerTick(5000, 80, PPQ, duration)).toBe(duration - PPQ);
  });

  it('goes to bars where the beats are too narrow to tell apart', () => {
    expect(markerStep(24, PPQ)).toBe(PPQ);
    expect(markerStep(20, PPQ)).toBe(BAR);
    expect(markerTick(20 * 3 + 4, 20, PPQ, 8 * BAR)).toBe(3 * BAR);
    expect(markerTick(5000, 20, PPQ, 8 * BAR)).toBe(7 * BAR);
    // A song that ends inside a bar keeps the marker on the bar before its end.
    expect(markerTick(5000, 20, PPQ, 2 * BAR + PPQ)).toBe(2 * BAR);
  });

  it('names a place by its bar and beat', () => {
    expect(barAndBeat(0, PPQ)).toBe('Bar 1, beat 1');
    expect(barAndBeat(4 * BAR + 3 * PPQ, PPQ)).toBe('Bar 5, beat 4');
  });
});
