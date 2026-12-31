/** The frequency, in hertz, where pink noise is as strong as the white noise that it is made of */
const PIVOT = 1000;
/** The rate, in hertz, at which the white noise is taken as it is */
const REFERENCE_RATE = 48_000;
/** The corners, in hertz, where the noise starts to fall. It levels off an octave above each. */
const CORNERS = [10, 40, 160, 640, 2560, 10_240];

/**
 * Pink noise: noise that falls by 3 dB for each octave, so that every octave is equally strong.
 *
 * White noise passes a row of gentle steps. Each step falls by 6 dB over one octave and is flat
 * over the next, and steps two octaves apart add up to a slope of 3 dB per octave. The corners
 * are set from the sample rate, so the noise is the same at every rate.
 *
 * The noise has a seeded generator of its own. The generator of the engine is one sequence that
 * the phases of the notes and the inner voice share, and a number taken from it would change
 * everything that follows.
 */
export class PinkNoise {
  private seed = 0x6d2b79f5;
  private readonly gain: number;
  private readonly poles = new Float64Array(CORNERS.length);
  private readonly zeros = new Float64Array(CORNERS.length);
  private readonly state = new Float64Array(CORNERS.length);

  constructor(rate: number) {
    const w = (2 * Math.PI * PIVOT) / rate;
    let power = 1;
    CORNERS.forEach((corner, index) => {
      const pole = Math.exp((-2 * Math.PI * corner) / rate);
      const zero = Math.exp((-4 * Math.PI * corner) / rate);
      this.poles[index] = pole;
      this.zeros[index] = zero;
      power *=
        (1 + zero * zero - 2 * zero * Math.cos(w)) / (1 + pole * pole - 2 * pole * Math.cos(w));
    });
    // White noise spreads over more hertz at a higher rate, so it is weaker in each of them.
    this.gain = Math.sqrt(rate / REFERENCE_RATE / power);
  }

  next() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    let sample = (this.seed / 0x8000_0000 - 1) * this.gain;
    const { poles, zeros, state } = this;
    for (let index = 0; index < poles.length; index++) {
      const out = sample + state[index];
      state[index] = poles[index] * out - zeros[index] * sample;
      sample = out;
    }
    return sample;
  }

  reset() {
    this.state.fill(0);
  }
}
