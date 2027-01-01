// The controls of a drum in a form that a sound can be rendered with, and the
// two of them that work on every finished sound alike.
import { DRUM_CONTROLS, DRUM_SETTINGS } from '../../shared/drum-shapes.js';
import type { DrumShape } from '../../shared/drum-shapes.js';
import { Biquad } from './dsp.js';

/** What a renderer changes in its sound, as factors. All of them are 1 for the sound as it is. */
export interface Strike {
  /** On every pitch of the drum */
  pitch: number;
  /** On the time in which it dies away */
  length: number;
  /** On the time in which its pitch falls */
  fall: number;
}

/**
 * The table of pitches of a kick that is written frame by frame, struck: as many frames as the
 * length asks for, with the pitches spread over the time of the fall and the last one held.
 */
export function struckFrames(pitches: readonly number[], { pitch, length, fall }: Strike) {
  const last = pitches.length - 1;
  return Array.from({ length: Math.max(1, Math.round(pitches.length * length)) }, (_, frame) => {
    const place = Math.min(last, frame / fall);
    const from = pitches[Math.floor(place)];
    const to = pitches[Math.min(last, Math.floor(place) + 1)];
    return pitch * from * (to / from) ** (place % 1);
  });
}

export const PLAIN: Strike = { pitch: 1, length: 1, fall: 1 };

export const strikeOf = ({ tune = 0, length = 1, fall = 1 }: DrumShape): Strike => ({
  pitch: 2 ** (tune / 12),
  length,
  fall,
});

/** Whether a shape leaves the sound as it is */
export const isPlain = (shape: DrumShape) =>
  DRUM_CONTROLS.every(
    (name) => (shape[name] ?? DRUM_SETTINGS[name].initial) === DRUM_SETTINGS[name].initial,
  );

/** Seconds in which the click is over and the body begins */
const CLICK = 0.004;
const RISE = 0.02;

/** A sound with everything behind its click louder or softer. The click stays as it is. */
export function weigh(samples: Float32Array, sampleRate: number, decibels = 0) {
  if (!decibels) return samples;
  const gain = 10 ** (decibels / 20);
  return samples.map((value, i) => {
    const place = Math.min(1, Math.max(0, (i / sampleRate - CLICK) / RISE));
    // In decibels along a raised cosine, so that the level has no corner
    return value * (place === 1 ? gain : gain ** (0.5 - 0.5 * Math.cos(Math.PI * place)));
  });
}

/** Hz around which Tone tilts a hat: its noise and metal below, its air above */
const AIR = 8000;

/**
 * A sound whose top is louder or softer against the rest. It keeps the energy that it has, so that
 * the control changes the color of a hat and its volume knob the level.
 */
export function tinted(samples: Float32Array, sampleRate: number, decibels = 0) {
  if (!decibels) return samples;
  const shelf = Biquad.highshelf(sampleRate, AIR, decibels);
  const output = samples.map((value) => shelf.process(value));
  let before = 0;
  let after = 0;
  for (let i = 0; i < samples.length; i++) {
    before += samples[i] ** 2;
    after += output[i] ** 2;
  }
  const gain = after > 0 ? Math.sqrt(before / after) : 1;
  return output.map((value) => value * gain);
}

/** What the controls that need no renderer make of a finished sound */
export const colored = (samples: Float32Array, sampleRate: number, { body, tone }: DrumShape) =>
  tinted(weigh(samples, sampleRate, body), sampleRate, tone);
