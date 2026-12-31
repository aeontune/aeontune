import { TRUE_PEAK_REACH, truePeakPhases } from '../../shared/loudness.js';

export interface LimiterSettings {
  /** Decibels that the sound is turned up by before the limiter */
  readonly gainDb: number;
  /** The level that no point of the wave passes, between the samples too, in dBTP */
  readonly ceilingDb: number;
}

/** What the limiter of the master bus tells the page ten times a second, for its meters */
export interface LimiterReport {
  /** The energy of the last 100 ms of the output behind the K-weighting, see `LoudnessSteps` */
  readonly energy: number;
  /** The lowest gain of the limiter in them, from 0 to 1 */
  readonly gain: number;
}

/** What streaming services ask for: a decibel of room for their own conversion */
export const DEFAULT_CEILING_DB = -1;

/** Seconds over which the gain falls ahead of a peak */
const LOOKAHEAD_SECONDS = 0.0015;
/** The time constant with which the gain comes back, in seconds */
const RELEASE_SECONDS = 0.1;
/** A gain this close to unity cannot be heard, and unity leaves the samples as they are. */
const REST = 1e-5;

const REACH = TRUE_PEAK_REACH;
const TAPS = 2 * REACH;
/** No point between the samples is higher than the samples around it times this */
const OVERSHOOT = Math.max(
  ...truePeakPhases.map((taps) => taps.reduce((sum, tap) => sum + Math.abs(tap), 0)),
);

const lookahead = (rate: number) => Math.max(2, Math.round(LOOKAHEAD_SECONDS * rate));

/**
 * Frames by which the limiter delays the sound: its look-ahead, and the samples on both sides of
 * a peak that the peak between two samples is made of.
 */
export const limiterLatency = (rate: number) => lookahead(rate) + TAPS - 2;

const amplitude = (decibels: number) => 10 ** (decibels / 20);
const powerOfTwo = (least: number) => 2 ** Math.ceil(Math.log2(least));

/**
 * A brickwall limiter with look-ahead. It finds the peaks of the wave from four times the sample
 * rate, with the interpolation that the true-peak meter of `shared/loudness.ts` measures with,
 * and turns all channels down together so that no peak passes the ceiling.
 *
 * The gain that a peak needs is held from before the samples that the peak is made of until
 * behind them, and it is reached over the look-ahead as the mean of what is needed: so the gain
 * is never above what any sample around it needs, and it is level across a peak. It comes back
 * with one time constant. A sound that stays below the ceiling leaves as it came, later by
 * `latency` frames. There is no randomness: the same input gives the same output.
 */
export class Limiter {
  /** Frames by which the output is behind the input */
  readonly latency: number;
  /** The lowest gain of the last call of `process`: 1 where the limiter did nothing */
  gain = 1;

  private readonly lines: Float32Array[];
  private readonly size: number;
  private write = 0;
  /** Frames for which the points between the samples are still worked out */
  private hot = 0;

  /** The lowest of the last gains that were needed: values that rise, and when each one ends */
  private readonly held: Float64Array;
  private readonly until: Float64Array;
  private readonly hold: number;
  private first = 0;
  private count = 0;
  private clock = 0;

  private readonly release: number;
  private envelope = 1;
  /** Frames since the envelope was last below one */
  private rest: number;
  /** Two means in a row, which reach a new gain along a curve without a corner */
  private readonly meanA: Float64Array;
  private readonly meanB: Float64Array;
  private sumA: number;
  private sumB: number;
  private atA = 0;
  private atB = 0;

  constructor(rate: number, channels = 2) {
    const ahead = lookahead(rate);
    this.latency = limiterLatency(rate);
    this.hold = this.latency + 1;
    this.size = powerOfTwo(Math.max(TAPS, this.latency + 1));
    // Every sample is written twice, so that the newest samples lie in a row.
    this.lines = Array.from({ length: channels }, () => new Float32Array(2 * this.size));
    const capacity = powerOfTwo(this.hold + 1);
    this.held = new Float64Array(capacity);
    this.until = new Float64Array(capacity);
    this.release = Math.exp(-1 / (RELEASE_SECONDS * rate));
    // The two lengths are one more than the look-ahead together, as their span is.
    this.meanA = new Float64Array(Math.ceil((ahead + 1) / 2)).fill(1);
    this.meanB = new Float64Array(ahead + 1 - this.meanA.length).fill(1);
    this.sumA = this.meanA.length;
    this.sumB = this.meanB.length;
    this.rest = ahead + 1;
  }

