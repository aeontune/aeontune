import { describe, expect, it } from 'vitest';
import type { VocalSettings } from '../../../shared/vocal.js';
import { ILMATAR_INITIAL } from '../../engines/ilmatar/params.js';
import { renderOffline } from '../../engines/ilmatar/offline.js';
import { PitchDetector } from './pitch.js';
import { VocalProcessor } from './vocal.js';

const RATE = 48_000;
const OFF: VocalSettings = {
  root: 0,
  scale: 'chromatic',
  tune: 0,
  speedMs: 0,
  deEss: 0,
  compress: 0,
  double: 0,
};
const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const semitones = (frequency: number) => 69 + 12 * Math.log2(frequency / 440);
const decibels = (power: number) => 10 * Math.log10(power + 1e-20);
const power = (sound: Float32Array) => sound.reduce((sum, x) => sum + x * x, 0) / sound.length;

/** A voice of harmonics through two formants, whose pitch may move */
function voice(seconds: number, pitch: (time: number) => number, rate = RATE) {
  let phase = 0;
  return Float32Array.from({ length: Math.round(seconds * rate) }, (_, frame) => {
    const frequency = hz(pitch(frame / rate));
    phase = (phase + frequency / rate) % 1;
    let value = 0;
    for (let k = 1; k * frequency < 5000; k++) {
      const level = (center: number, width: number) =>
        1 / (1 + ((k * frequency - center) / width) ** 2);
      value +=
        ((level(700, 120) + 0.5 * level(1200, 150) + 0.02) / k) * Math.cos(2 * Math.PI * k * phase);
    }
    return 0.4 * value;
  });
}
function noise(seconds: number, level: number) {
  let state = 1;
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return level * (state / 2 ** 31 - 1);
  });
}
function join(...parts: Float32Array[]) {
  const sound = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    sound.set(part, at);
    at += part.length;
  }
  return sound;
}

/** The output from the moment when the first frame of the input is heard */
function treat(
  input: readonly Float32Array[],
  settings: Partial<VocalSettings>,
  { rate = RATE, block = 128 } = {},
) {
  const processor = new VocalProcessor(rate);
  const { latency } = processor;
  const frames = input[0].length;
  const length = Math.ceil((frames + latency) / block) * block;
  const padded = input.map((channel) => {
    const longer = new Float32Array(length);
    longer.set(channel);
    return longer;
  });
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let at = 0; at < length; at += block)
    processor.process(
      padded.map((channel) => channel.subarray(at, at + block)),
      left.subarray(at, at + block),
      right.subarray(at, at + block),
      { ...OFF, ...settings },
    );
  return {
    left: left.subarray(latency, latency + frames),
    right: right.subarray(latency, latency + frames),
    latency,
  };
}

/** The pitch every 4 ms, or nothing where there is no voice */
function track(sound: Float32Array, rate = RATE) {
  const detector = new PitchDetector(rate);
  const pitches: (number | undefined)[] = [];
  for (const x of sound)
    if (detector.hear(x)) {
      const period = detector.read();
      pitches.push(period ? semitones(rate / period) : undefined);
    }
  return pitches;
}
const between = (pitches: (number | undefined)[], from: number, to: number) =>
  pitches
    .slice(Math.round(from / 0.004), Math.round(to / 0.004))
    .filter((pitch) => pitch !== undefined);

/** The pitch of a steady part without the detector: how far eight periods are apart */
function steadyPitch(sound: Float32Array, near: number) {
  const part = sound.subarray(sound.length / 2 - 4000, sound.length / 2 + 4000);
  const period = RATE / hz(near);
  const alike = (lag: number) => {
    let [sum, first, second] = [0, 0, 0];
    for (let index = 0; index + lag < part.length; index++) {
      sum += part[index] * part[index + lag];
      first += part[index] ** 2;
      second += part[index + lag] ** 2;
    }
    return sum / Math.sqrt(first * second);
  };
  let best = 0;
  let highest = -1;
  for (let lag = Math.floor(8 * period * 0.96); lag < 8 * period * 1.04; lag++) {
    const value = alike(lag);
    if (value > highest) [best, highest] = [lag, value];
  }
  const [before, after] = [alike(best - 1), alike(best + 1)];
  const offset = (before - after) / (2 * (before - 2 * highest + after));
  return semitones((8 * RATE) / (best + offset));
}

