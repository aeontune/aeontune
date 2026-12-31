import { describe, expect, it } from 'vitest';
import { measurePeaks } from '../../shared/loudness.js';
import { seededRandom } from '../../shared/seeded-random.js';
import { DEFAULT_CEILING_DB, Limiter, limiterLatency } from './limiter.js';
import type { LimiterSettings } from './limiter.js';

const RATE = 48_000;
const BLOCK = 128;
const LATENCY = limiterLatency(RATE);
const settings: LimiterSettings = { gainDb: 0, ceilingDb: DEFAULT_CEILING_DB };
const amplitude = (decibels: number) => 10 ** (decibels / 20);
const decibels = (gain: number) => 20 * Math.log10(gain);
/** The rounding of the samples to 32 bits, in decibels */
const ROUNDING_DB = 1e-4;

/**
 * The output for an input, in blocks as the audio thread asks for them, and the lowest gain. The
 * input goes on with silence, so that the output has all of it.
 */
function limit(sounds: Float32Array[], use = settings, rate = RATE, block = BLOCK) {
  const limiter = new Limiter(rate, sounds.length);
  const frames = sounds[0].length + Math.round(rate / 10);
  const input = sounds.map((channel) => {
    const whole = new Float32Array(frames);
    whole.set(channel);
    return whole;
  });
  const output = input.map(() => new Float32Array(frames));
  let gain = 1;
  for (let start = 0; start < frames; start += block) {
    limiter.process(
      input.map((channel) => channel.subarray(start, start + block)),
      output.map((channel) => channel.subarray(start, start + block)),
      use,
    );
    gain = Math.min(gain, limiter.gain);
  }
  return { output, gain };
}

const sound = (seconds: number, sample: (frame: number) => number, rate = RATE) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, frame) => sample(frame));
const sine =
  (hz: number, level: number, phase = 0, rate = RATE) =>
  (frame: number) =>
    level * Math.sin((2 * Math.PI * hz * frame) / rate + phase);
/** The same sound, later by the latency of the limiter and with the silence behind it */
const delayed = (input: Float32Array, by = LATENCY) => {
  const late = new Float32Array(input.length + RATE / 10);
  late.set(input, by);
  return late;
};

function noise(seconds: number, level: number, seed: number) {
  const random = seededRandom(seed);
  return sound(seconds, () => level * (2 * random() - 1));
}

/** Signals that are hard on a limiter, each well above the ceiling */
const hard: Record<string, () => Float32Array[]> = {
  'a step to full scale and back': () => [
    sound(0.5, (frame) => (frame > 6000 && frame < 15_000 ? 1 : 0)),
  ],
  'a square wave at full scale': () => [
    sound(0.5, (frame) => (Math.floor(frame / 240) % 2 ? -1 : 1)),
  ],
  'a square wave at +12 dBFS that turns over every sample': () => [
    sound(0.2, (frame) => (frame % 2 ? -1 : 1) * amplitude(12) * (frame > 2000 ? 1 : 0)),
  ],
  'a sine whose peaks fall between the samples': () => [
    sound(0.5, sine(RATE / 4, Math.SQRT2 * 0.999, Math.PI / 4)),
  ],
  'a high sine whose peaks wander between the samples': () => [
    sound(0.5, sine(10_500, amplitude(3))),
  ],
  'a sine that starts at once at +12 dBFS': () => [
    sound(1, (frame) => (frame >= 4800 ? sine(1000, amplitude(12))(frame) : 0)),
  ],
  'bursts of noise at +12 dBFS': () => [
    noise(1, amplitude(12), 1).map((value, frame) => (Math.floor(frame / 4000) % 2 ? value : 0)),
    noise(1, amplitude(12), 2).map((value, frame) => (Math.floor(frame / 5000) % 2 ? value : 0)),
  ],
  'single samples at +12 dBFS': () => [
    sound(0.5, (frame) => (frame % 997 === 500 ? amplitude(12) * (frame % 2 ? -1 : 1) : 0)),
  ],
  'a kick at +6 dBFS over a quiet tone': () => [
    sound(1, (frame) => {
      const time = (frame % 24_000) / RATE;
      return (
        amplitude(6) * Math.exp(-time * 12) * Math.sin(2 * Math.PI * 60 * time) +
        sine(3000, 0.05)(frame)
      );
    }),
  ],
  'a sweep at +12 dBFS': () => [
    sound(2, (frame) => amplitude(12) * Math.sin(Math.PI * 12_000 * (frame / RATE) ** 2)),
  ],
};

