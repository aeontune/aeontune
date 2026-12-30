/** Lengths of the delay lines at 48 kHz: primes from 13 to 65 ms, so that no echoes line up */
const LINES = [
  631, 743, 877, 1009, 1151, 1301, 1447, 1607, 1777, 1949, 2129, 2311, 2503, 2699, 2909, 3137,
];
const COUNT = LINES.length;
/** All-pass filters that blur the input, in series, for the left and the right channel */
const DIFFUSERS = [
  [113, 173, 281, 419],
  [127, 191, 307, 397],
];
const DIFFUSION = 0.6;
/** Bass below this stays out of the tail, where it would only cover the kick. */
const LOW_CUT_HZ = 120;
/** With full damping the highest frequencies fade this much faster than the lowest. */
const DARKEST = 0.03;
/** A tail that stays below this, -140 dB, has ended. */
const SILENCE = 1e-7;

class AllPass {
  private at = 0;
  private readonly memory: Float32Array;
  constructor(length: number) {
    this.memory = new Float32Array(length);
  }
  next(x: number) {
    const delayed = this.memory[this.at];
    const y = delayed - DIFFUSION * x;
    this.memory[this.at] = x + DIFFUSION * y;
    if (++this.at === this.memory.length) this.at = 0;
    return y;
  }
  clear() {
    this.memory.fill(0);
  }
}

/**
 * A reverb that is computed and plays no recorded room: a feedback delay network of 16 lines that
 * a Hadamard matrix mixes without loss, after M. Gerzon and J. M. Jot. A low-pass in each line
 * sets how fast the low and the high frequencies fade. It has no modulation and no random parts,
 * so the same input always gives the same tail.
 */
export class Reverb {
  private readonly lines: Float32Array[];
  private readonly at = new Int32Array(COUNT);
  private readonly heard = new Float64Array(COUNT);
  private readonly low = new Float64Array(COUNT);
  private readonly pass = new Float64Array(COUNT);
  private readonly keep = new Float64Array(COUNT);
  private readonly diffusers: AllPass[][];
  private readonly lowCut: number;
  private readonly bass = [0, 0];
  /** Keeps the level of the tail alike for every decay */
  private norm = 1;
  private decay = 0;
  private damping = 0;
  /** Frames of silence after which nothing is left in the lines */
  private readonly longest: number;
  private quiet = Infinity;

  constructor(private readonly rate: number) {
    const frames = (length: number) => Math.max(1, Math.round((length * rate) / 48_000));
    this.lines = LINES.map((length) => new Float32Array(frames(length)));
    this.diffusers = DIFFUSERS.map((side) => side.map((length) => new AllPass(frames(length))));
    this.lowCut = 1 - Math.exp((-2 * Math.PI * LOW_CUT_HZ) / rate);
    this.longest = frames(LINES[COUNT - 1] + DIFFUSERS[0].reduce((sum, item) => sum + item, 0));
  }

  /** Whether the tail has faded and the reverb rests until the next sound */
  get resting() {
    return this.quiet > this.longest;
  }

  private tune(decay: number, damping: number) {
    if (decay === this.decay && damping === this.damping) return;
    this.decay = decay;
    this.damping = damping;
    let power = 0;
    for (let index = 0; index < COUNT; index++) {
      // A pass through the line at 0 Hz and at the highest frequency
      const passes = (this.rate * decay) / this.lines[index].length;
      const slow = 10 ** (-3 / passes);
      const fast = 10 ** (-3 / (passes * DARKEST ** damping));
      const pole = (slow - fast) / (slow + fast);
      this.keep[index] = pole;
      this.pass[index] = slow * (1 - pole);
      power += slow ** 2 / COUNT;
    }
    this.norm = Math.sqrt((1 - power) / (COUNT / 2));
  }

  /**
   * Write the tail of the input, without the input itself.
   * @param decay Seconds until the low frequencies have fallen by 60 dB
   * @param damping From 0 to 1
   */
  process(
    input: readonly Float32Array[],
    left: Float32Array,
    right: Float32Array,
    decay: number,
    damping: number,
  ) {
    this.tune(decay, damping);
    const { lines, at, heard, low, pass, keep, bass, lowCut, norm } = this;
    const [diffuseLeft, diffuseRight] = this.diffusers;
    const [inputLeft, inputRight = inputLeft] = input;
    let peak = 0;
    if (inputLeft)
      for (let frame = 0; frame < left.length; frame++)
        peak = Math.max(peak, Math.abs(inputLeft[frame]), Math.abs(inputRight[frame]));
    if (peak === 0 && this.resting) {
      left.fill(0);
      right.fill(0);
      return;
    }
    for (let frame = 0; frame < left.length; frame++) {
      const dryLeft = inputLeft ? inputLeft[frame] : 0;
      const dryRight = inputLeft ? inputRight[frame] : 0;
      bass[0] += lowCut * (dryLeft - bass[0]);
      bass[1] += lowCut * (dryRight - bass[1]);
      let inLeft = dryLeft - bass[0];
      let inRight = dryRight - bass[1];
      for (const filter of diffuseLeft) inLeft = filter.next(inLeft);
      for (const filter of diffuseRight) inRight = filter.next(inRight);

      let wetLeft = 0;
      let wetRight = 0;
      for (let index = 0; index < COUNT; index += 2) {
        const sign = index & 2 ? -1 : 1;
        const even = lines[index][at[index]];
        const odd = lines[index + 1][at[index + 1]];
        wetLeft += sign * even;
        wetRight += sign * odd;
        heard[index] = low[index] = pass[index] * even + keep[index] * low[index];
        heard[index + 1] = low[index + 1] =
          pass[index + 1] * odd + keep[index + 1] * low[index + 1];
      }
      // The fast Hadamard transform
      for (let step = 1; step < COUNT; step *= 2) {
        for (let start = 0; start < COUNT; start += 2 * step) {
          for (let index = start; index < start + step; index++) {
            const a = heard[index];
            const b = heard[index + step];
            heard[index] = a + b;
            heard[index + step] = a - b;
          }
        }
      }
      for (let index = 0; index < COUNT; index++) {
        const line = lines[index];
        // The transform of 16 lines is four times too loud.
        line[at[index]] = heard[index] / 4 + (index & 1 ? inRight : inLeft);
        if (++at[index] === line.length) at[index] = 0;
      }
      wetLeft *= norm;
      wetRight *= norm;
      left[frame] = wetLeft;
      right[frame] = wetRight;
      peak = Math.max(peak, Math.abs(wetLeft), Math.abs(wetRight));
    }
    if (peak >= SILENCE) this.quiet = 0;
    else {
      this.quiet += left.length;
      if (this.resting) this.clear();
    }
  }

  /** What is left is too small to hear. It would slow the arithmetic down as it fades. */
  private clear() {
    for (const line of this.lines) line.fill(0);
    for (const side of this.diffusers) for (const filter of side) filter.clear();
    this.low.fill(0);
    this.bass.fill(0);
  }
}
