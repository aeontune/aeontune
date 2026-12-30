// Measurements of a rendered sound, for the tests that stand in for listening.

/** The magnitude of each frequency bin of the samples, zero-padded to a power of two */
export function spectrum(samples: Float32Array) {
  let size = 1;
  while (size < samples.length) size *= 2;
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  real.set(samples);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let length = 2; length <= size; length *= 2) {
    const angle = (-2 * Math.PI) / length;
    for (let start = 0; start < size; start += length) {
      for (let k = 0; k < length / 2; k++) {
        const cos = Math.cos(angle * k);
        const sin = Math.sin(angle * k);
        const a = start + k;
        const b = a + length / 2;
        const re = real[b] * cos - imaginary[b] * sin;
        const im = real[b] * sin + imaginary[b] * cos;
        real[b] = real[a] - re;
        imaginary[b] = imaginary[a] - im;
        real[a] += re;
        imaginary[a] += im;
      }
    }
  }
  const magnitudes = new Float64Array(size / 2);
  for (let i = 0; i < magnitudes.length; i++) magnitudes[i] = Math.hypot(real[i], imaginary[i]);
  return magnitudes;
}

/** The frequency with the most energy between two frequencies, in Hz */
export function dominant(samples: Float32Array, sampleRate: number, from = 20, to = 20000) {
  // Padding to a second or more gives bins of 1 Hz or less
  const padded = new Float32Array(Math.max(samples.length, 2 * sampleRate));
  padded.set(samples);
  const magnitudes = spectrum(padded);
  const width = sampleRate / (2 * magnitudes.length);
  let best = Math.ceil(from / width);
  for (let bin = best; bin < Math.min(magnitudes.length, to / width); bin++)
    if (magnitudes[bin] > magnitudes[best]) best = bin;
  return best * width;
}

/** The centre of mass of the power spectrum in Hz. Bright sounds have a high one. */
export function centroid(samples: Float32Array, sampleRate: number) {
  const magnitudes = spectrum(samples);
  const width = sampleRate / (2 * magnitudes.length);
  let weighted = 0;
  let total = 0;
  for (let bin = 0; bin < magnitudes.length; bin++) {
    const power = magnitudes[bin] ** 2;
    weighted += power * bin * width;
    total += power;
  }
  return weighted / total;
}

export function rms(samples: Float32Array, from = 0, to = samples.length) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

/** Seconds until the sound has fallen for good to a fraction of its peak */
export function soundingTime(samples: Float32Array, sampleRate: number, fraction = 0.01) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  let last = samples.length - 1;
  while (last > 0 && Math.abs(samples[last]) < peak * fraction) last--;
  return last / sampleRate;
}

/**
 * Cycles per second between two times, counted from the upward zero crossings.
 * A crossing counts once the wave has been well below zero, so that a step of
 * a coarse wave that rests on zero is not counted several times.
 */
export function pitch(samples: Float32Array, sampleRate: number, from: number, to: number) {
  const first = Math.max(1, Math.round(from * sampleRate));
  const last = Math.min(samples.length, Math.round(to * sampleRate));
  let peak = 0;
  for (let i = first; i < last; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const crossings: number[] = [];
  let armed = false;
  for (let i = first; i < last; i++) {
    if (samples[i] < -0.2 * peak) armed = true;
    if (armed && samples[i - 1] < 0 && samples[i] >= 0) {
      crossings.push(i - samples[i] / (samples[i] - samples[i - 1]));
      armed = false;
    }
  }
  if (crossings.length < 2) return 0;
  return ((crossings.length - 1) * sampleRate) / (crossings[crossings.length - 1] - crossings[0]);
}

/**
 * How alike the spectra of two sounds are, from 0 for nothing in common to 1
 * for the same balance of frequencies. Compared in bands of a third of an octave.
 */
export function likeness(a: Float32Array, b: Float32Array, sampleRate: number) {
  const bands = (samples: Float32Array) => {
    const padded = new Float32Array(2 * sampleRate);
    padded.set(samples.subarray(0, padded.length));
    const magnitudes = spectrum(padded);
    const width = sampleRate / (2 * magnitudes.length);
    const energy = new Float64Array(30);
    for (let bin = Math.ceil(25 / width); bin < magnitudes.length; bin++) {
      const band = Math.floor(3 * Math.log2((bin * width) / 25));
      if (band < energy.length) energy[band] += magnitudes[bin] ** 2;
    }
    return energy.map(Math.sqrt);
  };
  const x = bands(a);
  const y = bands(b);
  let dot = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < x.length; i++) {
    dot += x[i] * y[i];
    xx += x[i] * x[i];
    yy += y[i] * y[i];
  }
  return dot / Math.sqrt(xx * yy);
}
