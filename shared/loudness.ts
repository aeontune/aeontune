/*
 * How loud a sound is and how high its peaks are, by ITU-R BS.1770-4: loudness in LUFS with the
 * K-weighting and the two gates, and the true peak from four times the sample rate. Plain
 * arithmetic, so that the studio, the tools and the tests measure with the same code.
 */

export interface Loudness {
  /** The whole sound in LUFS, with the gates. -Infinity when nothing passes them. */
  readonly integrated: number;
  /** The loudest 3 seconds in LUFS */
  readonly shortTerm: number;
  /** The loudest 400 ms in LUFS */
  readonly momentary: number;
}

export interface Peaks {
  /** The highest sample in dBFS */
  readonly sample: number;
  /** The highest point of the wave between the samples too, in dBTP */
  readonly truePeak: number;
}

export interface FullScale {
  /** Samples at or above the level */
  readonly samples: number;
  /** The longest row of them in one channel */
  readonly longest: number;
}

/** Seconds between two blocks. A block of 400 ms is four of them and overlaps the next by 75%. */
const STEP = 0.1;
const MOMENTARY_STEPS = 4;
const SHORT_TERM_STEPS = 30;
const ABSOLUTE_GATE = -70;
const RELATIVE_GATE = -10;
/** A sine of 997 Hz at full scale in one channel reads -3.01 LUFS with this offset. */
const OFFSET = -0.691;

const lufs = (meanSquare: number) => OFFSET + 10 * Math.log10(meanSquare);
const meanSquare = (loudness: number) => 10 ** ((loudness - OFFSET) / 10);
const decibels = (level: number) => 20 * Math.log10(level);

type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

/**
 * The two filters of the K-weighting for a sample rate: a shelf that lifts the treble by 4 dB and
 * a high-pass at 38 Hz. The standard has numbers for 48 kHz only. These are the analogue filters
 * behind them, which give those numbers at 48 kHz.
 */
export function kWeighting(rate: number): readonly [Biquad, Biquad] {
  const shelfK = Math.tan((Math.PI * 1681.974450955533) / rate);
  const shelfQ = 0.7071752369554196;
  const high = 10 ** (3.999843853973347 / 20);
  const band = high ** 0.4996667741545416;
  const shelfA0 = 1 + shelfK / shelfQ + shelfK * shelfK;
  const passK = Math.tan((Math.PI * 38.13547087602444) / rate);
  const passQ = 0.5003270373238773;
  const passA0 = 1 + passK / passQ + passK * passK;
  return [
    [
      (high + (band * shelfK) / shelfQ + shelfK * shelfK) / shelfA0,
      (2 * (shelfK * shelfK - high)) / shelfA0,
      (high - (band * shelfK) / shelfQ + shelfK * shelfK) / shelfA0,
      (2 * (shelfK * shelfK - 1)) / shelfA0,
      (1 - shelfK / shelfQ + shelfK * shelfK) / shelfA0,
    ],
    [1, -2, 1, (2 * (passK * passK - 1)) / passA0, (1 - passK / passQ + passK * passK) / passA0],
  ];
}

/** The energy of each step of a channel behind the K-weighting: the sum of its squared samples */
function weightedSteps(channel: Float32Array, rate: number, frames: number, steps: number) {
  const [[s0, s1, s2, sa1, sa2], [p0, p1, p2, pa1, pa2]] = kWeighting(rate);
  const energy = new Float64Array(steps);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let z1 = 0;
  let z2 = 0;
  for (let step = 0; step < steps; step++) {
    let sum = 0;
    for (let i = step * frames, end = i + frames; i < end; i++) {
      const x = channel[i];
      const y = s0 * x + s1 * x1 + s2 * x2 - sa1 * y1 - sa2 * y2;
      const z = p0 * y + p1 * y1 + p2 * y2 - pa1 * z1 - pa2 * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      sum += z * z;
    }
    energy[step] = sum;
  }
  return energy;
}

