/** Bass below this frequency gets no spread, so that it stays in the middle. */
export const SPREAD_FROM_HZ = 200;
/** Where the phase of the spread has turned by a half turn more, about two thirds of an octave apart */
const TURNS_HZ = [160, 260, 420, 680, 1100, 1750, 2800, 4500, 7200, 11_500];

/** An all-pass of the first order, which turns the phase by a quarter at its frequency */
class Turn {
  private x = 0;
  private y = 0;
  private readonly a: number;

  constructor(hz: number, rate: number) {
    const t = Math.tan(Math.PI * Math.min(0.45, hz / rate));
    this.a = (t - 1) / (t + 1);
  }

  next(x: number) {
    const y = this.a * (x - this.y) + this.x;
    this.x = x;
    this.y = y;
    return y;
  }
}

/** A highpass of the second order without a peak */
class Highpass {
  private low = 0;
  private band = 0;
  private readonly g: number;
  private readonly a: number;

  constructor(hz: number, rate: number) {
    this.g = Math.tan((Math.PI * hz) / rate);
    this.a = 1 / (1 + this.g * (this.g + Math.SQRT2));
  }

  next(x: number) {
    const { g, a, low, band } = this;
    const high = (x - (Math.SQRT2 + g) * band - low) * a;
    const middle = band + g * high;
    const bottom = low + g * middle;
    this.band = middle + g * high;
    this.low = bottom + g * middle;
    return high;
  }
}

/**
 * The width of a channel. It adds a sound to the left and takes the same sound from the right, so
 * the sum of both sides, which is what a mono speaker plays, never changes.
 *
 * `width` scales the difference that the sides already have: 0 is mono and 1 leaves it. `spread`
 * makes a difference from the middle for sounds that have none: the middle with its phase turned
 * further and further towards the treble, so that the sides take turns in being louder, band by
 * band. There is no delay in it that could be heard as an echo.
 */
export class Width {
  private readonly turns: readonly Turn[];
  private readonly highpass: Highpass;
  private width?: number;
  private spread = 0;

  constructor(rate: number) {
    this.turns = TURNS_HZ.map((hz) => new Turn(hz, rate));
    this.highpass = new Highpass(SPREAD_FROM_HZ, rate);
  }

  /** The settings reach their new values at the end of the block. */
  process(
    input: readonly Float32Array[],
    left: Float32Array,
    right: Float32Array,
    width: number,
    spread: number,
  ) {
    const from = {
      width: this.width ?? width,
      spread: this.width === undefined ? spread : this.spread,
    };
    this.width = width;
    this.spread = spread;
    if (!input.length) {
      left.fill(0);
      right.fill(0);
    }
    const inLeft = input[0];
    const inRight = input[1] ?? inLeft;
    const spreads = from.spread > 0 || spread > 0;
    for (let frame = 0; frame < left.length; frame++) {
      const share = (frame + 1) / left.length;
      const l = inLeft ? inLeft[frame] : 0;
      const r = inRight ? inRight[frame] : 0;
      let side = ((from.width + (width - from.width) * share - 1) * (l - r)) / 2;
      if (spreads) {
        let turned = this.highpass.next((l + r) / 2);
        for (const turn of this.turns) turned = turn.next(turned);
        side += (from.spread + (spread - from.spread) * share) * turned;
      }
      left[frame] = l + side;
      right[frame] = r - side;
    }
  }
}
