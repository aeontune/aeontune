// Chip: drums the way chip musicians make them on an 8-bit console sound chip
// with two pulse channels, a triangle channel and a noise channel. A drum is a
// short table of register values, one row per 60 Hz video frame. The channels
// follow the published behaviour of that chip: timers that divide the CPU
// clock, a 32-step triangle, 8-step pulse duties, a 15-bit shift register for
// noise in a long and a short mode, and volumes of 0 to 15. One thing differs:
// the pulse and noise channels swing around zero here, where the chip's swing
// up from zero and leave the centring to the console's output filters. That
// keeps a thump out of every hat.
import { Biquad, downsample, finish } from './dsp.js';
import type { Render } from './dsp.js';
import { PLAIN, struckFrames } from './shape.js';
import type { Strike } from './shape.js';

const CPU = 1789773;
export const FRAME_RATE = 60;
/** CPU cycles between two steps of the noise shift register, by period index */
const NOISE_PERIODS = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];
const DUTIES = [0b01000000, 0b01100000, 0b01111000];
const TRIANGLE = Array.from({ length: 32 }, (_, step) => (step < 16 ? 15 - step : step - 16));
// Linear approximation of the chip's output mixer
const PULSE_GAIN = 0.00752;
const TRIANGLE_GAIN = 0.00851;
const NOISE_GAIN = 0.00494;
const OVERSAMPLING = 2;

interface Pulse {
  /** Hz. The channel plays the nearest pitch that its 11-bit timer can make. */
  frequency: number;
  /** 0 for 12.5 %, 1 for 25 %, 2 for 50 % */
  duty: 0 | 1 | 2;
  /** 0 to 15 */
  volume: number;
}

/** The registers during one video frame. A channel that is left out is silent. */
export interface ChipFrame {
  /** Hz of the triangle channel, which has no volume. Without it the channel halts where it is. */
  triangle?: number;
  noise?: { period: number; volume: number; short?: boolean };
  pulse?: Pulse;
  pulse2?: Pulse;
}

/** One channel as a level that holds between clock edges */
class Stepped {
  value = 0;
  /** CPU cycles between clocks. 0 stops the channel. */
  period = 0;
  private left = 0;
  constructor(private readonly clock: () => number) {}

  /** The mean level over the next `cycles` CPU cycles */
  advance(cycles: number) {
    if (!this.period) return this.value;
    let sum = 0;
    let remaining = cycles;
    while (this.left <= remaining) {
      sum += this.value * this.left;
      remaining -= this.left;
      this.value = this.clock();
      this.left = this.period;
    }
    this.left -= remaining;
    return (sum + this.value * remaining) / cycles;
  }
}

/**
 * The channels of the chip playing a table of frames. A halted triangle holds
 * its level, so the sound rests for a few frames while the output filter
 * settles. `clock` is how much faster the whole chip and its output run, with the frames as they are.
 */
export function chip(sampleRate: number, frames: readonly ChipFrame[], clock = 1) {
  const tail = frames.some(({ triangle }) => triangle) ? 3 : 1;
  const rate = sampleRate * OVERSAMPLING;
  const cycles = (CPU * clock) / rate;
  const length = Math.round(((frames.length + tail) * rate) / FRAME_RATE);
  const samples = new Float32Array(length);

  // The triangle starts in the middle of its range, where a halted channel rests in this model
  let triangleStep = 8;
  const triangle = new Stepped(() => TRIANGLE[(triangleStep = (triangleStep + 1) & 31)]);
  triangle.value = TRIANGLE[triangleStep];
  const rest = TRIANGLE_GAIN * triangle.value;

  let register = 1;
  let short = false;
  let noiseVolume = 0;
  const noise = new Stepped(() => {
    const feedback = (register ^ (register >> (short ? 6 : 1))) & 1;
    register = (register >> 1) | (feedback << 14);
    return register & 1 ? -0.5 : 0.5;
  });
  noise.value = -0.5;

  const pulseChannel = () => {
    let step = 0;
    const state = { duty: DUTIES[2], high: 0.5, volume: 0 };
    const channel = new Stepped(
      () => ((state.duty >> (7 - (step = (step + 1) & 7))) & 1) - state.high,
    );
    return { state, channel };
  };
  const pulses = [pulseChannel(), pulseChannel()];

  let index = 0;
  for (let frame = 0; frame < frames.length + tail; frame++) {
    const registers: ChipFrame = frames[frame] ?? {};
    triangle.period = registers.triangle
      ? Math.max(2, Math.round(CPU / (32 * registers.triangle)))
      : 0;
    noise.period = registers.noise ? NOISE_PERIODS[registers.noise.period] : 0;
    noiseVolume = registers.noise ? Math.round(registers.noise.volume) & 15 : 0;
    short = !!registers.noise?.short;
    [registers.pulse, registers.pulse2].forEach((pulse, channel) => {
      const { state, channel: stepped } = pulses[channel];
      // The timer counts in steps of 16 CPU cycles per period, which is what detunes high notes
      stepped.period = pulse ? 2 * Math.max(9, Math.round(CPU / (16 * pulse.frequency))) : 0;
      state.volume = pulse ? Math.round(pulse.volume) & 15 : 0;
      if (pulse) {
        state.duty = DUTIES[pulse.duty];
        state.high = [0.125, 0.25, 0.5][pulse.duty];
      }
    });
    const end = Math.min(length, Math.round(((frame + 1) * rate) / FRAME_RATE));
    for (; index < end; index++) {
      samples[index] =
        TRIANGLE_GAIN * triangle.advance(cycles) +
        NOISE_GAIN * noiseVolume * noise.advance(cycles) +
        PULSE_GAIN *
          (pulses[0].state.volume * pulses[0].channel.advance(cycles) +
            pulses[1].state.volume * pulses[1].channel.advance(cycles)) -
        rest;
    }
  }

  const output = downsample(samples, OVERSAMPLING);
  // The console's output stage: a high-pass that removes what is left of the offset and a gentle low-pass
  const centre = Biquad.highpass(sampleRate, 37);
  const smooth = Biquad.lowpass(sampleRate, 14000 * clock);
  for (let i = 0; i < output.length; i++) output[i] = smooth.process(centre.process(output[i]));
  return finish(output, sampleRate, 0.004);
}

