// Ahjo Vasara (`sid`): drums in the style of the 6581 home-computer sound chip. A drum is one
// voice whose waveform and pitch a table changes on every 50 Hz frame: a frame
// of noise for the stick, then pulse or triangle falling fast in pitch. The
// voice follows the published behaviour of that chip: a 24-bit phase
// accumulator, 12-bit waveforms, a 23-bit shift register for noise, ring
// modulation of the triangle, an 8-bit envelope whose decay slows down in
// steps, and a resonant filter that is driven hard. The filter values are
// estimates, because no two of those chips filter alike.
import { downsample, finish } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN, struckFrames } from './shape.js';
import type { Strike } from './shape.js';

const CLOCK = 985248;
export const FRAME_RATE = 50;
const OVERSAMPLING = 2;
/** Clock cycles per envelope step for each of the 16 attack, decay and release rates */
const RATES = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];

type Wave = 'noise' | 'pulse' | 'triangle' | 'saw' | 'ring';

export interface SidFrame {
  wave: Wave;
  /** Hz. The chip plays the nearest pitch of its 16-bit frequency register. */
  frequency: number;
  /** Pulse width from 0 to 1 */
  width?: number;
  /** Closes the gate, which starts the release. Opening it again starts a new attack. */
  off?: boolean;
}

export interface SidDrum {
  frames: readonly SidFrame[];
  /** Rates from 0 to 15 and a sustain level from 0 to 15, as in the chip's registers */
  attack?: number;
  decay: number;
  sustain?: number;
  release?: number;
  /** Hz of the oscillator that ring modulates the triangle */
  ring?: number;
  filter?: { type: 'low' | 'band' | 'high'; cutoff: number; resonance: number };
  /** How much slower than on the chip the envelope runs, for a kick that is made longer */
  slow?: number;
  /** Seconds after the last frame for the envelope to finish */
  tail: number;
}

/** How much slower the envelope falls below each level, which bends its line into a curve */
const slowdown = (level: number) =>
  level > 93 ? 1 : level > 54 ? 2 : level > 26 ? 4 : level > 14 ? 8 : level > 6 ? 16 : 30;

export function sid(sampleRate: number, drum: SidDrum) {
  const {
    frames,
    attack = 0,
    decay,
    sustain = 0,
    release = decay,
    ring,
    filter,
    slow = 1,
    tail,
  } = drum;
  const rate = sampleRate * OVERSAMPLING;
  const cycles = CLOCK / rate;
  const frameLength = rate / FRAME_RATE;
  const length = Math.round(frames.length * frameLength + tail * rate);
  const samples = new Float32Array(length);
  const register = (frequency: number) =>
    Math.min(65535, Math.round((frequency * 16777216) / CLOCK));

  let phase = 0;
  let modulator = 0;
  const modulatorStep = ring ? register(ring) * cycles : 0;
  let shift = 0x7ffff8;
  let noise = 0;
  let level = 0;
  let stage: 'attack' | 'decay' | 'release' = 'attack';
  let counter = 0;
  let gate = true;

  // Chamberlin state-variable filter at the oversampled rate
  const f = filter ? 2 * Math.sin((Math.PI * Math.min(filter.cutoff, rate / 8)) / rate) : 0;
  const damping = filter ? 1.6 - 1.45 * filter.resonance : 0;
  let low = 0;
  let band = 0;

  let wave: Wave = 'noise';
  let step = 0;
  let width = 0.5;
  let played = 0;
  for (let i = 0; i < length; i++) {
    if (i >= Math.round(played * frameLength)) {
      const frame = frames[played++];
      if (frame) {
        wave = frame.wave;
        step = register(frame.frequency) * cycles;
        width = frame.width ?? width;
        if (gate && frame.off) stage = 'release';
        if (!gate && !frame.off) stage = 'attack';
        gate = !frame.off;
      } else if (gate) {
        gate = false;
        stage = 'release';
      }
    }

    // Envelope: a counter of clock cycles that steps the 8-bit level
    counter += cycles;
    const period =
      stage === 'attack'
        ? RATES[attack]
        : RATES[stage === 'decay' ? decay : release] * slowdown(level) * slow;
    while (counter >= period) {
      counter -= period;
      if (stage === 'attack') {
        if (++level >= 255) {
          level = 255;
          stage = 'decay';
          break;
        }
      } else if (level > (stage === 'decay' ? sustain * 17 : 0)) level--;
      else {
        counter = 0;
        break;
      }
    }

    // Oscillator: 24 bits of phase. Bit 19 going high clocks the noise register.
    const next = phase + step;
    for (
      let clocks = Math.floor(next / 1048576) - Math.floor(phase / 1048576);
      clocks > 0;
      clocks--
    ) {
      const bit = ((shift >> 22) ^ (shift >> 17)) & 1;
      shift = ((shift << 1) | bit) & 0x7fffff;
      noise =
        (((shift >> 20) & 1) << 7) |
        (((shift >> 18) & 1) << 6) |
        (((shift >> 14) & 1) << 5) |
        (((shift >> 11) & 1) << 4) |
        (((shift >> 9) & 1) << 3) |
        (((shift >> 5) & 1) << 2) |
        (((shift >> 2) & 1) << 1) |
        (shift & 1);
    }
    phase = next >= 16777216 ? next - 16777216 : next;
    modulator += modulatorStep;
    if (modulator >= 16777216) modulator -= 16777216;

    const top = Math.floor(phase / 4096);
    let value: number;
    if (wave === 'noise') value = noise << 4;
    else if (wave === 'pulse') value = top >= width * 4096 ? 4095 : 0;
    else if (wave === 'saw') value = top;
    else {
      // The triangle folds on the top bit. Ring modulation folds it on the other oscillator too.
      const fold = top >= 2048 !== (wave === 'ring' && modulator >= 8388608);
      value = ((fold ? 4095 - top : top) & 2047) << 1;
    }
    let output = ((value - 2048) / 2048) * (level / 255);

    if (filter) {
      // The filter of this chip overloads early, which is much of its grit
      const driven = Math.tanh(1.6 * output);
      low += f * band;
      const high = driven - low - damping * band;
      band += f * high;
      output = filter.type === 'low' ? low : filter.type === 'band' ? band : high;
    }
    samples[i] = output;
  }
  return finish(downsample(samples, OVERSAMPLING), sampleRate, 0.02);
}