describe('limiter', () => {
  it('leaves a sound below the ceiling as it is, later by its latency', () => {
    // 94 frames, which is 2 ms
    expect(LATENCY).toBe(94);
    expect(limiterLatency(44_100)).toBe(88);
    const left = sound(0.5, sine(440, amplitude(-1.5)));
    const right = noise(0.5, amplitude(-6), 7);
    const { output, gain } = limit([left, right]);
    expect(gain).toBe(1);
    expect(output[0]).toEqual(delayed(left));
    expect(output[1]).toEqual(delayed(right));
    // A sine whose samples are below the ceiling and whose wave is not, is turned down.
    const between = sound(0.5, sine(RATE / 4, amplitude(1), Math.PI / 4));
    expect(measurePeaks([between]).sample).toBeLessThan(-1.9);
    expect(limit([between]).gain).toBeLessThan(amplitude(-1.9));
  });

  it.each(Object.keys(hard))('never passes its ceiling: %s', (name) => {
    const input = hard[name]();
    expect(measurePeaks(input).truePeak).toBeGreaterThan(0);
    for (const ceilingDb of [DEFAULT_CEILING_DB, -6, 0]) {
      const { output, gain } = limit(input, { gainDb: 0, ceilingDb });
      expect(gain).toBeLessThan(1);
      expect(measurePeaks(output).truePeak).toBeLessThanOrEqual(ceilingDb + ROUNDING_DB);
    }
  });

  it('holds the ceiling at 44.1 kHz and with the gain before it', () => {
    const input = [sound(0.5, sine(997, amplitude(-3), 0, 44_100), 44_100)];
    const { output } = limit(input, { gainDb: 15, ceilingDb: -1 }, 44_100);
    expect(measurePeaks(output).truePeak).toBeLessThanOrEqual(-1 + ROUNDING_DB);
    // A steady sound uses the room up to the ceiling.
    expect(measurePeaks([output[0].subarray(11_025, 22_050)]).truePeak).toBeGreaterThan(-1.01);
  });

  it('turns a quiet sound up by its gain and does nothing else to it', () => {
    const input = sound(0.2, sine(1000, amplitude(-8)));
    const { output, gain } = limit([input], { gainDb: 3.233, ceilingDb: -1 });
    expect(gain).toBe(1);
    const drive = amplitude(3.233);
    expect(output[0]).toEqual(delayed(input.map((value) => value * drive)));
  });

  it('turns all channels down together', () => {
    const loud = sound(0.5, (frame) => (frame >= 4800 ? sine(500, amplitude(9))(frame) : 0));
    const quiet = sound(0.5, sine(700, 0.1));
    const { output } = limit([loud, quiet]);
    const alone = delayed(quiet);
    const ratio = (frame: number) => output[1][frame] / alone[frame];
    // Before the loud side begins the quiet one is as it was, and then it has the gain of both.
    expect(output[1].subarray(0, 4000)).toEqual(alone.subarray(0, 4000));
    expect(decibels(ratio(12_001))).toBeCloseTo(-10, 0);
    expect(decibels(Math.max(...output[0].subarray(12_000).map(Math.abs)))).toBeCloseTo(-1, 1);
  });

  it('turns down before a peak and comes back to unity after it', () => {
    const pulse = sound(2, (frame) => (frame === 9600 ? amplitude(11) : 0));
    const flat = sound(2, () => 0.25);
    const { output } = limit([pulse, flat]);
    const gain = (frame: number) => output[1][frame] / 0.25;
    const peak = 9600 + LATENCY;
    // Nothing happens until the look-ahead, and the gain is down when the peak leaves.
    expect(gain(peak - LATENCY - 1)).toBe(1);
    expect(gain(peak)).toBeCloseTo(amplitude(-12), 4);
    expect(output[0][peak]).toBeCloseTo(amplitude(-1), 4);
    // It falls without a step: no frame changes the gain by more than a twentieth of the way.
    for (let frame = peak - LATENCY; frame < peak; frame++)
      expect(gain(frame) - gain(frame + 1)).toBeLessThan(0.75 / 20);
    // One time constant of 100 ms behind the hold, 63% of the way back is done.
    const back = (gain(peak + 24 + 4800) - gain(peak)) / (1 - gain(peak));
    expect(back).toBeGreaterThan(0.55);
    expect(back).toBeLessThan(0.7);
    // Nothing is stuck: the samples are exactly the input again.
    expect(output[1][2 * RATE - 1]).toBe(0.25);
  });

  it('gives the same output for the same input, whatever the size of the blocks', () => {
    const input = hard['bursts of noise at +12 dBFS']();
    const once = limit(input);
    expect(limit(input).output).toEqual(once.output);
    expect(limit(input, settings, RATE, 4096).output).toEqual(once.output);
    expect(limit(input, settings, RATE, 37).output).toEqual(once.output);
  });

  it('is silent for a channel that it does not get', () => {
    const limiter = new Limiter(RATE);
    const output = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    limiter.process([Float32Array.from({ length: BLOCK }, () => 0.5)], output, settings);
    expect(output[0][LATENCY - 1]).toBe(0);
    expect(output[0][LATENCY]).toBe(0.5);
    expect(output[1].every((value) => value === 0)).toBe(true);
    // Without an input the sound that is on its way still leaves.
    limiter.process([], output, settings);
    expect(output[0][LATENCY - 1]).toBe(0.5);
    expect(output[0][LATENCY]).toBe(0);
  });
});
