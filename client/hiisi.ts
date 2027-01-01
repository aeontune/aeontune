/*!
 * Signal model of Hiisi (`acid`), a monophonic bass synthesizer after the Roland TB-303.
 *
 * The diode ladder update, its coefficient fits, the measured cutoff and envelope modulation
 * mapping and the corner frequencies of the coupling filters come from Open303:
 *
 * Copyright (c) 2009 Robin Schmidt (www.rs-met.com)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
import {
  DEFAULT_TB303,
  TB303_KNOBS,
  TB303_MAX_CUTOFF,
  TB303_MIN_CUTOFF,
} from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import type { Synth } from './engines/wasm-synth.js';

export interface HiisiNote {
  /** Seconds on the clock of the caller */
  start: number;
  end: number;
  pitch: number;
  accent: boolean;
  /** Glide from the sounding note without a new attack */
  slide: boolean;
  level: number;
}

/** 100 kΩ and 220 nF in the pitch line */
const SLIDE_SECONDS = 0.022;
const AMP_DECAY_SECONDS = 1.23;
// The panel times of 200 ms to 2 s run until the envelope has faded, like the 60 ms of a slide.
// These are the time constants.
const MIN_DECAY_SECONDS = 0.071;
const MAX_DECAY_SECONDS = 0.71;
/** An unaccented note holds its level after the gate and then falls in a straight line. */
const RELEASE_HOLD_SECONDS = 0.008;
const RELEASE_FALL_SECONDS = 0.008;
const TUNING_SEMITONES = 5;
const OUTPUT_LEVEL = 0.65;

// Accent sweep, after the circuit notes of Robin Whittle (firstpr.com.au/rwi/dfish). The envelope
// feeds one end of the second half of the resonance control through a diode and 47 kΩ. A 1 µF
// capacitor hangs from the other end, and the wiper drives the filter through 100 kΩ. The charge
// that is left lifts the next accent.
const SWEEP_CAPACITOR = 1e-6;
const SWEEP_SOURCE = 47e3;
const SWEEP_LOAD = 100e3;
const SWEEP_POT = 100e3;
const SWEEP_OCTAVES = 3;

const pole = (seconds: number, rate: number) => Math.exp(-1 / (seconds * rate));

class HighPass {
  private x = 0;
  private y = 0;
  private readonly a: number;
  constructor(hz: number, rate: number) {
    this.a = Math.exp((-2 * Math.PI * hz) / rate);
  }
  next(input: number) {
    this.y = 0.5 * (1 + this.a) * (input - this.x) + this.a * this.y;
    this.x = input;
    return this.y;
  }
  reset() {
    this.x = this.y = 0;
  }
}

/** Second-order lowpass from the Audio EQ Cookbook */
class LowPass {
  private s1 = 0;
  private s2 = 0;
  private readonly b: number;
  private readonly a1: number;
  private readonly a2: number;
  constructor(hz: number, q: number, rate: number) {
    const w = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(w) / (2 * q);
    this.b = (1 - Math.cos(w)) / 2 / (1 + alpha);
    this.a1 = (-2 * Math.cos(w)) / (1 + alpha);
    this.a2 = (1 - alpha) / (1 + alpha);
  }
  next(input: number) {
    const output = this.b * input + this.s1;
    this.s1 = 2 * this.b * input - this.a1 * output + this.s2;
    this.s2 = this.b * input - this.a2 * output;
    return output;
  }
  reset() {
    this.s1 = this.s2 = 0;
  }
}

/** Smooths the reset of a naive ramp. `t` is the phase and `dt` its step. */
function blep(t: number, dt: number) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

export function envelopeModulation(cutoff: number, amount: number) {
  const low = 3.773996325111173 * amount + 0.736965594166206;
  const high = 4.194548788411135 * amount + 0.864344900642434;
  return {
    scale: (1 - cutoff) * low + cutoff * high,
    offset: 0.048292930943553 * cutoff + 0.294391201442418,
  };
}

/** Four-pole diode ladder with a highpass in the feedback path */
export class DiodeLadder {
  private y1 = 0;
  private y2 = 0;
  private y3 = 0;
  private y4 = 0;
  private b = 0;
  private k = 0;
  private g = 1;
  private readonly feedback: HighPass;
  constructor(private readonly rate: number) {
    this.feedback = new HighPass(150, rate);
  }

