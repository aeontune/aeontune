import { compressCurve } from './params.js';

/** Seconds that the measured level takes to fall. It rises at once, so no onset gets past it. */
const RELEASE = 0.1;
/** Samples between two readings of the curve. The gain moves in a line between them. */
const STEP = 16;
/** Below this level, in decibels, the gain does not grow any more */
const FLOOR = -100;

/**
 * The compressor of the voice, which one control turns up. It evens out the syllables: loud ones
 * are turned down, and the make-up gain of the curve lifts everything. Both sides get the same
 * gain, so the bands stay at their place between them.
 */
export class Compressor {
  private readonly fall: number;
  private level = 0;
  private gain = 1;
  private move = 0;
  private left = 0;

  constructor(rate: number) {
    this.fall = 1 - Math.exp(-1 / (RELEASE * rate));
  }

  /** The gain for one sample of both sides, at a position of the control */
  next(left: number, right: number, amount: number) {
    const heard = Math.max(Math.abs(left), Math.abs(right));
    if (heard > this.level) {
      // A sample that is louder than the level gets its own gain and not the one before it.
      this.level = heard;
      this.gain = this.read(amount);
      this.move = 0;
      this.left = STEP;
    } else {
      this.level += (heard - this.level) * this.fall;
      if (this.left === 0) {
        this.move = (this.read(amount) - this.gain) / STEP;
        this.left = STEP;
      }
    }
    this.left--;
    this.gain += this.move;
    return this.gain;
  }

  private read(amount: number) {
    const decibels = this.level > 1e-5 ? 20 * Math.log10(this.level) : FLOOR;
    return 10 ** (compressCurve(amount, decibels) / 20);
  }

  reset() {
    this.level = 0;
    this.gain = 1;
    this.move = 0;
    this.left = 0;
  }
}
