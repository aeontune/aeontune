import { describe, expect, it } from 'vitest';
import {
  FULL_SCALE_24_BIT,
  LoudnessSteps,
  SHORT_TERM_STEP_COUNT,
  countFullScale,
  kWeighting,
  loudnessOfSteps,
  measureLoudness,
  measurePeaks,
  stepFrames,
} from './loudness.js';

const amplitude = (decibels: number) => 10 ** (decibels / 20);

/** A sine whose level changes with the time */
function tone(
  seconds: number,
  level: (time: number) => number,
  { hz = 1000, rate = 48_000, phase = 0 } = {},
) {
  return Float32Array.from(
    { length: Math.round(seconds * rate) },
    (_, frame) => level(frame / rate) * Math.sin((2 * Math.PI * hz * frame) / rate + phase),
  );
}

/** A level that rises over the first 100 ms of a second and falls over the last */
const fade = (level: number) => (time: number) =>
  level * Math.min(1, time / 0.1, (1 - time) / 0.1) ** 2 * (time < 1 ? 1 : 0);

describe('K-weighting', () => {
  it('has the numbers of the standard at 48 kHz', () => {
    const [shelf, pass] = kWeighting(48_000);
    const standard = [
      1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585,
    ];
    shelf.forEach((value, index) => expect(value).toBeCloseTo(standard[index], 10));
    expect(pass[3]).toBeCloseTo(-1.99004745483398, 10);
    expect(pass[4]).toBeCloseTo(0.99007225036621, 10);
  });
});

describe('measureLoudness', () => {
  it('reads -23 LUFS for a stereo sine of 1 kHz at -23 dBFS', () => {
    const side = tone(20, () => amplitude(-23));
    const { integrated, shortTerm, momentary } = measureLoudness([side, side], 48_000);
    expect(integrated).toBeCloseTo(-23, 1);
    expect(shortTerm).toBeCloseTo(-23, 1);
    expect(momentary).toBeCloseTo(-23, 1);
  });

  it('reads the same at 44.1 kHz', () => {
    const side = tone(20, () => amplitude(-23), { rate: 44_100 });
    expect(measureLoudness([side, side], 44_100).integrated).toBeCloseTo(-23, 1);
  });

  it('reads 3 dB less for one channel alone', () => {
    const side = tone(20, () => amplitude(-23));
    expect(measureLoudness([side], 48_000).integrated).toBeCloseTo(-26.01, 1);
  });

  it('leaves silence out of the whole', () => {
    const side = tone(40, (time) => (time < 20 ? amplitude(-23) : 0));
    expect(measureLoudness([side, side], 48_000).integrated).toBeCloseTo(-23, 1);
  });

  it('leaves parts out that are more than 10 LU below the rest', () => {
    // Case 3 of EBU Tech 3341: -36, then -23 for a minute, then -36 again.
    const side = tone(80, (time) => amplitude(time < 10 || time >= 70 ? -36 : -23));
    expect(measureLoudness([side, side], 48_000).integrated).toBeCloseTo(-23, 1);
  });

  it('counts parts that are less than 10 LU below the rest', () => {
    const side = tone(40, (time) => amplitude(time < 20 ? -20 : -26));
    // The mean of the two energies, and the blocks across the step between them
    const { integrated, shortTerm } = measureLoudness([side, side], 48_000);
    expect(integrated).toBeCloseTo(-22.03, 1);
    expect(shortTerm).toBeCloseTo(-20, 1);
  });

  it('hears bass less and treble more than the middle', () => {
    const at = (hz: number) => {
      const side = tone(5, () => amplitude(-23), { hz });
      return measureLoudness([side, side], 48_000).integrated;
    };
    expect(at(40)).toBeLessThan(at(1000) - 5);
    expect(at(8000)).toBeGreaterThan(at(1000) + 3);
  });

  it('has no loudness for silence or for less than a block', () => {
    expect(measureLoudness([new Float32Array(48_000)], 48_000).integrated).toBe(-Infinity);
    expect(measureLoudness([tone(0.3, () => 1)], 48_000).integrated).toBe(-Infinity);
    expect(measureLoudness([], 48_000).integrated).toBe(-Infinity);
  });
});

