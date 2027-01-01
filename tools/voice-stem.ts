import { eachSpectrum, median, powerDb, sumBins } from './spectrum.js';
import type { Sound } from './audio-file.js';

export const STEM_RATE = 24_000;
const FFT_SIZE = 2048;
const bin = (hz: number) => Math.ceil((hz * FFT_SIZE) / STEM_RATE);

/** Occupancy of the vowel band, in 5 ms blocks, within 8 dB of its own peak. */
function sustain(channels: Float32Array[]) {
  const block = STEM_RATE / 200;
  const energy = new Float64Array(Math.floor(channels[0].length / block));
  const highPass = Math.exp((-2 * Math.PI * 200) / STEM_RATE);
  const lowPass = 1 - Math.exp((-2 * Math.PI * 3000) / STEM_RATE);
  for (const samples of channels) {
    let high = 0;
    let mid = 0;
    let previous = 0;
    for (let i = 0; i < energy.length * block; i++) {
      high = highPass * (high + samples[i] - previous);
      previous = samples[i];
      mid += lowPass * (high - mid);
      energy[Math.floor(i / block)] += mid * mid;
    }
  }
  const peak = energy.reduce((top, value) => Math.max(top, value), 0);
  if (!energy.length || powerDb(peak / (block * channels.length)) < -60) return 0;
  return energy.filter((value) => value >= peak * 10 ** -0.8).length / energy.length;
}

/** Three bins collect the main lobe of a Hann-windowed partial, clipped to its band. */
function peakPower(power: Float64Array, from: number, to: number) {
  let peak = from;
  for (let i = from + 1; i < to; i++) if (power[i] > power[peak]) peak = i;
  return sumBins(power, Math.max(from, peak - 1), Math.min(to, peak + 2));
}

function partialShares([left, right = left]: Float32Array[]) {
  const peaks: number[] = [];
  const highPeaks: number[] = [];
  const hop = FFT_SIZE / 4;
  eachSpectrum(left, right, FFT_SIZE, hop, (frame, a, b) => {
    const centre = frame * hop;
    if (centre < FFT_SIZE / 2 || centre + FFT_SIZE / 2 > left.length) return;
    for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) / 2;
    const body = sumBins(a, bin(150), bin(6000));
    if (powerDb(body) < -45) return;
    peaks.push(peakPower(a, bin(150), bin(6000)) / body);
    const upper = sumBins(a, bin(650), a.length);
    highPeaks.push(powerDb(upper) < -45 ? 0 : peakPower(a, bin(1000), a.length) / upper);
  });
  return peaks.length ? { beepShare: median(peaks), whistleShare: median(highPeaks) } : undefined;
}

export function measureStem(render: Sound, spans: unknown, reference?: Sound) {
  if (!Array.isArray(spans) || !spans.length) throw new Error('Supply a JSON list of intervals');
  if (render.rate !== STEM_RATE || (reference && reference.rate !== STEM_RATE))
    throw new Error('Read both stems at 24 kHz');
  const frames = Math.min(render.channels[0].length, reference?.channels[0].length ?? Infinity);
  let previousEnd = 0;
  return spans.map((span: unknown, i) => {
    if (!Array.isArray(span) || span.length !== 2 || !span.every(Number.isFinite))
      throw new Error(`Interval ${i + 1} needs [start, end] in seconds`);
    const [start, end] = span as [number, number];
    const first = Math.round(start * STEM_RATE);
    const last = Math.round(end * STEM_RATE);
    if (start < previousEnd || last <= first || last > frames)
      throw new Error(`Interval ${i + 1} overlaps, is empty or falls outside the stem`);
    previousEnd = end;
    const excerpt = (sound: Sound) => sound.channels.map((side) => side.subarray(first, last));
    const channels = excerpt(render);
    const held = sustain(channels);
    const baseline = reference && sustain(excerpt(reference));
    const shares = partialShares(channels);
    return {
      start,
      end,
      sustain: held,
      cough: baseline === undefined ? undefined : baseline - held > 0.25,
      beep: shares && shares.beepShare >= 0.9,
      whistle: shares && shares.whistleShare > 0.35,
    };
  });
}
