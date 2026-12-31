/** The voices that the detector follows, from a low man to a high soprano */
export const LOWEST_HZ = 70;
export const HIGHEST_HZ = 1100;
/** Seconds of sound that are compared with themselves one period later */
const WINDOW = 0.016;
/** Seconds between two readings of the pitch */
const HOP = 0.004;
/** The first search runs at about this rate, and the fine one at the rate of the sound. */
const COARSE_RATE = 12_000;
/** A sound with less aperiodic power than this is a voice, and stays one up to the second value. */
const STARTS = 0.15;
const STAYS = 0.3;
/** Two lags whose aperiodic power differs by less than this may both be the period. */
const ALIKE = 0.06;
const STAYS_WITH = 0.12;
/** How far a period moves between two readings at most, as a share of itself */
const NEAR = 0.12;
/** Power of a window that is too quiet to have a pitch, -60 dB */
const QUIET = 1e-6;
/** Rumble below and everything above the first harmonics say nothing about the pitch. */
const RUMBLE_HZ = 60;
const TREBLE_HZ = 2000;

/** A filter of the second order with the formulas of R. Bristow-Johnson */
class Biquad {
  private readonly b0: number;
  private readonly b1: number;
  private readonly a1: number;
  private readonly a2: number;
  private s1 = 0;
  private s2 = 0;

  constructor(rate: number, hz: number, q: number, highPass: boolean) {
    const angle = (2 * Math.PI * hz) / rate;
    const cos = Math.cos(angle);
    const alpha = Math.sin(angle) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (highPass ? 1 + cos : 1 - cos) / 2 / a0;
    this.b1 = (highPass ? -2 : 2) * this.b0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  reset() {
    this.s1 = this.s2 = 0;
  }
  next(x: number) {
    const y = this.b0 * x + this.s1;
    this.s1 = this.b1 * x - this.a1 * y + this.s2;
    this.s2 = this.b0 * x - this.a2 * y;
    return y;
  }
}

/** Frames of a ring that holds at least so many seconds */
export const ringFrames = (rate: number, seconds: number) =>
  2 ** Math.ceil(Math.log2(rate * seconds));

/**
 * Follows the pitch of one voice with the YIN method of A. de Cheveigné and H. Kawahara, "YIN, a
 * fundamental frequency estimator for speech and music", JASA 111 (4), 2002. The lag is searched
 * at a quarter of the rate and then read between the samples at the full rate. The window lies
 * evenly around the moment that a reading is for, so a pitch that glides is not read late.
 */
export class PitchDetector {
  /** Frames between two readings */
  readonly hop: number;
  /** Frames that a reading is behind the last frame that was heard */
  readonly delay: number;
  private readonly window: number;
  private readonly step: number;
  private readonly fine: Float32Array;
  private readonly coarse: Float32Array;
  private readonly mask: number;
  private readonly difference: Float64Array;
  private readonly filters: Biquad[];
  private frame = 0;
  private last = 0;

  constructor(private readonly rate: number) {
    this.step = Math.max(1, Math.round(rate / COARSE_RATE));
    this.hop = Math.round((HOP * rate) / this.step) * this.step;
    this.window = Math.round(WINDOW * rate);
    const longest = Math.ceil(rate / LOWEST_HZ);
    this.delay = Math.ceil((this.window + longest) / 2) + 2 * this.step;
    this.difference = new Float64Array(Math.ceil(longest / this.step) + 2);
    const frames = ringFrames(rate, 0.06);
    this.fine = new Float32Array(frames);
    this.coarse = new Float32Array(frames);
    this.mask = frames - 1;
    this.filters = [
      new Biquad(rate, RUMBLE_HZ, Math.SQRT1_2, true),
      // The two halves of a Butterworth filter of the fourth order
      new Biquad(rate, TREBLE_HZ, 0.5412, false),
      new Biquad(rate, TREBLE_HZ, 1.3066, false),
    ];
  }

  /** Forget what was heard. */
  reset() {
    this.fine.fill(0);
    this.coarse.fill(0);
    for (const filter of this.filters) filter.reset();
    this.frame = this.last = 0;
  }