const frames = (wave: Wave, frequencies: readonly number[], width?: number): SidFrame[] =>
  frequencies.map((frequency) => ({ wave, frequency, ...(width !== undefined && { width }) }));

const fall = (from: number, ratio: number, count: number) =>
  Array.from({ length: count }, (_, frame) => from * ratio ** frame);

const tom = (from: number): SidDrum => ({
  frames: [
    { wave: 'noise', frequency: 2400 },
    ...fall(from, 0.9, 10).map((frequency, frame): SidFrame => ({
      wave: 'pulse',
      frequency,
      width: 0.5 - 0.035 * frame,
    })),
  ],
  decay: 8,
  filter: { type: 'low', cutoff: 2600, resonance: 0.55 },
  tail: 0.12,
});

/** The kick: a frame of noise and a falling pulse, struck in whole frames */
export const sidKick = (strike: Strike = PLAIN): SidDrum => ({
  frames: [
    { wave: 'noise', frequency: 3200 },
    ...frames('pulse', struckFrames([147, 92, 69, 58, 53, 50, 48, 47, 46, 45, 44], strike), 0.38),
  ],
  decay: 8,
  filter: { type: 'low', cutoff: 2800, resonance: 0.6 },
  slow: strike.length,
  tail: 0.1 * strike.length,
});

/** The snare: a tick, two frames of body and noise that sinks in pitch while it fades */
export const sidSnare = ({ pitch, length }: Strike = PLAIN): SidDrum => ({
  frames: [
    { wave: 'noise', frequency: 2900 },
    { wave: 'pulse', frequency: 233 * pitch, width: 0.5 },
    { wave: 'triangle', frequency: 185 * pitch },
    // The noise has no pitch that a drum would be tuned to, so only its time changes.
    ...frames(
      'noise',
      struckFrames([2300, 2000, 1800, 1600, 1500, 1400, 1300], {
        pitch: 1,
        length,
        fall: length,
      }),
    ),
  ],
  decay: 7,
  filter: { type: 'band', cutoff: 2800, resonance: 0.3 },
  slow: length,
  tail: 0.1 * length,
});

/** A hi-hat: noise whose pitch and filter move together */
const sidHat =
  (frequencies: readonly number[], decay: number, tail: number) =>
  ({ pitch, length }: Strike = PLAIN): SidDrum => ({
    frames: frames('noise', struckFrames(frequencies, { pitch, length, fall: length })),
    decay,
    filter: { type: 'band', cutoff: 7000 * pitch, resonance: 0.1 },
    slow: length,
    tail: tail * length,
  });
const sidClosed = sidHat([2800, 2800], 2, 0.03);
const sidOpen = sidHat(fall(2800, 0.995, 12), 8, 0.14);

/** The wave tables of the kit */
export const sidDrums: Readonly<Record<string, SidDrum>> = {
  BD: sidKick(),
  SD: sidSnare(),
  CP: {
    frames: [
      { wave: 'noise', frequency: 1500 },
      { wave: 'noise', frequency: 1500, off: true },
      { wave: 'noise', frequency: 1350 },
      { wave: 'noise', frequency: 1350, off: true },
      ...frames('noise', [1250, 1250, 1200, 1200, 1150, 1150]),
    ],
    decay: 7,
    release: 2,
    filter: { type: 'band', cutoff: 1500, resonance: 0.4 },
    tail: 0.12,
  },
  CH: sidClosed(),
  OH: sidOpen(),
  RS: {
    frames: [
      { wave: 'noise', frequency: 3848 },
      { wave: 'pulse', frequency: 1865, width: 0.2 },
      { wave: 'pulse', frequency: 932, width: 0.2 },
    ],
    decay: 3,
    tail: 0.03,
  },
  LT: tom(131),
  MT: tom(185),
  HT: tom(262),
  CY: {
    frames: frames('noise', fall(3000, 0.992, 40)),
    decay: 10,
    filter: { type: 'band', cutoff: 5500, resonance: 0.1 },
    tail: 0.5,
  },
  CB: {
    frames: frames('ring', fall(587, 1, 6)),
    decay: 6,
    ring: 845,
    filter: { type: 'band', cutoff: 1700, resonance: 0.5 },
    tail: 0.14,
  },
};

export const ahjoVasaraKit: Readonly<Record<string, Render>> = {
  ...Object.fromEntries(
    Object.entries(sidDrums).map(([id, drum]) => [
      id,
      (sampleRate: number) => sid(sampleRate, drum),
    ]),
  ),
  BD: (sampleRate, strike) => sid(sampleRate, sidKick(strike)),
  SD: (sampleRate, strike) => sid(sampleRate, sidSnare(strike)),
  CH: (sampleRate, strike) => sid(sampleRate, sidClosed(strike)),
  OH: (sampleRate, strike) => sid(sampleRate, sidOpen(strike)),
};
