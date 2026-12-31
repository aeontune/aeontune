/**
 * The mouth and the nose as resonators. The mouth is eight formants in a row. The nose is six,
 * and the closed mouth beside it takes one frequency out. Both get the same sound of the vocal
 * folds, and what leaves the lips and what leaves the nose is added.
 */

const MOUTH = 8;
/** The formants above the three that the sounds move: they give a voice its own colour. */
const UPPER = [3450, 4500, 5500, 6600, 7700];
const MOUTH_WIDTHS = [0, 0, 0, 150, 190, 240, 300, 380];
const NOSE_FORMANTS = [265, 1000, 2100, 3050, 4200, 5400];
const NOSE_WIDTHS = [75, 160, 240, 300, 420, 520];
const NOSE = NOSE_FORMANTS.length;
const HOLLOW_WIDTH = 190;
/** The closed mouth also adds a formant a little above the frequency that it takes out. */
const HOLLOW_ABOVE = 1.24;

export interface Shape {
  readonly f1: number;
  readonly f2: number;
  readonly f3: number;
  readonly lips: number;
  readonly nose: number;
  readonly hollow: number;
}

/** The place of each formant of the mouth, for a head of this size */
function formant(index: number, { f1, f2, f3, lips }: Shape, size: number, pitch: number) {
  // A singer opens the mouth for a high note, so that the first formant does not fall under it.
  if (index === 0) return Math.max(f1 * size ** 0.85, lips > 0.5 ? pitch * 1.02 : 0);
  if (index === 1) return f2 * size;
  if (index === 2) return f3 * size;
  // The upper formants make room for a high third one, as in "ee".
  const push = Math.max(0, f3 + 500 - UPPER[0]) / 2 ** (index - 3);
  return (UPPER[index - 3] + push) * size;
}

const width = (index: number, hz: number, slack: number) =>
  index === 0
    ? 48 + hz * 0.05 + 70 * slack
    : index === 1
      ? 65 + hz * 0.022 + 40 * slack
      : index === 2
        ? 95 + hz * 0.02 + 40 * slack
        : MOUTH_WIDTHS[index];

/** How much a resonator raises a frequency. It leaves the lowest ones as they are. */
function response(hz: number, centre: number, wide: number) {
  const half = (wide / 2) ** 2;
  return (
    (centre ** 2 + half) / Math.sqrt(((hz - centre) ** 2 + half) * ((hz + centre) ** 2 + half))
  );
}

/** How much of a frequency gets out of a head of this shape */
export function escape(hz: number, shape: Shape, size: number, slack: number, pitch: number) {
  let power = 0;
  if (shape.lips > 0) {
    let gain = shape.lips;
    for (let index = 0; index < MOUTH; index++) {
      const centre = formant(index, shape, size, pitch);
      gain *= response(hz, centre, width(index, centre, slack));
    }
    power += gain * gain;
  }
  if (shape.nose > 0) {
    let gain = shape.nose;
    for (let index = 0; index < NOSE; index++) {
      gain *= response(hz, NOSE_FORMANTS[index] * size ** 0.6, NOSE_WIDTHS[index]);
    }
    const hollow = shape.hollow * size;
    gain *= response(hz, hollow * HOLLOW_ABOVE, HOLLOW_WIDTH * 1.3);
    gain /= response(hz, hollow, HOLLOW_WIDTH);
    power += gain * gain;
  }
  return power;
}

export class Tract {
  private readonly b = new Float64Array(MOUTH);
  private readonly c = new Float64Array(MOUTH);
  private readonly gain = new Float64Array(MOUTH);
  private readonly state = new Float64Array(MOUTH * 2);
  private readonly noseB = new Float64Array(NOSE);
  private readonly noseC = new Float64Array(NOSE);
  private readonly noseGain = new Float64Array(NOSE);
  private readonly noseState = new Float64Array(NOSE * 2);
  /** The frequency that is taken out, and the formant above it */
  private readonly hollow = new Float64Array(5);
  private readonly hollowState = new Float64Array(4);
  private lips = 0;
  private nose = 0;
  private lipsNow = 0;
  private noseNow = 0;
  private size = 0;
  private hollowAt = 0;