/** The mean square of every window of a number of steps, one window for each step */
function windows(energy: Float64Array, steps: number, frames: number) {
  const count = Math.max(0, energy.length - steps + 1);
  const result = new Float64Array(count);
  for (let at = 0; at < count; at++) {
    let sum = 0;
    for (let step = at; step < at + steps; step++) sum += energy[step];
    result[at] = sum / (steps * frames);
  }
  return result;
}

/** The frames of a step of 100 ms, which the windows of the loudness are counted in */
export const stepFrames = (rate: number) => Math.round(STEP * rate);

/** The loudness in LUFS of a row of steps, from the energy that `LoudnessSteps` gives for each */
export function loudnessOfSteps(energy: ArrayLike<number>, frames: number) {
  let sum = 0;
  for (let step = 0; step < energy.length; step++) sum += energy[step];
  return energy.length ? lufs(sum / (energy.length * frames)) : -Infinity;
}

/** The steps of the loudest 3 seconds: a short-term loudness is the loudness of the last 30 */
export const SHORT_TERM_STEP_COUNT = SHORT_TERM_STEPS;

/**
 * Hears a sound as it comes, a block at a time, and gives the energy of each step of 100 ms behind
 * the K-weighting, all channels together. A meter that runs with the sound keeps the last steps.
 */
export class LoudnessSteps {
  readonly frames: number;
  private readonly filters: readonly [Biquad, Biquad];
  /**
   * For each channel: the two inputs and the two outputs before, of both filters, and the energy
   * of its step so far. Each channel adds up alone, so the size of the blocks changes no rounding.
   */
  private readonly state: Float64Array[];
  private filled = 0;

  constructor(rate: number, channels = 2) {
    this.frames = stepFrames(rate);
    this.filters = kWeighting(rate);
    this.state = Array.from({ length: channels }, () => new Float64Array(7));
  }

  /** Add a block. `step` is called with the energy of every step that the block ends. */
  add(channels: readonly Float32Array[], step: (energy: number) => void) {
    const [[s0, s1, s2, sa1, sa2], [p0, p1, p2, pa1, pa2]] = this.filters;
    const length = channels[0]?.length ?? 0;
    for (let start = 0; start < length;) {
      const end = Math.min(length, start + this.frames - this.filled);
      for (let index = 0; index < this.state.length; index++) {
        const channel = channels[index];
        const state = this.state[index];
        let [x1, x2, y1, y2, z1, z2, sum] = state;
        for (let i = start; i < end; i++) {
          const x = channel ? channel[i] : 0;
          const y = s0 * x + s1 * x1 + s2 * x2 - sa1 * y1 - sa2 * y2;
          const z = p0 * y + p1 * y1 + p2 * y2 - pa1 * z1 - pa2 * z2;
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = y;
          z2 = z1;
          z1 = z;
          sum += z * z;
        }
        state[0] = x1;
        state[1] = x2;
        state[2] = y1;
        state[3] = y2;
        state[4] = z1;
        state[5] = z2;
        state[6] = sum;
      }
      this.filled += end - start;
      start = end;
      if (this.filled === this.frames) {
        let energy = 0;
        for (const state of this.state) {
          energy += state[6];
          state[6] = 0;
        }
        this.filled = 0;
        step(energy);
      }
    }
  }
}

/**
 * The loudness of a sound whose channels are left and right, or one channel alone. A sound
 * shorter than 400 ms has no block and reads -Infinity.
 */
