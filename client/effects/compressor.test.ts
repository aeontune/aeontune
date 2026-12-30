import { describe, expect, it } from 'vitest';
import { Compressor, gainReduction } from './compressor.js';
import type { CompressorSettings } from './compressor.js';

const RATE = 48_000;
const BLOCK = 128;
const settings: CompressorSettings = { thresholdDb: -30, ratio: 4, attack: 0.005, release: 0.1 };
const amplitude = (decibels: number) => 10 ** (decibels / 20);
const decibels = (gain: number) => 20 * Math.log10(gain);

/** The gain of every frame for a key, in blocks as the audio thread asks for them */
function gains(key: Float32Array[], frames: number, use = settings) {
  const compressor = new Compressor(RATE);
  const result = new Float32Array(frames);
  for (let start = 0; start < frames; start += BLOCK) {
    const change = result.subarray(start, start + BLOCK);
    compressor.process(
      key.map((channel) => channel.subarray(start, start + BLOCK)),
      change,
      use,
    );
  }
  return result.map((change) => change + 1);
}
const tone = (seconds: number, level: (time: number) => number, hz = 1000) =>
  Float32Array.from(
    { length: Math.round((seconds * RATE) / BLOCK) * BLOCK },
    (_, frame) => level(frame / RATE) * Math.sin((2 * Math.PI * hz * frame) / RATE),
  );

describe('compressor', () => {
  it('leaves levels below the threshold alone and turns louder ones down by the ratio', () => {
    expect(gainReduction(-40, -30, 4)).toBe(0);
    expect(gainReduction(-10, -30, 4)).toBeCloseTo(15);
    expect(gainReduction(-10, -30, 1)).toBe(0);
    // The bend meets both sides without a step.
    expect(gainReduction(-33, -30, 4)).toBeCloseTo(0);
    expect(gainReduction(-27 - 1e-9, -30, 4)).toBeCloseTo(gainReduction(-27, -30, 4));

    const quiet = tone(0.5, () => amplitude(-40));
    expect(gains([quiet], quiet.length).every((gain) => gain === 1)).toBe(true);
    const loud = tone(0.5, () => amplitude(-10));
    const settled = gains([loud], loud.length).subarray(RATE / 4);
    // 20 dB over the threshold at 4:1 leaves 5 dB of them. The detector ripples a little.
    expect(decibels(Math.min(...settled))).toBeCloseTo(-15, 0);
    expect(decibels(Math.max(...settled))).toBeCloseTo(-15, 0);
  });

  it('turns down in the attack time and comes back to unity in the release time', () => {
    const burst = tone(2, (time) => (time < 0.5 ? amplitude(-10) : 0));
    const result = gains([burst], burst.length);
    const at = (time: number) => -decibels(result[Math.round(time * RATE)]);
    // Two thirds of the reduction after one attack, and all of it soon after
    expect(at(0.005) / 15).toBeGreaterThan(0.45);
    expect(at(0.005) / 15).toBeLessThan(0.75);
    expect(at(0.05)).toBeGreaterThan(14);
    expect(at(0.6) / at(0.499)).toBeCloseTo(Math.exp(-1), 1);
    // Nothing is stuck: the gain is exactly one again.
    expect(result.at(-1)).toBe(1);
  });

  it('hears the louder channel of its key and rests without one', () => {
    const loud = tone(0.2, () => 0.5);
    const silence = new Float32Array(loud.length);
    expect(gains([silence, loud], loud.length)).toEqual(gains([loud], loud.length));
    expect(gains([], loud.length).every((gain) => gain === 1)).toBe(true);
  });
});