  constructor(private readonly rate: number) {}

  /** Move the mouth for the next samples, which are sung at `hz` */
  shape(shape: Shape, size: number, slack: number, hz: number) {
    const { rate } = this;
    const turn = (2 * Math.PI) / rate;
    for (let index = 0; index < MOUTH; index++) {
      const centre = Math.min(formant(index, shape, size, hz), rate * 0.46);
      const c = -Math.exp((-Math.PI * width(index, centre, slack)) / rate);
      const b = 2 * Math.sqrt(-c) * Math.cos(turn * centre);
      this.b[index] = b;
      this.c[index] = c;
      this.gain[index] = 1 - b - c;
    }
    this.lips = shape.lips;
    this.nose = shape.nose;
    if (size !== this.size) {
      this.size = size;
      for (let index = 0; index < NOSE; index++) {
        const c = -Math.exp((-Math.PI * NOSE_WIDTHS[index]) / rate);
        const b = 2 * Math.sqrt(-c) * Math.cos(turn * NOSE_FORMANTS[index] * size ** 0.6);
        this.noseB[index] = b;
        this.noseC[index] = c;
        this.noseGain[index] = 1 - b - c;
      }
      this.hollowAt = 0;
    }
    if (Math.abs(shape.hollow - this.hollowAt) > 1) {
      this.hollowAt = shape.hollow;
      const at = Math.min(shape.hollow * size, rate * 0.35);
      const zeroC = -Math.exp((-Math.PI * HOLLOW_WIDTH) / rate);
      const zeroB = 2 * Math.sqrt(-zeroC) * Math.cos(turn * at);
      const c = -Math.exp((-Math.PI * HOLLOW_WIDTH * 1.3) / rate);
      const b = 2 * Math.sqrt(-c) * Math.cos(turn * at * HOLLOW_ABOVE);
      this.hollow.set([zeroB, zeroC, b, c, (1 - b - c) / (1 - zeroB - zeroC)]);
    }
  }

  /** Send samples through both ways, and add what gets out to `to` */
  run(from: Float64Array, to: Float64Array, length: number) {
    const { b, c, gain, state } = this;
    const lipsStep = (this.lips - this.lipsNow) / length;
    const noseStep = (this.nose - this.noseNow) / length;
    const nose = this.nose > 1e-4 || this.noseNow > 1e-4;
    if (nose) {
      const { noseB, noseC, noseGain, noseState, hollow, hollowState } = this;
      const [zeroB, zeroC, poleB, poleC, level] = hollow;
      for (let i = 0; i < length; i++) {
        let x = from[i];
        for (let index = 0; index < NOSE; index++) {
          const y =
            noseGain[index] * x +
            noseB[index] * noseState[index * 2] +
            noseC[index] * noseState[index * 2 + 1];
          noseState[index * 2 + 1] = noseState[index * 2];
          noseState[index * 2] = y;
          x = y;
        }
        const y =
          level * (x - zeroB * hollowState[0] - zeroC * hollowState[1]) +
          poleB * hollowState[2] +
          poleC * hollowState[3];
        hollowState[1] = hollowState[0];
        hollowState[0] = x;
        hollowState[3] = hollowState[2];
        hollowState[2] = y;
        to[i] += y * (this.noseNow + noseStep * i);
      }
    }
    for (let i = 0; i < length; i++) {
      let x = from[i];
      for (let index = 0; index < MOUTH; index++) {
        const y = gain[index] * x + b[index] * state[index * 2] + c[index] * state[index * 2 + 1];
        state[index * 2 + 1] = state[index * 2];
        state[index * 2] = y;
        x = y;
      }
      to[i] += x * (this.lipsNow + lipsStep * i);
    }
    this.lipsNow = this.lips;
    this.noseNow = this.nose;
  }

  reset() {
    this.state.fill(0);
    this.noseState.fill(0);
    this.hollowState.fill(0);
    this.lipsNow = this.noseNow = 0;
  }
}
