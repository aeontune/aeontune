/** Short-time spectra for the song tools. Plain arithmetic, for tests on made signals too. */

export class Fft {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly order: Uint32Array;

  /** @param size A power of two */
  constructor(readonly size: number) {
    const bits = Math.log2(size);
    if (!Number.isInteger(bits)) throw new Error('The size of an FFT is a power of two');
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) =>
      Math.cos((2 * Math.PI * i) / size),
    );
    this.sin = Float64Array.from({ length: size / 2 }, (_, i) =>
      Math.sin((2 * Math.PI * i) / size),
    );
    this.order = new Uint32Array(size);
    for (let i = 0; i < size; i++)
      this.order[i] = (this.order[i >> 1] >> 1) | (i & 1 ? size >> 1 : 0);
  }

  /** Forward, in place */
  run(re: Float64Array, im: Float64Array) {
    const { size, cos, sin, order } = this;
    for (let i = 0; i < size; i++) {
      const j = order[i];
      if (j <= i) continue;
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let from = 0; from < size; from += 2 * half) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = from + j;
          const b = a + half;
          const x = re[b] * cos[k] + im[b] * sin[k];
          const y = im[b] * cos[k] - re[b] * sin[k];
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
      }
    }
  }
}

export const hann = (size: number) =>
  Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));

/**
 * The power spectra of two signals at once, which saves half of the work. Frame `t` is centered
 * on sample `t * hop`. The arrays are used again for the next frame. A sine of amplitude 1 has
 * the power 1 summed over the bins around it.
 */
export function eachSpectrum(
  a: Float32Array,
  b: Float32Array,
  size: number,
  hop: number,
  visit: (frame: number, a: Float64Array, b: Float64Array) => void,
) {
  const fft = new Fft(size);
  const window = hann(size);
  const energy = window.reduce((sum, value) => sum + value * value, 0);
  const scale = 4 / (size * energy) / 2;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const powerA = new Float64Array(size / 2 + 1);
  const powerB = new Float64Array(size / 2 + 1);
  const frames = Math.ceil(a.length / hop);
  for (let frame = 0; frame < frames; frame++) {
    const from = frame * hop - size / 2;
    for (let i = 0; i < size; i++) {
      re[i] = (a[from + i] ?? 0) * window[i];
      im[i] = (b[from + i] ?? 0) * window[i];
    }
    fft.run(re, im);
    for (let k = 0; k <= size / 2; k++) {
      const j = (size - k) % size;
      powerA[k] = (((re[k] + re[j]) ** 2 + (im[k] - im[j]) ** 2) / 4) * scale * 2;
      powerB[k] = (((im[k] + im[j]) ** 2 + (re[j] - re[k]) ** 2) / 4) * scale * 2;
    }
    visit(frame, powerA, powerB);
  }
}

export const powerDb = (power: number) => 10 * Math.log10(Math.max(power, 1e-12));

/** The bins between frequencies, each band with at least one bin */
export function bandBins(edges: readonly number[], size: number, rate: number): number[] {
  const bins = edges.map((hz) => Math.min(size / 2, Math.round((hz * size) / rate)));
  for (let i = 1; i < bins.length; i++) bins[i] = Math.max(bins[i], bins[i - 1] + 1);
  return bins;
}

export function sumBins(power: Float64Array, from: number, to: number) {
  let sum = 0;
  for (let k = from; k < to; k++) sum += power[k];
  return sum;
}

/** Frequencies in equal steps of pitch */
export const logEdges = (low: number, high: number, bands: number) =>
  Array.from({ length: bands + 1 }, (_, i) => low * (high / low) ** (i / bands));

export function percentile(values: ArrayLike<number>, share: number) {
  const sorted = Float64Array.from(values).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] : 0;
}

export const median = (values: ArrayLike<number>) => percentile(values, 0.5);

export function correlation(a: ArrayLike<number>, b: ArrayLike<number>) {
  const n = Math.min(a.length, b.length);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i] / n;
    mb += b[i] / n;
  }
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