  /** Hear a frame. True every `hop` frames, when `read` has something new. */
  hear(x: number) {
    let y = x;
    for (const filter of this.filters) y = filter.next(y);
    this.fine[this.frame & this.mask] = y;
    if (this.frame % this.step === 0) this.coarse[(this.frame / this.step) & this.mask] = y;
    this.frame++;
    return this.frame % this.hop === 0;
  }

  /** How much a window differs from itself one lag later, both around one moment */
  private differs(ring: Float32Array, center: number, window: number, lag: number) {
    const { mask } = this;
    const from = center - ((window + lag) >> 1);
    let sum = 0;
    for (let index = from; index < from + window; index++) {
      const change = ring[index & mask] - ring[(index + lag) & mask];
      sum += change * change;
    }
    return sum;
  }

  /** The period in frames at the moment `delay` frames ago, or 0 where no voice is heard */
  read() {
    this.last = this.search();
    return this.last;
  }

  private search() {
    const { step, difference, rate } = this;
    const center = this.frame - 1 - this.delay;
    if (center < this.window) return 0;
    const middle = Math.round(center / step);
    const window = Math.round(this.window / step);
    let power = 0;
    for (let index = middle - (window >> 1); index < middle + (window >> 1); index++)
      power += this.coarse[index & this.mask] ** 2;
    if (power / window < QUIET) return 0;

    // The difference of each lag, against the mean of all shorter ones
    const shortest = Math.max(2, Math.floor(rate / HIGHEST_HZ / step));
    let sum = 0;
    difference[0] = 1;
    for (let lag = 1; lag < difference.length; lag++) {
      const value = this.differs(this.coarse, middle, window, lag);
      sum += value;
      difference[lag] = sum > 0 ? (value * lag) / sum : 1;
    }
    /** How deep a dip is between the lags, where short periods have it, or no dip */
    const dip = (lag: number) => {
      const [left, value, right] = [difference[lag - 1], difference[lag], difference[lag + 1]];
      if (value > left || value > right) return Infinity;
      const bend = left - 2 * value + right;
      return Math.max(0, bend > 0 ? value - (left - right) ** 2 / (8 * bend) : value);
    };
    let lowest = Infinity;
    for (let lag = shortest; lag < difference.length - 1; lag++)
      lowest = Math.min(lowest, dip(lag));
    if (lowest > (this.last ? STAYS : STARTS)) return 0;
    // The first dip that is about as deep as the deepest is the period. The later ones are its
    // multiples, and a flatter one before it is a strong overtone.
    let best = 0;
    for (let lag = shortest; !best && lag < difference.length - 1; lag++)
      if (dip(lag) <= lowest + ALIKE) best = lag;
    // Of two that are alike, a voice stays with the one that it had.
    const before = this.last / step;
    if (before && Math.abs(best - before) > NEAR * before) {
      const from = Math.max(shortest, Math.ceil(before * (1 - NEAR)));
      const to = Math.min(difference.length - 2, Math.floor(before * (1 + NEAR)));
      for (let lag = from; lag <= to; lag++)
        if (dip(lag) <= lowest + STAYS_WITH) {
          best = lag;
          break;
        }
    }
    return this.refine(center, best * step);
  }

  /** The lowest point between the samples, at the full rate */
  private refine(center: number, around: number) {
    const from = Math.max(2, around - this.step - 1);
    let best = from;
    let lowest = Infinity;
    for (let lag = from; lag <= around + this.step + 1; lag++) {
      const value = this.differs(this.fine, center, this.window, lag);
      if (value < lowest) {
        lowest = value;
        best = lag;
      }
    }
    const before = this.differs(this.fine, center, this.window, best - 1);
    const after = this.differs(this.fine, center, this.window, best + 1);
    const bend = before - 2 * lowest + after;
    const offset = bend > 0 ? (before - after) / (2 * bend) : 0;
    return best + Math.max(-1, Math.min(1, offset));
  }
}