  tune(hz: number, resonance: number) {
    const r = (1 - Math.exp(-3 * resonance)) / (1 - Math.exp(-3));
    const f = (Math.min(20_000, Math.max(200, hz)) * Math.SQRT1_2) / this.rate;
    this.b = (0.00045522346 + 6.1922189 * f) / (1 + 12.358354 * f + 4.4156345 * f * f);
    const k =
      f * (f * (f * (f * (f * (f + 7198.6997) - 5837.7917) - 476.47308) + 614.95611) + 213.87126) +
      16.998792;
    this.g = ((k / 17 - 1) * r + 1) * (1 + r);
    this.k = k * r;
  }

  next(input: number) {
    const { b } = this;
    const y0 = input - this.feedback.next(this.k * this.y4);
    this.y1 += 2 * b * (y0 - this.y1 + this.y2);
    this.y2 += b * (this.y1 - 2 * this.y2 + this.y3);
    this.y3 += b * (this.y2 - 2 * this.y3 + this.y4);
    this.y4 += b * (this.y3 - 2 * this.y4);
    return 2 * this.g * this.y4;
  }

  reset() {
    this.y1 = this.y2 = this.y3 = this.y4 = 0;
    this.feedback.reset();
  }
}

export class Hiisi implements Synth<HiisiNote> {
  private readonly knobs = { ...DEFAULT_TB303 } as {
    -readonly [K in keyof Tb303Settings]: Tb303Settings[K];
  };
  private readonly smoothed = { ...DEFAULT_TB303 } as Record<(typeof TB303_KNOBS)[number], number>;
  private queue: HiisiNote[] = [];
  private current?: HiisiNote;
  private gate = false;
  private idle = true;
  private settled = false;
  private phase = 0;
  private pitch = 36;
  private envelope = 0;
  private amp = 0;
  private charge = 0;
  /** Seconds since the gate closed */
  private released = 0;
  private level = 1;
  private readonly oversampling: number;
  private readonly smoothing: number;
  private readonly glide: number;
  private readonly ampDecay: number;
  private readonly accentRelease: number;
  private readonly ladder: DiodeLadder;
  private readonly input: HighPass;
  private readonly output: HighPass;
  private readonly declick: LowPass;
  private readonly decimators: LowPass[];

  constructor(private readonly rate: number) {
    this.oversampling = rate > 64_000 ? 2 : 4;
    const inner = rate * this.oversampling;
    this.smoothing = 1 - pole(0.005, rate);
    this.glide = 1 - pole(SLIDE_SECONDS, rate);
    this.ampDecay = pole(AMP_DECAY_SECONDS, rate);
    this.accentRelease = pole(0.05, rate);
    this.ladder = new DiodeLadder(inner);
    this.input = new HighPass(44.486, inner);
    this.output = new HighPass(24.167, rate);
    this.declick = new LowPass(200, Math.SQRT1_2, rate);
    // Fourth-order Butterworth. The ladder has already removed most of the top octave.
    this.decimators = [0.5412, 1.3066].map((q) => new LowPass(18_000, q, inner));
  }

  set(values: Readonly<Record<string, number>>) {
    for (const id in values) this.turn(id, values[id]);
  }

  turn(id: string, value: number) {
    if (id === 'wave') this.knobs.wave = value < 0.5 ? 'saw' : 'square';
    else if (id === 'tuning' || (TB303_KNOBS as readonly string[]).includes(id))
      this.knobs[id as 'tuning' | (typeof TB303_KNOBS)[number]] = value;
  }

  /** Add notes in time order. A note that already sounds only takes its new end. */
  add(notes: readonly HiisiNote[]) {
    for (const note of notes) {
      if (this.current && Math.abs(this.current.start - note.start) < 1e-4) this.current = note;
      else this.queue.push(note);
    }
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.idle && !this.queue.length;
  }

  /** Forget the notes that have not started. A sounding note keeps its end. */
  clear() {
    this.queue = [];
  }

  /** Forget everything and release the sounding note. */
  silence() {
    this.queue = [];
    this.current = undefined;
    this.gate = false;
  }

  private strike(note: HiisiNote) {
    const slide = note.slide && this.gate;
    if (!slide) {
      if (this.idle) {
        this.ladder.reset();
        this.input.reset();
        this.output.reset();
        this.declick.reset();
        for (const filter of this.decimators) filter.reset();
      }
      this.pitch = note.pitch;
      this.envelope = 1;
      this.amp = 1;
    }
    this.current = note;
    this.level = note.level;
    this.gate = true;
    this.released = 0;
    this.idle = false;
  }