describe('pitch detector', () => {
  it('reads low and high voices to the cent', () => {
    for (const pitch of [38.4, 45.3, 57.7, 69.2, 81.6]) {
      const heard = between(track(voice(0.35, () => pitch)), 0.15, 0.35);
      expect(heard.length).toBeGreaterThan(40);
      for (const value of heard) expect(Math.abs(value - pitch)).toBeLessThan(0.02);
    }
  });

  it('hears no pitch in noise and in silence', () => {
    expect(between(track(noise(0.5, 0.3)), 0, 0.5)).toEqual([]);
    expect(between(track(new Float32Array(RATE / 4)), 0, 0.25)).toEqual([]);
  });

  it('keeps its octave where an overtone is stronger than the voice itself', () => {
    const sound = Float32Array.from({ length: RATE * 0.4 }, (_, frame) => {
      const phase = (2 * Math.PI * hz(52) * frame) / RATE;
      return 0.1 * Math.cos(phase) + 0.4 * Math.cos(2 * phase) + 0.05 * Math.cos(3 * phase);
    });
    for (const value of between(track(sound), 0.15, 0.4)) expect(value).toBeCloseTo(52, 1);
  });
});

describe('vocal processor', () => {
  it('passes every sample on where all stages are off, as late as it says', () => {
    const sound = join(
      voice(0.3, (time) => 57 + time),
      noise(0.1, 0.2),
      voice(0.2, () => 44.4),
    );
    const { left, right } = treat([sound], {});
    expect(left).toEqual(sound);
    expect(right).toEqual(sound);
    for (const rate of [44_100, 96_000]) {
      const other = voice(0.2, () => 57.3, rate);
      const result = treat([other], {}, { rate });
      expect(result.left).toEqual(other);
      expect(result.latency / rate).toBeCloseTo(0.0367, 3);
    }
  });

  it('moves a wrong pitch to the note', () => {
    for (const pitch of [40.35, 57.6, 74.3]) {
      const sound = voice(0.8, () => pitch);
      expect(steadyPitch(sound, pitch)).toBeCloseTo(pitch, 2);
      const { left } = treat([sound], { tune: 100 });
      expect(Math.abs(steadyPitch(left, Math.round(pitch)) - Math.round(pitch))).toBeLessThan(0.02);
      // The vowel stays as loud as it was.
      expect(Math.abs(decibels(power(left)) - decibels(power(sound)))).toBeLessThan(0.5);
    }
  });

  it('goes a part of the way with a lower amount, and slowly with a slower speed', () => {
    const sound = voice(0.8, () => 57.4);
    expect(steadyPitch(treat([sound], { tune: 50 }).left, 57.2)).toBeCloseTo(57.2, 1);
    const slow = track(treat([sound], { tune: 100, speedMs: 200 }).left);
    const [early] = between(slow, 0.08, 0.09);
    const late = between(slow, 0.7, 0.75)[0];
    expect(early).toBeGreaterThan(57.2);
    expect(late).toBeLessThan(57.05);
  });

  it('does not carry the error of a note over to the next', () => {
    // The first note is flat and the second is right.
    const sound = voice(0.8, (time) => (time < 0.4 ? 56.6 : 60));
    const after = track(treat([sound], { tune: 100, speedMs: 200 }).left);
    for (const pitch of between(after, 0.45, 0.8)) expect(Math.abs(pitch - 60)).toBeLessThan(0.03);
  });

  it('sings the notes of the scale only', () => {
    const sound = voice(0.5, () => 61.2);
    expect(steadyPitch(treat([sound], { tune: 100 }).left, 61)).toBeCloseTo(61, 1);
    expect(steadyPitch(treat([sound], { tune: 100, scale: 'major' }).left, 62)).toBeCloseTo(62, 1);
  });

  it('leaves breath and noise alone with the hardest tuning', () => {
    const breath = noise(0.4, 0.05);
    expect(treat([breath], { tune: 100 }).left).toEqual(breath);
  });

  it('gives the same samples for every size of the blocks', () => {
    const sound = join(
      noise(0.05, 0.2),
      voice(0.3, (time) => 57.3 + Math.sin(30 * time) / 3),
    );
    const settings = { tune: 80, speedMs: 40, deEss: 60, compress: 50, double: 60 };
    const whole = treat([sound], settings, { block: 128 });
    expect(treat([sound], settings, { block: 32 }).left).toEqual(whole.left);
  });

  it('gives the same samples wherever on the clock a sound begins', () => {
    const sound = join(
      voice(0.25, (time) => 57.3 + time),
      noise(0.05, 0.1),
    );
    const settings = { tune: 80, speedMs: 40, deEss: 60, compress: 50, double: 60 };
    const { left } = treat([sound], settings);
    const pause = new Float32Array(RATE * 0.3 + 77);
    const later = treat([join(pause, sound, pause, sound)], settings).left;
    expect(later.subarray(pause.length, pause.length + sound.length)).toEqual(left);
    // The pitch starts anew after a pause. The compressor and the de-esser go on.
    const tuned = treat([join(sound, pause, sound)], { tune: 80, speedMs: 40 }).left;
    expect(tuned.subarray(sound.length + pause.length)).toEqual(tuned.subarray(0, sound.length));
  });

  it('tunes a sung line of Ilmatar whose errors are known', () => {
    const errors = [0.35, -0.3, 0.4];
    const notes = [60, 62, 64].map((pitch, index) => ({
      start: 0.05 + index * 0.4,
      end: 0.44 + index * 0.4,
      pitch: pitch + errors[index],
      velocity: 0.9,
    }));
    const values = { ...ILMATAR_INITIAL, tune: 1, vibrato: 0, turns: 0, inhale: 0 };
    const sung = renderOffline(values, notes, 1.3).left;
    const before = track(sung);
    const after = track(treat([sung], { tune: 100, scale: 'major' }).left);
    notes.forEach(({ start, end, pitch }, index) => {
      const middle = (pitches: (number | undefined)[]) =>
        between(pitches, start + 0.15, end).sort((a, b) => a - b)[25];
      expect(Math.abs(middle(before) - pitch)).toBeLessThan(0.12);
      expect(Math.abs(middle(after) - (pitch - errors[index]))).toBeLessThan(0.05);
    });
  });

  it('turns an S down by its level against the vowel, and leaves the vowel', () => {
    const vowel = voice(0.4, () => 57);
    // The difference of noise from sample to sample rises with the frequency, as an S does.
    const hiss = noise(0.15, 0.12).map((x, index, all) => x - (all[index - 1] ?? 0));
    for (const level of [1, 0.1]) {
      const sound = join(vowel, hiss, vowel).map((x) => x * level);
      const { left } = treat([sound], { deEss: 50 });
      const change = (from: number, to: number) =>
        decibels(power(left.subarray(from * RATE, to * RATE))) -
        decibels(power(sound.subarray(from * RATE, to * RATE)));
      expect(change(0.42, 0.53)).toBeLessThan(-5);
      expect(Math.abs(change(0.1, 0.38))).toBeLessThan(0.05);
      expect(Math.abs(change(0.62, 0.9))).toBeLessThan(0.05);
    }
  });

  it('brings a quiet and a loud part closer together', () => {
    const line = voice(0.8, () => 57).map((x, index) => x * (index < 0.4 * RATE ? 1 : 0.2));
    const distance = (sound: Float32Array) =>
      decibels(power(sound.subarray(0.1 * RATE, 0.38 * RATE))) -
      decibels(power(sound.subarray(0.65 * RATE, 0.8 * RATE)));
    const hard = distance(treat([line], { compress: 80 }).left);
    const light = distance(treat([line], { compress: 30 }).left);
    expect(light).toBeLessThan(distance(line) - 1);
    expect(hard).toBeLessThan(light - 3);
  });

  it('widens a voice without a change in mono', () => {
    const sound = join(
      voice(0.4, () => 57.3),
      noise(0.1, 0.1),
    );
    const settings = { tune: 100, compress: 40 };
    const narrow = treat([sound], settings);
    const wide = treat([sound], { ...settings, double: 100 });
    expect(narrow.left).toEqual(narrow.right);
    const side = wide.left.map((x, index) => (x - wide.right[index]) / 2);
    expect(decibels(power(side)) - decibels(power(narrow.left))).toBeGreaterThan(-8);
    const mono = wide.left.map((x, index) => (x + wide.right[index]) / 2 - narrow.left[index]);
    expect(Math.max(...mono.map(Math.abs))).toBeLessThan(1e-6);
  });

  it('keeps the sides of a stereo recording and stays bounded on a chord', () => {
    const lead = voice(0.4, () => 57.4);
    const { left, right } = treat([lead, lead.map((x) => x / 2)], { tune: 100 });
    expect(Math.max(...right.map((x, index) => Math.abs(x - left[index] / 2)))).toBeLessThan(1e-6);
    const other = voice(0.4, () => 61.2);
    const chord = lead.map((x, index) => x + other[index]);
    const top = (sound: Float32Array) => Math.max(...sound.map(Math.abs));
    expect(top(treat([chord], { tune: 100 }).left)).toBeLessThan(1.5 * top(chord));
  });

  it('falls silent after the sound', () => {
    const settings = { tune: 100, deEss: 50, compress: 50, double: 50 };
    const { left } = treat(
      [
        join(
          voice(0.2, () => 57.4),
          new Float32Array(RATE / 4),
        ),
      ],
      settings,
    );
    expect(left.subarray(0.3 * RATE).every((x) => x === 0)).toBe(true);
  });
});
