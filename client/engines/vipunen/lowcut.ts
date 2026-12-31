/** The two halves of a Butterworth filter of the fourth order, as the Q of each */
const SECTIONS = [0.5412, 1.3066];

/**
 * The high-pass filter behind the Low cut control: 24 dB for each octave under its frequency, on
 * both sides. It takes the bottom out of the voice, which the lowest bands of the vocoder would
 * otherwise fill with the fundamental of every note.
 */
export class LowCut {
  private hz = 0;
  /** The gain of the input and the two coefficients of the feedback, for each half */
  private readonly coefficients = new Float64Array(SECTIONS.length * 3);
  /** Two numbers of state for each half on each side */
  private readonly state = new Float64Array(SECTIONS.length * 4);

  constructor(private readonly rate: number) {}

  /** Set the frequency under which the sound is cut, in hertz */
  tune(hz: number) {
    if (hz === this.hz) return;
    this.hz = hz;
    const w = (2 * Math.PI * Math.min(hz, this.rate * 0.45)) / this.rate;
    SECTIONS.forEach((q, section) => {
      const alpha = Math.sin(w) / (2 * q);
      this.coefficients[section * 3] = (1 + Math.cos(w)) / 2 / (1 + alpha);
      this.coefficients[section * 3 + 1] = (-2 * Math.cos(w)) / (1 + alpha);
      this.coefficients[section * 3 + 2] = (1 - alpha) / (1 + alpha);
    });
  }

  /** Filter the first samples of both sides in place */
  run(left: Float64Array, right: Float64Array, length: number) {
    const { coefficients, state } = this;
    for (let section = 0; section < SECTIONS.length; section++) {
      const b = coefficients[section * 3];
      const a1 = coefficients[section * 3 + 1];
      const a2 = coefficients[section * 3 + 2];
      for (let side = 0; side < 2; side++) {
        const samples = side ? right : left;
        const at = section * 4 + side * 2;
        let s1 = state[at];
        let s2 = state[at + 1];
        for (let i = 0; i < length; i++) {
          const x = samples[i];
          const y = b * x + s1;
          s1 = -2 * b * x - a1 * y + s2;
          s2 = b * x - a2 * y;
          samples[i] = y;
        }
        // A number too small to hear would slow the arithmetic down on its way to zero.
        state[at] = Math.abs(s1) < 1e-20 ? 0 : s1;
        state[at + 1] = Math.abs(s2) < 1e-20 ? 0 : s2;
      }
    }
  }

  reset() {
    this.state.fill(0);
  }
}