  /**
   * Write the limited input to the output, which has a channel for each channel of the limiter.
   * A channel that the input does not have is silent.
   */
  process(
    input: readonly (Float32Array | undefined)[],
    output: readonly Float32Array[],
    settings: LimiterSettings,
  ) {
    const { lines, size, held, until, hold, release, meanA, meanB, latency } = this;
    const mask = size - 1;
    const queue = held.length - 1;
    const drive = amplitude(settings.gainDb);
    const ceiling = amplitude(settings.ceilingDb);
    // Samples below this level have no point between them that reaches the ceiling.
    const calm = (ceiling / OVERSHOOT) * 0.999;
    const settled = meanA.length + meanB.length;
    const frames = output[0]?.length ?? 0;
    let { write, hot, first, count, clock, envelope, rest, sumA, sumB, atA, atB } = this;
    let lowest = 1;

    for (let frame = 0; frame < frames; frame++) {
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const channel = input[index];
        line[write] = line[write + size] = channel ? channel[frame] * drive : 0;
        if (Math.abs(line[write]) > calm) hot = TAPS;
      }

      // The highest point from the sample that is REACH frames old to the one behind it
      let peak = 0;
      const at = (write - REACH) & mask;
      for (const line of lines) peak = Math.max(peak, Math.abs(line[at]));
      if (hot > 0) {
        hot--;
        const from = write + size - TAPS + 1;
        for (const line of lines) {
          for (const taps of truePeakPhases) {
            let sum = 0;
            for (let tap = 0; tap < TAPS; tap++) sum += taps[tap] * line[from + tap];
            peak = Math.max(peak, Math.abs(sum));
          }
        }
      }
      const needed = peak > ceiling ? ceiling / peak : 1;

      // The lowest gain that was needed in the last frames of the hold
      while (count > 0 && held[(first + count - 1) & queue] >= needed) count--;
      held[(first + count) & queue] = needed;
      until[(first + count) & queue] = clock + hold;
      count++;
      if (until[first] <= clock) {
        first = (first + 1) & queue;
        count--;
      }
      clock++;
      const target = held[first];

      if (target < envelope) envelope = target;
      else {
        envelope = target + release * (envelope - target);
        if (target === 1 && envelope > 1 - REST) envelope = 1;
      }

      let gain = 1;
      if (envelope === 1 && rest >= settled) {
        // At rest every mean is exactly one, whatever the sums have gathered in rounding.
        if (rest === settled) {
          meanA.fill(1);
          meanB.fill(1);
          sumA = meanA.length;
          sumB = meanB.length;
          rest++;
        }
      } else {
        rest = envelope === 1 ? rest + 1 : 0;
        sumA += envelope - meanA[atA];
        meanA[atA] = envelope;
        if (++atA === meanA.length) {
          atA = 0;
          // A sum that is counted anew does not gather the rounding of its changes.
          sumA = 0;
          for (let index = 0; index < meanA.length; index++) sumA += meanA[index];
        }
        const mean = sumA / meanA.length;
        sumB += mean - meanB[atB];
        meanB[atB] = mean;
        if (++atB === meanB.length) {
          atB = 0;
          sumB = 0;
          for (let index = 0; index < meanB.length; index++) sumB += meanB[index];
        }
        gain = Math.min(1, sumB / meanB.length);
        if (gain < lowest) lowest = gain;
      }

      const delayed = (write - latency) & mask;
      for (let index = 0; index < lines.length; index++) {
        const channel = output[index];
        if (channel)
          channel[frame] = gain === 1 ? lines[index][delayed] : lines[index][delayed] * gain;
      }
      write = (write + 1) & mask;
    }

    this.write = write;
    this.hot = hot;
    this.first = first;
    this.count = count;
    this.clock = clock;
    this.envelope = envelope;
    this.rest = rest;
    this.sumA = sumA;
    this.sumB = sumB;
    this.atA = atA;
    this.atB = atB;
    this.gain = lowest;
  }
}