describe('measurePeaks', () => {
  it('finds the top of a wave between its samples', () => {
    // A quarter of the sample rate, with every sample 45 degrees away from a top
    const wave = tone(1, fade(1), { hz: 12_000, phase: Math.PI / 4 });
    const { sample, truePeak } = measurePeaks([wave]);
    expect(sample).toBeCloseTo(-3.01, 2);
    expect(truePeak).toBeCloseTo(0, 2);
  });

  it('reads the sample peak where the samples are on the tops', () => {
    const wave = tone(1, () => 0.5, { hz: 100 });
    const { sample, truePeak } = measurePeaks([wave]);
    expect(sample).toBeCloseTo(-6.02, 2);
    expect(truePeak).toBeCloseTo(-6.02, 2);
  });

  it('reads the level of a steady signal that fades in and out', () => {
    const steady = Float32Array.from({ length: 48_000 }, (_, frame) => -fade(0.25)(frame / 48_000));
    const { sample, truePeak } = measurePeaks([steady]);
    expect(sample).toBeCloseTo(-12.04, 2);
    expect(truePeak).toBeCloseTo(-12.04, 2);
  });

  it('reads more than the samples where a sound starts at once', () => {
    // A wave without its treble swings past a step.
    const { sample, truePeak } = measurePeaks([new Float32Array(1000).fill(0.25, 100)]);
    expect(sample).toBeCloseTo(-12.04, 2);
    expect(truePeak).toBeGreaterThan(-11.5);
    expect(truePeak).toBeLessThan(-10.5);
  });

  it('takes the loudest channel and has no peak for silence', () => {
    const peaks = measurePeaks([tone(0.1, () => 0.1), tone(0.1, () => 0.8, { hz: 100 })]);
    expect(peaks.sample).toBeCloseTo(-1.94, 2);
    expect(measurePeaks([new Float32Array(100)]).truePeak).toBe(-Infinity);
  });
});

describe('measurePeaks in parts', () => {
  it('finds in the parts of a sound what it finds in the whole', () => {
    // The peaks of this sine wander between the samples, and it starts and ends at once.
    const left = tone(0.5, () => 0.9, { hz: 11_025.5 });
    const right = tone(0.5, (time) => (time > 0.3 ? 0.5 : 0), { hz: 5000, phase: 1 });
    const whole = measurePeaks([left, right]);
    for (const size of [24_000, 4800, 1000, 7]) {
      let sample = -Infinity;
      let truePeak = -Infinity;
      for (let from = 0; from < left.length; from += size) {
        const part = measurePeaks([left, right], from, from + size);
        sample = Math.max(sample, part.sample);
        truePeak = Math.max(truePeak, part.truePeak);
      }
      expect(sample).toBe(whole.sample);
      expect(truePeak).toBe(whole.truePeak);
    }
    expect(measurePeaks([left], 100, 200).truePeak).toBeLessThanOrEqual(whole.truePeak);
    expect(measurePeaks([left], 1e6).truePeak).toBe(-Infinity);
  });
});

describe('LoudnessSteps', () => {
  /** The energy of every step of a sound that is added in blocks of a size */
  function steps(channels: Float32Array[], rate: number, block: number) {
    const meter = new LoudnessSteps(rate, channels.length);
    const energy: number[] = [];
    for (let start = 0; start < channels[0].length; start += block)
      meter.add(
        channels.map((channel) => channel.subarray(start, start + block)),
        (step) => energy.push(step),
      );
    return { energy, frames: meter.frames };
  }

  it('reads what the measurement of a whole sound reads', () => {
    for (const rate of [48_000, 44_100]) {
      const left = tone(5, (time) => amplitude(-30 + 4 * time), { rate });
      const right = tone(5, () => amplitude(-18), { hz: 80, rate });
      const whole = measureLoudness([left, right], rate);
      const { energy, frames } = steps([left, right], rate, 128);
      expect(frames).toBe(stepFrames(rate));
      expect(energy).toHaveLength(50);
      // The loudest 3 seconds of a sound that grows louder are its last.
      expect(loudnessOfSteps(energy.slice(-SHORT_TERM_STEP_COUNT), frames)).toBeCloseTo(
        whole.shortTerm,
        9,
      );
      expect(loudnessOfSteps(energy.slice(-4), frames)).toBeCloseTo(whole.momentary, 9);
    }
  });

  it('gives the same steps whatever the size of the blocks, and silence for a missing channel', () => {
    const side = tone(1, () => 0.3);
    const once = steps([side, side], 48_000, 128).energy;
    expect(steps([side, side], 48_000, 4800).energy).toEqual(once);
    expect(steps([side, side], 48_000, 5000).energy).toEqual(once);
    expect(steps([side, side], 48_000, 37).energy).toEqual(once);
    expect(loudnessOfSteps([], 4800)).toBe(-Infinity);
    expect(loudnessOfSteps([0, 0], 4800)).toBe(-Infinity);
    const meter = new LoudnessSteps(48_000);
    const energy: number[] = [];
    meter.add([side], (step) => energy.push(step));
    expect(energy[9]).toBeCloseTo(once[9] / 2, 9);
  });
});

describe('countFullScale', () => {
  it('counts the samples at full scale and the longest row of them', () => {
    const left = Float32Array.from([0, 1, 1, 0.5, -1, -1, -1, 0.2]);
    const right = Float32Array.from([1, 0, 0, 0, 0, 0, 0, 1.5]);
    expect(countFullScale([left, right])).toEqual({ samples: 7, longest: 3 });
  });

  it('finds the clipped samples of a 24-bit file', () => {
    const clipped = Float32Array.from([0.5, 0x7fffff / 0x800000, -1, 0x7ffffe / 0x800000]);
    expect(countFullScale([clipped], FULL_SCALE_24_BIT)).toEqual({ samples: 2, longest: 2 });
  });
});