export function measureLoudness(channels: readonly Float32Array[], rate: number): Loudness {
  const frames = Math.round(STEP * rate);
  const steps = Math.floor((channels[0]?.length ?? 0) / frames);
  const energy = new Float64Array(steps);
  for (const channel of channels) {
    const own = weightedSteps(channel, rate, frames, steps);
    for (let step = 0; step < steps; step++) energy[step] += own[step];
  }
  const blocks = windows(energy, MOMENTARY_STEPS, frames);
  const mean = (above: number) => {
    let sum = 0;
    let count = 0;
    for (const block of blocks) {
      if (block <= above) continue;
      sum += block;
      count++;
    }
    return count ? sum / count : 0;
  };
  const absolute = meanSquare(ABSOLUTE_GATE);
  // The second gate is 10 LU below the loudness of what passed the first one.
  const relative = mean(absolute) * 10 ** (RELATIVE_GATE / 10);
  const loudest = (values: Float64Array) => lufs(values.reduce((a, b) => Math.max(a, b), 0));
  return {
    integrated: lufs(mean(Math.max(absolute, relative))),
    shortTerm: loudest(windows(energy, SHORT_TERM_STEPS, frames)),
    momentary: loudest(blocks),
  };
}

/** Samples on each side of a point that the true peak is worked out from */
export const TRUE_PEAK_REACH = 12;
const REACH = TRUE_PEAK_REACH;
const OVERSAMPLING = 4;

/**
 * The weights of the samples around a point between two samples, for each quarter of the way. A
 * point behind sample `i` is the sum of the weights times the samples from `i - REACH + 1` on.
 */
export const truePeakPhases: readonly Float64Array[] = Array.from(
  { length: OVERSAMPLING - 1 },
  (_, index) => {
    const offset = (index + 1) / OVERSAMPLING;
    const bessel = (x: number) => {
      let sum = 1;
      for (let k = 1, term = 1; k < 32; k++) {
        term *= (x / (2 * k)) ** 2;
        sum += term;
      }
      return sum;
    };
    // A sinc under a Kaiser window. The window ends where the reach does.
    const beta = 8;
    const taps = Float64Array.from({ length: 2 * REACH }, (_, tap) => {
      const distance = tap - REACH + 1 - offset;
      const sinc = Math.sin(Math.PI * distance) / (Math.PI * distance);
      return (sinc * bessel(beta * Math.sqrt(1 - (distance / REACH) ** 2))) / bessel(beta);
    });
    // A steady level stays the same level between the samples.
    const sum = taps.reduce((a, b) => a + b, 0);
    return taps.map((tap) => tap / sum);
  },
);

/**
 * The highest sample and the highest point of the wave of a sound, or of its frames from `from`
 * to before `to`: a long sound can be measured in parts, and the highest of them is the whole.
 */
export function measurePeaks(channels: readonly Float32Array[], from = 0, to = Infinity): Peaks {
  let sample = 0;
  let between = 0;
  for (const channel of channels) {
    const end = Math.min(channel.length, to);
    for (let i = Math.max(0, from); i < end; i++) {
      const level = Math.abs(channel[i]);
      if (level > sample) sample = level;
    }
    for (const taps of truePeakPhases) {
      // The points before the first sample belong to the first part.
      for (let i = from > 0 ? from : -REACH; i < end; i++) {
        let sum = 0;
        const first = Math.max(0, -(i - REACH + 1));
        const last = Math.min(2 * REACH, channel.length - (i - REACH + 1));
        for (let tap = first; tap < last; tap++) sum += taps[tap] * channel[i - REACH + 1 + tap];
        if (sum > between) between = sum;
        else if (-sum > between) between = -sum;
      }
    }
  }
  return { sample: decibels(sample), truePeak: decibels(Math.max(sample, between)) };
}

/** The highest sample of a file with 24-bit integers, which is where its samples clip */
export const FULL_SCALE_24_BIT = 1 - 2 ** -23;

/** How many samples are at or above a level. A row of them is a wave with its top cut off. */
export function countFullScale(channels: readonly Float32Array[], level = 1): FullScale {
  let samples = 0;
  let longest = 0;
  for (const channel of channels) {
    let row = 0;
    for (let i = 0; i < channel.length; i++) {
      if (Math.abs(channel[i]) >= level) {
        samples++;
        row++;
        if (row > longest) longest = row;
      } else row = 0;
    }
  }
  return { samples, longest };
}