  /** Voltage at the wiper of the accent sweep. Advances the capacitor by one sample. */
  private accentSweep(drive: number, resonance: number) {
    const load = 1 / SWEEP_LOAD;
    // 1 kΩ keeps the wiper apart from the capacitor at the end of the travel.
    const lag = 1 / (1e3 + SWEEP_POT * (1 - resonance));
    const feed = 1 / (SWEEP_SOURCE + SWEEP_POT * resonance);
    let wiper = (this.charge * lag) / (lag + load);
    // The diode conducts only while the envelope is above the wiper.
    if (drive > wiper) wiper = (this.charge * lag + drive * feed) / (lag + load + feed);
    this.charge += ((wiper - this.charge) * lag) / (SWEEP_CAPACITOR * this.rate);
    return wiper;
  }

  /** Render the one voice into both channels, whose first sample is at `time` seconds. */
  render(out: Float32Array, right: Float32Array, time: number) {
    const { knobs, smoothed, oversampling } = this;
    if (!this.settled) {
      Object.assign(smoothed, knobs);
      this.settled = true;
    }
    const square = knobs.wave === 'square';
    for (let i = 0; i < out.length; i++) {
      // Half a sample of tolerance keeps rounding from moving an onset.
      const now = time + (i + 0.5) / this.rate;
      while (this.queue.length && this.queue[0].start <= now) this.strike(this.queue.shift()!);
      if (this.gate && (!this.current || this.current.end <= now)) this.gate = false;
      for (const knob of TB303_KNOBS) {
        smoothed[knob] += this.smoothing * (knobs[knob] - smoothed[knob]);
      }
      if (this.idle) {
        this.accentSweep(0, smoothed.resonance);
        out[i] = 0;
        continue;
      }

      const accented = this.current?.accent ?? false;
      const { cutoff, resonance, accent } = smoothed;
      this.pitch += this.glide * ((this.current?.pitch ?? this.pitch) - this.pitch);
      const hz = 440 * 2 ** ((this.pitch + knobs.tuning * TUNING_SEMITONES - 69) / 12);

      const decay = accented
        ? MIN_DECAY_SECONDS
        : MIN_DECAY_SECONDS * (MAX_DECAY_SECONDS / MIN_DECAY_SECONDS) ** smoothed.decay;
      this.envelope *= 1 - 1 / (decay * this.rate);
      const swept = this.accentSweep(accented ? accent * this.envelope : 0, resonance);
      const { scale, offset } = envelopeModulation(cutoff, smoothed.envMod);
      const nominal = TB303_MIN_CUTOFF * (TB303_MAX_CUTOFF / TB303_MIN_CUTOFF) ** cutoff;
      this.ladder.tune(
        nominal * 2 ** (scale * (this.envelope - offset) + SWEEP_OCTAVES * swept),
        resonance,
      );

      // The voice is accented until the next note, so its release is too.
      let fade = 1;
      if (this.gate) this.amp *= this.ampDecay;
      else if (accented) this.amp *= this.accentRelease;
      else {
        this.released += 1 / this.rate;
        fade = 1 - (this.released - RELEASE_HOLD_SECONDS) / RELEASE_FALL_SECONDS;
        fade = Math.min(1, Math.max(0, fade));
      }
      const punch = accented
        ? this.gate
          ? (0.45 + 3.5 * accent) * this.envelope + swept
          : 0
        : 0.45 * this.envelope;
      const gain = this.declick.next((this.amp + punch) * fade * this.level);

      const step = Math.min(0.45, hz / (this.rate * oversampling));
      let sample = 0;
      for (let n = 0; n < oversampling; n++) {
        this.phase += step;
        if (this.phase >= 1) this.phase -= 1;
        const ramp = 2 * this.phase - 1;
        const edge = blep(this.phase, step);
        // The square is the saw driven into a transistor, so its edges are not alike.
        sample = square ? 0.5 * (-Math.tanh(69.98 * ramp + 4.37) + edge) : 0.5 * (edge - ramp);
        sample = this.ladder.next(this.input.next(sample));
        for (const filter of this.decimators) sample = filter.next(sample);
      }
      // The ladder loses bass as resonance rises. Even out part of that difference, which is over
      // 10 dB, so that turning the knob does not overload the mixer.
      const trim = 0.35 + 0.65 * (1 - Math.exp(-4 * resonance));
      out[i] = OUTPUT_LEVEL * trim * gain * this.output.next(sample);
      if (!this.gate && this.amp * fade < 1e-6 && Math.abs(gain) < 1e-6) this.idle = true;
    }
    if (right !== out) right.set(out);
  }
}