const fall = (from: number, ratio: number, count: number) =>
  Array.from({ length: count }, (_, frame) => from * ratio ** frame);

const noiseFrames = (
  period: number | readonly number[],
  volumes: readonly number[],
  short = false,
) =>
  volumes.map((volume, frame): ChipFrame => ({
    noise: {
      period: typeof period === 'number' ? period : period[Math.min(frame, period.length - 1)],
      volume,
      short,
    },
  }));

const tom = (from: number): readonly ChipFrame[] =>
  fall(from, 0.88, 9).map((triangle, frame) => ({
    triangle,
    ...(frame === 0 && { noise: { period: 6, volume: 6 } }),
  }));

/** The kick: a falling triangle with a tick of noise, struck in whole frames */
export const chipKick = (strike: Strike = PLAIN) =>
  struckFrames([220, 147, 104, 82, 69, 61, 55, 55, 55], strike).map(
    (triangle, frame): ChipFrame => ({
      triangle,
      ...(frame < 2 && { noise: { period: frame ? 12 : 9, volume: frame ? 4 : 9 } }),
    }),
  );

/** The snare: noise that fades over a table of volumes, on three frames of triangle */
export const chipSnare = ({ pitch, length }: Strike = PLAIN) => {
  const volumes = [15, 12, 10, 8, 6, 5, 4, 3, 2, 1];
  const struck = Array.from(
    { length: Math.max(1, Math.round(volumes.length * length)) },
    (_, frame) => volumes[Math.min(volumes.length - 1, Math.round(frame / length))],
  );
  return noiseFrames([6, 8, 9, 9, 10], struck).map((frame, index) => ({
    ...frame,
    ...(index < 3 && { triangle: [330, 247, 196][index] * pitch }),
  }));
};

/** A hi-hat: noise over a table of volumes, which a longer one runs through in more frames */
const chipHat =
  (period: number, volumes: readonly number[]) =>
  ({ length }: Strike = PLAIN) => {
    const count = Math.max(1, Math.round(volumes.length * length));
    const last = volumes.length - 1;
    return noiseFrames(
      period,
      Array.from({ length: count }, (_, frame) => {
        const place = count > 1 ? (frame * last) / (count - 1) : 0;
        const from = volumes[Math.floor(place)];
        return Math.round(from + (place % 1) * (volumes[Math.ceil(place)] - from));
      }),
    );
  };
const chipClosed = chipHat(2, [10, 5, 2]);
const chipOpen = chipHat(3, [11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);

/** The register tables of the kit */
export const chipFrames: Readonly<Record<string, readonly ChipFrame[]>> = {
  BD: chipKick(),
  SD: chipSnare(),
  CP: noiseFrames(7, [14, 3, 12, 3, 11, 8, 6, 4, 3, 2, 1]),
  CH: chipClosed(),
  OH: chipOpen(),
  RS: [
    { pulse: { frequency: 1760, duty: 0, volume: 12 }, noise: { period: 4, volume: 6 } },
    { pulse: { frequency: 1760, duty: 0, volume: 4 } },
  ],
  LT: tom(147),
  MT: tom(196),
  HT: tom(262),
  CY: noiseFrames(
    [4, 4, 5],
    Array.from({ length: 60 }, (_, frame) => 15 - Math.floor(frame / 4)),
  ),
  // The short mode repeats after 93 steps, which turns the noise into a metallic buzz
  RD: noiseFrames(2, [12, 9, 7, 6, 5, 4, 4, 3, 3, 2, 2, 2, 1, 1, 1], true),
  CB: [13, 11, 9, 7, 6, 5, 4, 3, 2, 2, 1, 1].map((volume) => ({
    pulse: { frequency: 540, duty: 1, volume },
    pulse2: { frequency: 800, duty: 1, volume },
  })),
  CL: [13, 7, 3, 1].map((volume) => ({ pulse: { frequency: 2489, duty: 2, volume } })),
};

export const chipKit: Readonly<Record<string, Render>> = {
  ...Object.fromEntries(
    Object.entries(chipFrames).map(([id, frames]) => [
      id,
      (sampleRate: number) => chip(sampleRate, frames),
    ]),
  ),
  BD: (sampleRate, strike) => chip(sampleRate, chipKick(strike)),
  SD: (sampleRate, strike) => chip(sampleRate, chipSnare(strike)),
  // The noise has only a few pitches, an octave apart, so a hat is tuned with the clock of the chip.
  CH: (sampleRate, strike) => chip(sampleRate, chipClosed(strike), strike?.pitch),
  OH: (sampleRate, strike) => chip(sampleRate, chipOpen(strike), strike?.pitch),
};
