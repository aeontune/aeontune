import { describe, expect, it } from 'vitest';
import { seededRandom } from '../../shared/seeded-random.js';
import { Reverb } from './reverb.js';

const RATE = 48_000;
const BLOCK = 128;

function render(
  input: Float32Array[],
  seconds: number,
  decay: number,
  damping: number,
  rate = RATE,
) {
  const frames = Math.round((seconds * rate) / BLOCK) * BLOCK;
  const [left, right] = [new Float32Array(frames), new Float32Array(frames)];
  const reverb = new Reverb(rate);
  for (let start = 0; start < frames; start += BLOCK) {
    const end = start + BLOCK;
    const block = input.map((channel) => {
      const part = new Float32Array(BLOCK);
      part.set(channel.subarray(start, end));
      return part;
    });
    reverb.process(block, left.subarray(start, end), right.subarray(start, end), decay, damping);
  }
  return { left, right, reverb };
}
const click = Float32Array.of(1);
const rms = (sound: Float32Array, from: number, to: number, rate = RATE) => {
  const part = sound.subarray(from * rate, to * rate);
  return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
};
const decibels = (ratio: number) => 20 * Math.log10(ratio);
/** The energy above about 6 kHz, from the difference of neighbouring frames */
const treble = (sound: Float32Array, from: number, to: number) =>
  rms(
    sound.map((x, frame) => x - (sound[frame - 1] ?? 0)),
    from,
    to,
  ) / rms(sound, from, to);
const noise = (seconds: number) => {
  const random = seededRandom(140);
  return Float32Array.from({ length: seconds * RATE }, () => random() * 2 - 1);
};

describe('reverb', () => {
  it.each([
    [0.5, 48_000],
    [2, 48_000],
    [2, 44_100],
    [6, 48_000],
  ])('falls by 60 dB in a decay of %s s at %s Hz', (decay, rate) => {
    const { left, right } = render([click], decay, decay, 0, rate);
    for (const side of [left, right]) {
      const early = rms(side, 0.2 * decay, 0.3 * decay, rate);
      const late = rms(side, 0.7 * decay, 0.8 * decay, rate);
      // Half of the decay lies between the two windows.
      expect(decibels(early / late)).toBeGreaterThan(27);
      expect(decibels(early / late)).toBeLessThan(33);
    }
  });

  it('fades the treble sooner with more damping', () => {
    const tail = (damping: number) => render([click], 1, 2, damping).left;
    const [open, half, dark] = [0, 0.5, 1].map((damping) => treble(tail(damping), 0.4, 0.6));
    expect(open).toBeGreaterThan(1.2 * half);
    expect(half).toBeGreaterThan(1.2 * dark);
  });

  it('is about as loud as its input for every decay, and spreads a mono sound', () => {
    const input = noise(3);
    for (const decay of [0.3, 1.5, 6]) {
      const { left, right } = render([input], 3, decay, 0);
      const gain = decibels(rms(left, 2, 3) / rms(input, 2, 3));
      expect(Math.abs(gain)).toBeLessThan(3);
      let product = 0;
      for (let frame = 2 * RATE; frame < 3 * RATE; frame++) product += left[frame] * right[frame];
      const correlation = product / RATE / rms(left, 2, 3) / rms(right, 2, 3);
      expect(Math.abs(correlation)).toBeLessThan(0.3);
    }
  });

  it('rests in exact silence when the tail is over, and starts again like new', () => {
    const { left, reverb } = render([click], 3, 0.2, 0.5);
    expect(reverb.resting).toBe(true);
    expect(left.subarray(-BLOCK).every((x) => x === 0)).toBe(true);
    const again = [new Float32Array(BLOCK * 20), new Float32Array(BLOCK * 20)];
    const first = new Float32Array(BLOCK * 20);
    first[0] = 1;
    reverb.process([first], again[0], again[1], 0.2, 0.5);
    const { left: fresh } = render([click], (BLOCK * 20) / RATE, 0.2, 0.5);
    // The places in the lines differ, and the sound does not.
    again[0].forEach((x, frame) => expect(x).toBeCloseTo(fresh[frame], 6));
  });

  it('stays finite and bounded with a full scale input at the longest decay', () => {
    const { left, right } = render([noise(5), noise(5)], 5, 8, 0);
    for (const side of [left, right]) {
      expect(side.every(Number.isFinite)).toBe(true);
      expect(side.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0)).toBeLessThan(6);
    }
  });
});
