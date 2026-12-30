/** Measurements on offline renders, for the tests of the General MIDI instrument */
export const RATE = 48_000;

export const decibels = (ratio: number) => 20 * Math.log10(ratio);
export const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

export function rms(audio: Float32Array, from = 0, to = Infinity, rate = RATE) {
  let sum = 0;
  const start = Math.floor(from * rate);
  const end = Math.min(audio.length, Math.round(to * rate));
  for (let i = start; i < end; i++) sum += audio[i] ** 2;
  return Math.sqrt(sum / (end - start));
}

/** The level of the loudest 50 ms */
export function loudest(audio: Float32Array, rate = RATE) {
  const size = Math.round(0.05 * rate);
  let top = 0;
  for (let start = 0; start + size <= audio.length; start += size >> 1) {
    top = Math.max(top, rms(audio, start / rate, (start + size) / rate, rate));
  }
  return top;
}

/** Seconds of the last sample that is not silent, or -1 */
export function lastSound(audio: Float32Array, rate = RATE) {
  for (let i = audio.length - 1; i >= 0; i--) if (audio[i] !== 0) return i / rate;
  return -1;
}

/** The largest difference between neighbouring samples: a click shows as a large one. */
export function maxStep(audio: Float32Array, from = 0, to = Infinity, rate = RATE) {
  let max = 0;
  const end = Math.min(audio.length, Math.round(to * rate));
  for (let i = Math.floor(from * rate) + 1; i < end; i++)
    max = Math.max(max, Math.abs(audio[i] - audio[i - 1]));
  return max;
}

/** Amplitude of one frequency in a Hann window */
export function tone(audio: Float32Array, hz: number, from: number, to: number, rate = RATE) {
  const start = Math.round(from * rate);
  const size = Math.round((to - from) * rate);
  let re = 0;
  let im = 0;
  for (let i = 0; i < size; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    const w = (2 * Math.PI * hz * i) / rate;
    re += audio[start + i] * window * Math.cos(w);
    im += audio[start + i] * window * Math.sin(w);
  }
  return (4 * Math.hypot(re, im)) / size;
}

/** The strongest frequency between two limits in a span of time */
export function pitchAt(
  audio: Float32Array,
  from: number,
  to: number,
  low: number,
  high: number,
  step = (high - low) / 200,
) {
  let best = 0;
  let found = 0;
  for (let hz = low; hz <= high; hz += step) {
    const value = tone(audio, hz, from, to);
    if (value > best) [best, found] = [value, hz];
  }
  return found;
}

/** Brightness: the frequency that the changes from sample to sample point to, in Hz */
export function brightness(audio: Float32Array, from: number, to: number, rate = RATE) {
  let energy = 0;
  let change = 0;
  for (let i = Math.floor(from * rate) + 1; i < to * rate; i++) {
    energy += audio[i] ** 2;
    change += (audio[i] - audio[i - 1]) ** 2;
  }
  return (Math.asin(Math.min(1, Math.sqrt(change / energy) / 2)) * rate) / Math.PI;
}
