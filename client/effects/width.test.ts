import { describe, expect, it } from 'vitest';
import { Width } from './width.js';

const RATE = 48_000;
const BLOCK = 128;
const FRAMES = BLOCK * 400;

function run(input: readonly Float32Array[], width: number, spread: number) {
  const processor = new Width(RATE);
  const left = new Float32Array(FRAMES);
  const right = new Float32Array(FRAMES);
  for (let at = 0; at < FRAMES; at += BLOCK) {
    const part = (channel: Float32Array) => channel.subarray(at, at + BLOCK);
    processor.process(input.map(part), part(left), part(right), width, spread);
  }
  return [left, right];
}
/** Seeded noise */
function noise(seed: number) {
  let state = seed;
  return Float32Array.from({ length: FRAMES }, () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647 - 0.5;
  });
}
const sine = (hz: number) =>
  Float32Array.from({ length: FRAMES }, (_, frame) => Math.sin((2 * Math.PI * hz * frame) / RATE));
const energy = (sound: Float32Array) => sound.reduce((sum, value) => sum + value * value, 0);
function likeness([left, right]: Float32Array[]) {
  const both = left.reduce((sum, value, frame) => sum + value * right[frame], 0);
  return both / Math.sqrt(energy(left) * energy(right));
}
const left = noise(1);
const other = noise(77);
const right = left.map((value, frame) => 0.6 * value + 0.4 * other[frame]);

describe('width of a channel', () => {
  it('leaves a sound alone in the middle of its range', () => {
    expect(run([left, right], 1, 0)).toEqual([left, right]);
    expect(run([left], 1, 0)).toEqual([left, left]);
  });

  it('never changes the sum of both sides', () => {
    for (const [width, spread] of [
      [0, 0],
      [2, 0],
      [1, 1],
      [2, 0.6],
    ])
      for (const input of [[left], [left, right]]) {
        const [l, r] = run(input, width, spread);
        const second = input[1] ?? left;
        const error = l.map((value, frame) => value + r[frame] - left[frame] - second[frame]);
        expect(Math.max(...error.map(Math.abs))).toBeLessThan(1e-6);
      }
  });

  it('narrows a stereo sound to mono and widens it', () => {
    const [l, r] = run([left, right], 0, 0);
    expect(l).toEqual(r);
    const plain = likeness([left, right]);
    expect(likeness(run([left, right], 0.5, 0))).toBeGreaterThan(plain);
    expect(likeness(run([left, right], 2, 0))).toBeLessThan(plain);
    // A mono sound has no difference to scale.
    expect(run([left], 2, 0)).toEqual([left, left]);
  });

  it('spreads a mono sound evenly and keeps its bass in the middle', () => {
    const sides = run([left], 1, 0.6);
    expect(likeness(sides)).toBeLessThan(0.6);
    expect(likeness(run([left], 1, 1))).toBeLessThan(0.1);
    expect(Math.abs(10 * Math.log10(energy(sides[0]) / energy(sides[1])))).toBeLessThan(0.3);
    expect(likeness(run([sine(50)], 1, 1))).toBeGreaterThan(0.98);
  });

  it('turns to a new setting within a block and is silent without an input', () => {
    const processor = new Width(RATE);
    const ones = new Float32Array(BLOCK).fill(1);
    const [l, r] = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    processor.process([ones, ones.map((value) => -value)], l, r, 1, 0);
    processor.process([ones, ones.map((value) => -value)], l, r, 2, 0);
    expect(l[0]).toBeCloseTo(1 + 1 / BLOCK);
    expect(l[BLOCK - 1]).toBeCloseTo(2);
    new Width(RATE).process([], l, r, 2, 1);
    expect([...l, ...r].every((value) => value === 0)).toBe(true);
  });
});
