/**
 * Signal model of Ilmarinen: a hard, tight, distorted guitar that is played from notes.
 *
 * Plain TypeScript without Web Audio or DOM types, so the same class runs in an AudioWorklet and
 * in Node for tests and measurements. Nothing is sampled: a string is a delay line with a loop
 * filter, the pick is a wave of two levels and a burst of seeded noise, and the amplifier and the
 * cabinet are a waveshaper between filters.
 *
 *   strings (up to 6) + pick noise + scrape ─ [wah, flanger] ─ high-pass ─ pickup ─ drive (4x)
 *       ─ level ─ cabinet ─ [wah, flanger] ─┐                                       one take
 *                                           ▼
 *              take A, take B (detuned, late) ─ width ─ volume ─ out
 */
import {
  ACCENT_DECIBELS,
  ACCENT_VELOCITY,
  CHORD_SEMITONES,
  DETUNE_CENTS,
  FLANGER_BASE_SECONDS,
  FLANGER_SWEEP_SECONDS,
  ILMARINEN_PARAMS,
  HIGHEST_PITCH,
  LOOSE_SECONDS,
  LOWEST_PITCH,
  MAX_FLANGER_FEEDBACK,
  MAX_NOTES,
  MUTE_STEPS,
  PRESENCE_DECIBELS,
  VELOCITY_DECIBELS,
  cabinetHz,
  dampDecibels,
  driveDecibels,
  flangerHz,
  glideSeconds,
  lowCutHz,
  muteSeconds,
  pickHz,
  sustainDecibels,
  tightHz,
  toneHz,
  voiceHz,
  wahHz,
  wahRateHz,
} from './params.js';

export interface IlmarinenNote {
  /** Seconds on the clock that `render` is called with */
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** The pitch that a note slides from without a new pick, as a finger bends or moves */
  readonly slideFrom?: number;
}

export type IlmarinenValues = Readonly<Record<string, number>>;

const P = Object.fromEntries(ILMARINEN_PARAMS.map(({ id }, index) => [id, index])) as Record<
  string,
  number
>;

const CHUNK = 32;
const MAX_QUEUE = 4096;
/** Strings of a take: six that sound, and as many that fade while their notes give way */
const STRINGS = 12;
/** The string that a scrape runs along: the low E */
const SCRAPE_HZ = 82.41;
/** Grains a second at the slow and at the fast end of a scrape */
const SCRAPE_SLOW = 160;
const SCRAPE_FAST = 1500;
/** Seconds in which the note before gives way to a new one */
const CHOKE_SECONDS = 0.003;
/** Seconds between the strings of a chord, as a pick crosses them */
const STRUM_SECONDS = 0.002;
/** Seconds in which a note that ends falls by 10 dB behind the drive */
const RELEASE_SECONDS = 0.02;
/** Seconds of the fade that `silence` starts */
const CUT_SECONDS = 0.004;
const SMOOTHING_SECONDS = 0.01;
/** Seconds in which the level of a new note takes over */
const LEVEL_SECONDS = 0.0015;
/** Level of a string before the drive */
const STRING_LEVEL = 0.25;
/**
 * Decibels that a string sits over the knee of the drive at no drive at all. The decay of a muted
 * note and of a note that ends is worked out with it, so that both last as long behind the drive
 * as their controls say. Measured on renders.
 */
const HEADROOM_DECIBELS = -20;
/** Share of the period by which the low-frequency delay of the stiffness all-pass is longer */
const STIFFNESS = 0.02;
/** Where the pickup sits on the string, as a share of its length, for each take */
const PICKUP = [0.11, 0.137];
const PICKUP_HZ = [4400, 4000];
const TAIL_SECONDS = 0.06;
/**
 * Seconds after its end that a note can still be slid from. The end of a note and the start of
 * the next are the same moment, and rounding may put either one a sample before the other.
 */
const SLIDE_GRACE_SECONDS = 0.002;

const TAU = 2 * Math.PI;
const gain = (decibels: number) => 10 ** (decibels / 20);
/** Where the output starts to bend, so that a peak of an effect stays under full scale */
const KNEE = 0.7;
/** The output as it is up to the knee, and rounded off towards full scale above it */
function ceiling(x: number) {
  if (x > KNEE) return KNEE + (1 - KNEE) * Math.tanh((x - KNEE) / (1 - KNEE));
  if (x < -KNEE) return -KNEE - (1 - KNEE) * Math.tanh((-x - KNEE) / (1 - KNEE));
  return x;
}
const clamp = (value: number, low: number, high: number) =>
  value < low ? low : value > high ? high : value;

function besselI0(x: number) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 32; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

const RING = 32;
const RING_MASK = RING - 1;

/**
 * Doubles and halves the sample rate with a half-band filter: a windowed sinc in which every
 * second coefficient is zero. `pairs` is the number of coefficients on each side of the centre.
 */
class HalfBand {
  private readonly taps: Float64Array;
  private readonly input = new Float64Array(RING);
  private readonly output = new Float64Array(RING);
  private read = 0;
  private written = 0;
  even = 0;
  odd = 0;

  constructor(
    private readonly pairs: number,
    beta: number,
  ) {
    const taps = Float64Array.from({ length: pairs }, (_, i) => {
      const k = 2 * i + 1;
      const window = besselI0(beta * Math.sqrt(1 - (k / (2 * pairs)) ** 2)) / besselI0(beta);
      return ((i % 2 ? -1 : 1) / (Math.PI * k)) * window;
    });
    // Unity gain for a constant input
    const sum = taps.reduce((total, tap) => total + tap, 0);
    this.taps = taps.map((tap) => (tap * 0.25) / sum);
  }

  /** One sample in, two out, in `even` and then `odd` */
  up(x: number) {
    const { input, taps, pairs } = this;
    const at = (this.read + 1) & RING_MASK;
    this.read = at;
    input[at] = x;
    let sum = 0;
    for (let i = 0; i < pairs; i++) {
      sum +=
        taps[i] * (input[(at - pairs - i) & RING_MASK] + input[(at - pairs + i + 1) & RING_MASK]);
    }
    this.even = input[(at - pairs) & RING_MASK];
    this.odd = 2 * sum;
  }

  /** Two samples in, one out */
  down(even: number, odd: number) {
    const { output, taps, pairs } = this;
    const at = (this.written + 2) & RING_MASK;
    this.written = at;
    output[(at - 1) & RING_MASK] = even;
    output[at] = odd;
    const centre = at - 2 * pairs + 1;
    let sum = 0.5 * output[centre & RING_MASK];
    for (let i = 0; i < pairs; i++) {
      const k = 2 * i + 1;
      sum += taps[i] * (output[(centre - k) & RING_MASK] + output[(centre + k) & RING_MASK]);
    }
    return sum;
  }

  reset() {
    this.input.fill(0);
    this.output.fill(0);
  }
}

// A filter of two poles and two zeros: five coefficients and two numbers of state
const B0 = 0;
const B1 = 1;
const B2 = 2;
const A1 = 3;
const A2 = 4;
const Z1 = 5;
const Z2 = 6;
const BIQUAD = 7;

function lowPass(f: Float64Array, at: number, hz: number, q: number, rate: number) {
  const w = (TAU * Math.min(hz, 0.45 * rate)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  f[at + B0] = (1 - cos) / 2 / a0;
  f[at + B1] = (1 - cos) / a0;
  f[at + B2] = (1 - cos) / 2 / a0;
  f[at + A1] = (-2 * cos) / a0;
  f[at + A2] = (1 - alpha) / a0;
}

function highPass(f: Float64Array, at: number, hz: number, q: number, rate: number) {
  const w = (TAU * Math.min(hz, 0.45 * rate)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  f[at + B0] = (1 + cos) / 2 / a0;
  f[at + B1] = -(1 + cos) / a0;
  f[at + B2] = (1 + cos) / 2 / a0;
  f[at + A1] = (-2 * cos) / a0;
  f[at + A2] = (1 - alpha) / a0;
}

function peaking(
  f: Float64Array,
  at: number,
  hz: number,
  q: number,
  decibels: number,
  rate: number,
) {
  const w = (TAU * Math.min(hz, 0.45 * rate)) / rate;
  const amount = 10 ** (decibels / 40);
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha / amount;
  f[at + B0] = (1 + alpha * amount) / a0;
  f[at + B1] = (-2 * cos) / a0;
  f[at + B2] = (1 - alpha * amount) / a0;
  f[at + A1] = (-2 * cos) / a0;
  f[at + A2] = (1 - alpha / amount) / a0;
}

/** Phase delay in samples of the all-pass (a + z⁻¹) / (1 + a z⁻¹) at an angular frequency */
const allPassDelay = (a: number, w: number) =>
  1 - (2 * Math.atan2(a * Math.sin(w), 1 + a * Math.cos(w))) / w;

// The state of a string, by index into its array of numbers
const S_DELAY = 0;
const S_DELAY_AIM = 1;
const S_GLIDE = 2;
const S_STIFF = 3;
const S_DAMP = 4;
const S_GAIN = 5;
const S_STIFF_IN = 6;
const S_STIFF_OUT = 7;
const S_DAMP_OUT = 8;
const S_PICK_1 = 9;
const S_PICK_2 = 10;
const S_PICK_SLEW = 11;
const S_AMP = 12;
const S_SHARE = 13;
const S_FADE = 14;
const S_FADE_STEP = 15;
const S_PICKUP = 16;
const S_PERIOD = 17;
const S_HZ = 18;
const S_PEAK = 19;
const S_DECAY = 20;
const S_STATE = 21;

/** One string: a delay line whose loop loses a little of its treble on every round */
class GuitarString {
  private readonly line: Float64Array;
  private readonly mask: number;
  private readonly s = new Float64Array(S_STATE);
  /** Cosine of 4 kHz, where the loss of treble is counted */
  private readonly turn: number;
  private write = 0;
  private age = 0;
  /** The samples at which the wave of the pick changes its level, and where it ends */
  private first = 0;
  private second = 0;
  private split = 0;
  private last = 0;
  private excited = 0;
  /** Samples since the level of the string was last judged */
  private watched = 0;
  active = false;
  fading = false;
  /** The note that the string plays */
  tag = 0;

  constructor(private readonly rate: number) {
    let size = 1024;
    while (size < rate / 36) size *= 2;
    this.line = new Float64Array(size);
    this.mask = size - 1;
    this.turn = Math.cos((TAU * Math.min(4000, 0.4 * rate)) / rate);
  }

  /** The pole of the loop low-pass with which 4 kHz falls by so many decibels a second */
  private pole(treble: number, hz: number) {
    const through = 10 ** (-treble / hz / 10);
    if (through >= 1) return 0;
    const { turn } = this;
    return (
      (1 - through * turn - Math.sqrt((1 - through * turn) ** 2 - (1 - through) ** 2)) /
      (1 - through)
    );
  }

  /**
   * The length of the delay line with which the loop is in tune at a frequency: the period
   * without the delays of the two filters. The line is read between two samples, and that
   * reading delays a little less than its share says, so the share is solved for.
   */
  private reach(hz: number) {
    const { s, rate } = this;
    const w = (TAU * hz) / rate;
    const keep = s[S_DAMP];
    const total =
      rate / hz -
      Math.atan2(keep * Math.sin(w), 1 - keep * Math.cos(w)) / w -
      allPassDelay(s[S_STIFF], w);
    const whole = Math.max(1, Math.floor(total));
    const wanted = clamp(total - whole, 0, 1);
    let share = wanted;
    for (let i = 0; i < 3; i++) {
      share += wanted - Math.atan2(share * Math.sin(w), 1 - share + share * Math.cos(w)) / w;
    }
    return whole + clamp(share, 0, 1);
  }

  /**
   * Pick the string. With no level the string is only set up, for a scrape to play on.
   * @param decay decibels a second that the fundamental falls
   * @param treble decibels a second that 4 kHz falls on top of that
   * @param pickSlew coefficient of the low-pass that rounds the pick
   * @param position where the pick strikes, as a share of the string
   * @param pickup where the pickup sits, as a share of the string
   * @param wait samples until the pick strikes
   */
  strike(
    tag: number,
    hz: number,
    amp: number,
    decay: number,
    treble: number,
    pickSlew: number,
    position: number,
    pickup: number,
    wait: number,
  ) {
    const { s, rate, turn } = this;
    this.line.fill(0);
    s.fill(0);
    this.tag = tag;
    const period = rate / hz;
    // Stiffness: an all-pass that delays the low partials more, so the high ones run sharp and
    // the shape of the wave keeps moving, as it does on a steel string.
    const slow = 1 + STIFFNESS * period;
    s[S_STIFF] = (1 - slow) / (1 + slow);
    // The loop filter: a low-pass of one pole, which takes a little of the treble on every
    // round. Reading the line between two samples takes some treble too, by the place between
    // them, so the low-pass takes that much less and every pitch is as bright.
    s[S_DAMP] = this.pole(treble, hz);
    const rough = this.reach(hz);
    const share = rough - Math.floor(rough);
    const read = -10 * Math.log10(1 - 2 * share * (1 - share) * (1 - turn)) * hz;
    s[S_DAMP] = this.pole(Math.max(0, treble - read), hz);
    s[S_DELAY] = s[S_DELAY_AIM] = this.reach(hz);
    s[S_PERIOD] = period;
    s[S_HZ] = hz;
    this.decay(decay);
    // A plucked string leaves the pick as a wave of two levels: one for as long as the pick is
    // from the bridge, the other for the rest of the period. It has no mean, and it is scaled so
    // that every pitch and every place of the pick has the same level. Two low-passes round it.
    const place = clamp(position, 0.02, 0.5);
    s[S_PICK_SLEW] = pickSlew;
    s[S_AMP] = amp / Math.sqrt(place * (1 - place));
    s[S_SHARE] = place;
    const gap = Math.max(1, place * period);
    this.first = wait;
    this.second = wait + Math.floor(gap);
    this.split = gap - Math.floor(gap);
    this.last = wait + Math.round(period);
    this.excited = this.last + 2 + Math.ceil(20 / pickSlew);
    s[S_PICKUP] = pickup;
    s[S_FADE] = 1;
    this.write = 0;
    this.age = 0;
    this.watched = 0;
    this.active = true;
    this.fading = false;
  }

  /** Let the fundamental fall by so many decibels a second from now on. */
  decay(decibels: number) {
    const { s } = this;
    s[S_DECAY] = decibels;
    const w = TAU / s[S_PERIOD];
    const keep = s[S_DAMP];
    const share = s[S_DELAY_AIM] - Math.floor(s[S_DELAY_AIM]);
    const loop =
      ((1 - keep) / Math.sqrt(1 - 2 * keep * Math.cos(w) + keep * keep)) *
      Math.sqrt(1 - 2 * share * (1 - share) * (1 - Math.cos(w)));
    // A loop gain over one would let the string grow below its fundamental.
    s[S_GAIN] = Math.min(1, 10 ** (-decibels / s[S_HZ] / 20) / loop);
  }

  /** Slide to another pitch without a new pick. `slew` is the share of the way in a sample. */
  glide(ratio: number, slew: number) {
    const { s, rate } = this;
    s[S_HZ] *= ratio;
    s[S_PERIOD] = rate / s[S_HZ];
    s[S_DELAY_AIM] = this.reach(s[S_HZ]);
    s[S_GLIDE] = slew;
    this.decay(s[S_DECAY]);
  }

  /** Give way to the next note. */
  choke(samples: number) {
    this.fading = true;
    this.s[S_FADE_STEP] = 1 / samples;
  }

  stop() {
    this.active = false;
    this.fading = false;
  }

  /** Add the pickup signal of the string to `out`. What `feed` holds also drives the string. */
  run(out: Float64Array, length: number, feed?: Float64Array) {
    const { s, line, mask, first, second, split, last, excited } = this;
    const stiff = s[S_STIFF];
    const keep = s[S_DAMP];
    const loop = s[S_GAIN];
    const slew = s[S_PICK_SLEW];
    const amp = s[S_AMP];
    const place = s[S_SHARE];
    const fadeStep = this.fading ? s[S_FADE_STEP] : 0;
    const aim = s[S_DELAY_AIM];
    let delay = s[S_DELAY];
    let glide = s[S_GLIDE];
    let whole = Math.floor(delay);
    let share = delay - whole;
    // The pickup stays at its place on the string while the string changes its length.
    const pickup = Math.max(1, s[S_PICKUP] * (delay + 2));
    const reach = Math.floor(pickup);
    const part = pickup - reach;
    let stiffIn = s[S_STIFF_IN];
    let stiffOut = s[S_STIFF_OUT];
    let damped = s[S_DAMP_OUT];
    let pick1 = s[S_PICK_1];
    let pick2 = s[S_PICK_2];
    let fade = s[S_FADE];
    let { write, age } = this;
    let peak = 0;
    for (let i = 0; i < length; i++) {
      let x = feed ? feed[i] : 0;
      if (age <= excited) {
        let pulse = 0;
        if (age >= first && age < last) {
          if (age < second) pulse = amp * (1 - place);
          else if (age === second) pulse = amp * (split - place);
          else pulse = -amp * place;
        }
        pick1 += slew * (pulse - pick1);
        pick2 += slew * (pick1 - pick2);
        x += pick2;
      }
      if (glide > 0) {
        delay += glide * (aim - delay);
        if (Math.abs(aim - delay) < 1e-3) {
          delay = aim;
          glide = 0;
        }
        whole = Math.floor(delay);
        share = delay - whole;
      }
      const at = write - whole;
      const near = line[at & mask];
      const back = near + share * (line[(at - 1) & mask] - near);
      const stiffened = stiff * (back - stiffOut) + stiffIn;
      stiffIn = back;
      stiffOut = stiffened;
      damped = stiffened + keep * (damped - stiffened);
      const value = x + loop * damped;
      line[write] = value;
      // The pickup hears the string at one place, which takes out the partials that rest there.
      const a = line[(write - reach) & mask];
      const b = line[(write - reach - 1) & mask];
      const heard = value - (a + part * (b - a));
      write = (write + 1) & mask;
      age++;
      const level = heard < 0 ? -heard : heard;
      if (level > peak) peak = level;
      out[i] += heard * fade;
      fade -= fadeStep;
      if (fade <= 0) {
        this.stop();
        break;
      }
    }
    s[S_DELAY] = delay;
    s[S_GLIDE] = glide;
    s[S_STIFF_IN] = stiffIn;
    s[S_STIFF_OUT] = stiffOut;
    s[S_DAMP_OUT] = damped;
    s[S_PICK_1] = pick1;
    s[S_PICK_2] = pick2;
    s[S_FADE] = fade;
    this.write = write;
    this.age = age;
    // A string that stays at nothing for several periods rests. Between the pulses of a low
    // note a block can be empty, so one block says nothing.
    if (peak > s[S_PEAK]) s[S_PEAK] = peak;
    this.watched += length;
    if (this.watched > 4 * s[S_PERIOD]) {
      if (age > excited && !feed && s[S_PEAK] < 1e-7) this.stop();
      this.watched = 0;
      s[S_PEAK] = 0;
    }
  }
}

/** A flanger: the sound and a copy of it that is late by a time that swings, with feedback */
class Flanger {
  private readonly line: Float64Array;
  private readonly mask: number;
  private write = 0;
  private phase: number;

  constructor(
    private readonly rate: number,
    phase: number,
  ) {
    let size = 256;
    while (size < (FLANGER_BASE_SECONDS + FLANGER_SWEEP_SECONDS) * rate + 4) size *= 2;
    this.line = new Float64Array(size);
    this.mask = size - 1;
    this.phase = phase;
  }

  reset() {
    this.line.fill(0);
  }

  process(
    x: Float64Array,
    length: number,
    hz: number,
    depth: number,
    feedback: number,
    mix: number,
  ) {
    const { line, mask, rate } = this;
    const step = hz / rate;
    const base = FLANGER_BASE_SECONDS * rate;
    const sweep = FLANGER_SWEEP_SECONDS * rate * depth;
    const scale = 1 / (1 + 0.8 * mix);
    let { write, phase } = this;
    for (let i = 0; i < length; i++) {
      phase += step;
      if (phase >= 1) phase -= 1;
      // A triangle with rounded turns
      const up = phase < 0.5 ? 2 * phase : 2 - 2 * phase;
      const late = base + sweep * up * up * (3 - 2 * up);
      const whole = Math.floor(late);
      const near = line[(write - whole) & mask];
      const wet = near + (late - whole) * (line[(write - whole - 1) & mask] - near);
      line[write] = x[i] + feedback * wet;
      write = (write + 1) & mask;
      x[i] = scale * (x[i] + mix * wet);
    }
    this.write = write;
    this.phase = phase;
  }
}

/** A wah: a low-pass with a peak, whose corner follows the playing, a swing or both */
class Wah {
  private low = 0;
  private band = 0;
  private phase: number;
  /** The corner of the block before, as the tangent that the filter works with */
  private bend = 0;

  constructor(
    private readonly rate: number,
    phase: number,
  ) {
    this.phase = phase;
  }

  reset() {
    this.low = this.band = this.bend = 0;
  }

  /** `position` is where the pedal stands, from 0 to 1, with what the playing adds. */
  process(x: Float64Array, length: number, position: number, hz: number, sweep: number, q: number) {
    const { rate } = this;
    this.phase += (hz * length) / rate;
    this.phase -= Math.floor(this.phase);
    const swing = 0.5 - 0.5 * Math.cos(TAU * this.phase);
    const aim = Math.tan((Math.PI * Math.min(wahHz(position + sweep * swing), 0.3 * rate)) / rate);
    let bend = this.bend || aim;
    const step = (aim - bend) / length;
    const k = 1 / q;
    const scale = 1 / Math.sqrt(q);
    let { low, band } = this;
    for (let i = 0; i < length; i++) {
      bend += step;
      const a1 = 1 / (1 + bend * (bend + k));
      const a2 = bend * a1;
      const v3 = x[i] - low;
      const v1 = a1 * band + a2 * v3;
      const v2 = low + a2 * band + bend * a2 * v3;
      band = 2 * v1 - band;
      low = 2 * v2 - low;
      x[i] = scale * v2;
    }
    this.low = low;
    this.band = band;
    this.bend = aim;
  }
}

// The filters of a take, by position in its array
const F_TIGHT = 0;
const F_PICKUP = BIQUAD;
const F_LOW_1 = 2 * BIQUAD;
const F_LOW_2 = 3 * BIQUAD;
const F_PEAK = 4 * BIQUAD;
const F_HIGH_1 = 5 * BIQUAD;
const F_HIGH_2 = 6 * BIQUAD;
const FILTERS = 7 * BIQUAD;

/** What a take is told for a block */
export interface TakeSettings {
  tightHz: number;
  lowCutHz: number;
  voiceHz: number;
  presence: number;
  toneHz: number;
  cabinetHz: number;
  /** Gains of the two stages of the drive */
  first: number;
  second: number;
  /** 0 for off, 1 for before the drive and 2 for after it */
  flanger: number;
  flangerHz: number;
  flangerDepth: number;
  flangerFeedback: number;
  flangerMix: number;
  wah: number;
  wahPedal: number;
  wahEnvelope: number;
  wahHz: number;
  wahSweep: number;
  wahQ: number;
}

/** One guitarist: the strings, the pick, the amplifier and the cabinet */
class Take {
  private readonly strings: GuitarString[];
  private readonly f = new Float64Array(FILTERS);
  private readonly outer = new HalfBand(8, 5.65);
  private readonly inner = new HalfBand(4, 5.4);
  private readonly flanger: Flanger;
  private readonly wah: Wah;
  /** The burst of noise that the pick makes, and where the sounding one is in it */
  private readonly click: Float64Array;
  private clickAt = Infinity;
  private clickGain = 0;
  /** A scrape: the string it runs along, the samples it has left and the grains of the pick */
  private scraped: GuitarString | undefined;
  private scrapeLeft = 0;
  private scrapeAge = 0;
  private scrapeRate = 0;
  private scrapeStep = 1;
  private scrapePhase = 0;
  private scrapeGain = 0;
  private scrapeSeed = 1;
  private scrapeLow = 0;
  private readonly scrapeEdge: number;
  private readonly grains = new Float64Array(CHUNK);
  /** Between the two stages of the drive, at four times the rate */
  private blocked = 0;
  private blockedIn = 0;
  private rounded = 0;
  private readonly blockSlew: number;
  private readonly roundSlew: number;
  /** Level of the note behind the drive, and where it is going */
  private level = 0;
  private levelAim = 0;
  private readonly levelSlew: number;
  /** The gentle low-pass of the Tone control */
  private tilt = 0;
  private tiltSlew = 1;
  /** How hard the strings are played, for the wah */
  private follow = 0;
  private readonly followUp: number;
  private readonly followDown: number;
  /** Where the effects were in the block before */
  private flangerPlace = 0;
  private wahPlace = 0;
  private readonly mix = new Float64Array(CHUNK);
  private quiet = 0;
  resting = true;

  constructor(
    private readonly rate: number,
    private readonly index: number,
  ) {
    this.strings = Array.from({ length: STRINGS }, () => new GuitarString(rate));
    this.blockSlew = Math.exp((-TAU * 30) / (4 * rate));
    this.roundSlew = 1 - Math.exp((-TAU * 9000) / (4 * rate));
    this.levelSlew = 1 - Math.exp(-1 / (LEVEL_SECONDS * rate));
    this.followUp = 1 - Math.exp(-1 / (0.004 * rate));
    this.followDown = 1 - Math.exp(-1 / (0.12 * rate));
    this.scrapeEdge = Math.round(0.012 * rate);
    this.click = new Float64Array(Math.round(0.02 * rate));
    // The second take swings a quarter of a turn behind, so the two sides move apart.
    this.flanger = new Flanger(rate, index * 0.25);
    this.wah = new Wah(rate, index * 0.25);
    lowPass(this.f, F_PICKUP, PICKUP_HZ[index], 1.3, rate);
  }

  /** The burst of the pick: seeded noise through a band-pass that dies in a few milliseconds */
  shapeClick(centreHz: number) {
    const { click, rate, index } = this;
    let seed = index ? 0x9e3779b9 : 0x6d2b79f5;
    const w = (TAU * Math.min(centreHz, 0.4 * rate)) / rate;
    const alpha = Math.sin(w) / (2 * 0.8);
    const a0 = 1 + alpha;
    const b0 = alpha / a0;
    const a1 = (-2 * Math.cos(w)) / a0;
    const a2 = (1 - alpha) / a0;
    let z1 = 0;
    let z2 = 0;
    let peak = 0;
    for (let i = 0; i < click.length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const noise = (seed >>> 0) / 0x80000000 - 1;
      const y = b0 * noise + z1;
      z1 = z2 - a1 * y;
      z2 = -b0 * noise - a2 * y;
      const t = i / rate;
      // A fast rise and a fall with a time constant of 2.5 ms
      click[i] = y * Math.exp(-t / 0.0025) * (1 - Math.exp(-t / 0.0002));
      peak = Math.max(peak, Math.abs(click[i]));
    }
    for (let i = 0; i < click.length; i++) click[i] /= peak;
  }

  private free() {
    return this.strings.find((string) => !string.active);
  }

  /** Pick one string for a note. Nothing happens if every string is taken. */
  strike(
    tag: number,
    hz: number,
    amp: number,
    decay: number,
    treble: number,
    pickSlew: number,
    position: number,
    wait: number,
  ) {
    this.free()?.strike(tag, hz, amp, decay, treble, pickSlew, position, PICKUP[this.index], wait);
    this.resting = false;
    this.quiet = 0;
  }

  /** The noise of the pick, and the level of the note behind the drive */
  pick(click: number, level: number) {
    this.levelAim = level;
    this.clickAt = 0;
    this.clickGain = click;
  }

  /** Whether a string still plays the note */
  has(tag: number) {
    return this.strings.some((string) => string.active && !string.fading && string.tag === tag);
  }

  /** The strings of a note fall by so many decibels a second from now on. */
  decay(tag: number, decibels: number) {
    for (const string of this.strings) {
      if (string.active && !string.fading && string.tag === tag) string.decay(decibels);
    }
  }

  /** The strings of a note slide to another pitch. */
  glide(tag: number, ratio: number, slew: number) {
    for (const string of this.strings) {
      if (string.active && !string.fading && string.tag === tag) string.glide(ratio, slew);
    }
  }

  /** The strings of a note give way. Without a note, every string does. */
  choke(tag?: number) {
    const samples = Math.max(1, Math.round(CHOKE_SECONDS * this.rate));
    for (const string of this.strings) {
      if (string.active && !string.fading && (tag === undefined || string.tag === tag)) {
        string.choke(samples);
        if (string === this.scraped) this.endScrape();
      }
    }
  }

  /**
   * Run the pick along a string for so many samples. The windings of the string strike the
   * edge of the pick one after the other, faster or slower as the pick moves.
   */
  scrape(tag: number, samples: number, rising: boolean, gain: number, level: number) {
    const { rate, index } = this;
    const string = this.free();
    if (!string) return;
    // The string is held loosely, so it rings for a moment and adds its own tone.
    string.strike(tag, SCRAPE_HZ * (index ? 1.004 : 1), 0, 180, 250, 0.5, 0.1, PICKUP[index], 0);
    this.scraped = string;
    this.scrapeLeft = samples;
    this.scrapeAge = 0;
    const [from, to] = rising ? [SCRAPE_SLOW, SCRAPE_FAST] : [SCRAPE_FAST, SCRAPE_SLOW];
    this.scrapeRate = from / rate;
    this.scrapeStep = (to / from) ** (1 / samples);
    this.scrapePhase = 1;
    this.scrapeGain = gain;
    this.scrapeSeed = index ? 0x51ed270b : 0x2545f491;
    this.levelAim = level;
    this.resting = false;
    this.quiet = 0;
  }

  /** Lift the pick: the scrape fades in a few milliseconds. */
  endScrape() {
    this.scrapeLeft = Math.min(this.scrapeLeft, this.scrapeEdge);
    this.scraped?.decay(700);
  }

  tune(settings: TakeSettings) {
    const { f, rate, index } = this;
    // The second take plays through a cabinet that is a little different.
    const shift = index ? 1.07 : 1;
    highPass(f, F_TIGHT, settings.tightHz, 0.707, rate);
    highPass(f, F_LOW_1, settings.lowCutHz, 0.541, rate);
    highPass(f, F_LOW_2, settings.lowCutHz, 1.307, rate);
    peaking(f, F_PEAK, settings.voiceHz * shift, 0.9, settings.presence, rate);
    lowPass(f, F_HIGH_1, settings.cabinetHz / shift, 0.541, rate);
    lowPass(f, F_HIGH_2, settings.cabinetHz / shift, 1.307, rate);
    this.tiltSlew = 1 - Math.exp((-TAU * Math.min(settings.toneHz, 0.45 * rate)) / rate);
  }

  reset() {
    const { f } = this;
    for (let at = 0; at < FILTERS; at += BIQUAD) f[at + Z1] = f[at + Z2] = 0;
    for (const string of this.strings) string.stop();
    this.outer.reset();
    this.inner.reset();
    this.flanger.reset();
    this.wah.reset();
    this.blocked = this.blockedIn = this.rounded = this.tilt = this.follow = 0;
    this.level = this.levelAim = 0;
    this.clickAt = Infinity;
    this.scraped = undefined;
    this.scrapeLeft = 0;
    this.resting = true;
    this.quiet = 0;
  }

  /** Whether a string of the take still moves */
  get ringing() {
    return this.strings.some((string) => string.active);
  }

  /** The grains of a scrape for a block: one pulse for each winding, of uneven height */
  private scratch(length: number) {
    const { grains, scrapeEdge } = this;
    let { scrapeRate, scrapePhase, scrapeSeed, scrapeLow, scrapeLeft, scrapeAge } = this;
    for (let i = 0; i < length; i++) {
      let grain = 0;
      if (scrapeLeft > 0) {
        scrapePhase += scrapeRate;
        scrapeRate *= this.scrapeStep;
        if (scrapePhase >= 1) {
          scrapePhase -= 1;
          scrapeSeed ^= scrapeSeed << 13;
          scrapeSeed ^= scrapeSeed >>> 17;
          scrapeSeed ^= scrapeSeed << 5;
          const edge = Math.min(1, scrapeAge / scrapeEdge, scrapeLeft / scrapeEdge);
          grain = this.scrapeGain * edge * (0.4 + (0.6 * (scrapeSeed >>> 0)) / 0xffffffff);
        }
        scrapeLeft--;
        scrapeAge++;
      }
      scrapeLow += 0.5 * (grain - scrapeLow);
      grains[i] = scrapeLow;
    }
    this.scrapeRate = scrapeRate;
    this.scrapePhase = scrapePhase;
    this.scrapeSeed = scrapeSeed;
    this.scrapeLow = scrapeLow;
    this.scrapeLeft = scrapeLeft;
    this.scrapeAge = scrapeAge;
    if (scrapeLeft <= 0 && Math.abs(scrapeLow) < 1e-9) this.scraped = undefined;
  }

  /** Render the take into `out`. */
  run(out: Float64Array, length: number, settings: TakeSettings) {
    const { mix, strings, f, click, outer, inner, grains } = this;
    const { blockSlew, roundSlew, levelSlew, followUp, followDown } = this;
    const { first, second } = settings;
    mix.fill(0, 0, length);
    const scraped = this.scraped;
    if (scraped) {
      this.scratch(length);
      // The grains go to the amplifier as they are, and they also set the string moving.
      for (let i = 0; i < length; i++) mix[i] += 0.6 * grains[i];
    }
    for (const string of strings) {
      if (string.active) string.run(mix, length, string === scraped ? grains : undefined);
    }
    if (this.clickAt < click.length) {
      const count = Math.min(length, click.length - this.clickAt);
      for (let i = 0; i < count; i++) mix[i] += this.clickGain * click[this.clickAt + i];
      this.clickAt += count;
    }
    // How hard the strings are played moves the wah. It is read before any effect.
    let { follow } = this;
    for (let i = 0; i < length; i++) {
      const size = mix[i] < 0 ? -mix[i] : mix[i];
      follow += (size > follow ? followUp : followDown) * (size - follow);
    }
    this.follow = follow;
    if (settings.flanger !== this.flangerPlace) this.flanger.reset();
    if (settings.wah !== this.wahPlace) this.wah.reset();
    this.flangerPlace = settings.flanger;
    this.wahPlace = settings.wah;
    const pedal =
      settings.wahPedal + settings.wahEnvelope * Math.min(1, follow / (1.6 * STRING_LEVEL));
    if (settings.wah === 1) {
      this.wah.process(mix, length, pedal, settings.wahHz, settings.wahSweep, settings.wahQ);
    }
    if (settings.flanger === 1) {
      this.flanger.process(
        mix,
        length,
        settings.flangerHz,
        settings.flangerDepth,
        settings.flangerFeedback,
        settings.flangerMix,
      );
    }
    let { blocked, blockedIn, rounded, level, tilt } = this;
    const { tiltSlew } = this;
    const aim = this.levelAim;
    for (let i = 0; i < length; i++) {
      let x = mix[i];
      // Less bass into the drive keeps the low strings from turning to mud.
      let y = f[F_TIGHT + B0] * x + f[F_TIGHT + Z1];
      f[F_TIGHT + Z1] = f[F_TIGHT + B1] * x - f[F_TIGHT + A1] * y + f[F_TIGHT + Z2];
      f[F_TIGHT + Z2] = f[F_TIGHT + B2] * x - f[F_TIGHT + A2] * y;
      x = y;
      y = f[F_PICKUP + B0] * x + f[F_PICKUP + Z1];
      f[F_PICKUP + Z1] = f[F_PICKUP + B1] * x - f[F_PICKUP + A1] * y + f[F_PICKUP + Z2];
      f[F_PICKUP + Z2] = f[F_PICKUP + B2] * x - f[F_PICKUP + A2] * y;

      // The drive, at four times the sample rate: a soft stage that leans to one side, then a
      // hard one, with a high-pass and a low-pass between them. Every string goes through it
      // together, which is what makes a chord growl.
      outer.up(y);
      const late = outer.odd;
      let pair = 0;
      let half = 0;
      for (let k = 0; k < 2; k++) {
        inner.up(k ? late : outer.even);
        let u = inner.even;
        let v = 0;
        for (let n = 0; n < 2; n++) {
          const soft = Math.tanh(first * u + 0.2) - 0.197375;
          blocked = blockSlew * (blocked + soft - blockedIn);
          blockedIn = soft;
          rounded += roundSlew * (blocked - rounded);
          const hard = second * rounded;
          const square = hard * hard;
          const shaped = hard / Math.sqrt(Math.sqrt(1 + square * square));
          if (n) v = shaped;
          else pair = shaped;
          u = inner.odd;
        }
        const down = inner.down(pair, v);
        if (k) y = outer.down(half, down);
        else half = down;
      }

      level += levelSlew * (aim - level);
      x = y * level;
      y = f[F_LOW_1 + B0] * x + f[F_LOW_1 + Z1];
      f[F_LOW_1 + Z1] = f[F_LOW_1 + B1] * x - f[F_LOW_1 + A1] * y + f[F_LOW_1 + Z2];
      f[F_LOW_1 + Z2] = f[F_LOW_1 + B2] * x - f[F_LOW_1 + A2] * y;
      x = y;
      y = f[F_LOW_2 + B0] * x + f[F_LOW_2 + Z1];
      f[F_LOW_2 + Z1] = f[F_LOW_2 + B1] * x - f[F_LOW_2 + A1] * y + f[F_LOW_2 + Z2];
      f[F_LOW_2 + Z2] = f[F_LOW_2 + B2] * x - f[F_LOW_2 + A2] * y;
      x = y;
      y = f[F_PEAK + B0] * x + f[F_PEAK + Z1];
      f[F_PEAK + Z1] = f[F_PEAK + B1] * x - f[F_PEAK + A1] * y + f[F_PEAK + Z2];
      f[F_PEAK + Z2] = f[F_PEAK + B2] * x - f[F_PEAK + A2] * y;
      tilt += tiltSlew * (y - tilt);
      x = tilt;
      y = f[F_HIGH_1 + B0] * x + f[F_HIGH_1 + Z1];
      f[F_HIGH_1 + Z1] = f[F_HIGH_1 + B1] * x - f[F_HIGH_1 + A1] * y + f[F_HIGH_1 + Z2];
      f[F_HIGH_1 + Z2] = f[F_HIGH_1 + B2] * x - f[F_HIGH_1 + A2] * y;
      x = y;
      y = f[F_HIGH_2 + B0] * x + f[F_HIGH_2 + Z1];
      f[F_HIGH_2 + Z1] = f[F_HIGH_2 + B1] * x - f[F_HIGH_2 + A1] * y + f[F_HIGH_2 + Z2];
      f[F_HIGH_2 + Z2] = f[F_HIGH_2 + B2] * x - f[F_HIGH_2 + A2] * y;
      out[i] = y;
    }
    this.blocked = blocked;
    this.blockedIn = blockedIn;
    this.rounded = rounded;
    this.level = level;
    this.tilt = tilt;
    if (settings.wah === 2) {
      this.wah.process(out, length, pedal, settings.wahHz, settings.wahSweep, settings.wahQ);
    }
    if (settings.flanger === 2) {
      this.flanger.process(
        out,
        length,
        settings.flangerHz,
        settings.flangerDepth,
        settings.flangerFeedback,
        settings.flangerMix,
      );
    }
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const size = out[i] < 0 ? -out[i] : out[i];
      if (size > peak) peak = size;
    }
    // The take rests once its strings have stopped and the cabinet and the effects have rung out.
    if (this.ringing || this.scraped || this.clickAt < click.length || peak > 1e-6) this.quiet = 0;
    else this.quiet += length;
    if (this.quiet > TAIL_SECONDS * this.rate) this.reset();
  }
}

/** A note that sounds: its strings carry its tag */
interface Sounding {
  tag: number;
  /** Seconds at which the note ends, and whether it is still held until then */
  end: number;
  held: boolean;
  /** The sample at which the note was let go */
  ended: number;
  pitch: number;
  /** Frequency of the note */
  root: number;
  scrape: boolean;
  /** Played with the hand on the strings */
  muted: boolean;
}

/** Ilmarinen for one track, played by one or two takes */
export class Ilmarinen {
  private readonly target = Float64Array.from(ILMARINEN_PARAMS, ({ initial }) => initial);
  private readonly smooth = Float64Array.from(ILMARINEN_PARAMS, ({ initial }) => initial);
  private queue: IlmarinenNote[] = [];
  private readonly takes: readonly [Take, Take];
  /** The second take is late by a line of this many samples. */
  private readonly late: Float64Array;
  private lateAt = 0;
  private readonly a = new Float64Array(CHUNK);
  private readonly b = new Float64Array(CHUNK);
  private readonly settings: TakeSettings = {
    tightHz: 0,
    lowCutHz: 0,
    voiceHz: 0,
    presence: 0,
    toneHz: 0,
    cabinetHz: 0,
    first: 1,
    second: 1,
    flanger: 0,
    flangerHz: 1,
    flangerDepth: 0,
    flangerFeedback: 0,
    flangerMix: 0,
    wah: 0,
    wahPedal: 0,
    wahEnvelope: 0,
    wahHz: 1,
    wahSweep: 0,
    wahQ: 4,
  };
  /** The positions that the filters and the pick noise were last worked out for */
  private readonly seen = new Float64Array(ILMARINEN_PARAMS.length).fill(Number.NaN);
  private pickSeen = Number.NaN;
  /** Samples rendered. Blocks end on a grid of it, whatever sizes the caller asks for. */
  private clock = 0;
  private sounding: Sounding[] = [];
  private serial = 0;
  /** The sample of the last pick, and how many strings were picked at that moment */
  private struck = -1;
  private strummed = 0;
  private cut = 0;
  private readonly cutSamples: number;
  private readonly slew: number;
  private readonly bpm: number;
  private rested = true;

  constructor(
    private readonly rate: number,
    bpm = 120,
    values: IlmarinenValues = {},
  ) {
    this.bpm = bpm > 0 && Number.isFinite(bpm) ? bpm : 120;
    this.takes = [new Take(rate, 0), new Take(rate, 1)];
    this.late = new Float64Array(Math.ceil(LOOSE_SECONDS * rate) + 2);
    this.cutSamples = Math.max(1, Math.round(CUT_SECONDS * rate));
    this.slew = 1 - Math.exp(-CHUNK / (SMOOTHING_SECONDS * rate));
    this.set(values);
    this.smooth.set(this.target);
  }

  /** Turn the controls. Knobs move smoothly, and the switches count from the next note. */
  set(values: IlmarinenValues) {
    for (const [id, value] of Object.entries(values)) this.turn(id, value);
  }

  /** Turn one control. A lane of the track does it for every block. */
  turn(id: string, value: number) {
    if (Object.hasOwn(P, id) && Number.isFinite(value)) this.target[P[id]] = value;
  }

  /** Add notes. Notes that start together are picked from the lowest up, as a strum. */
  add(notes: readonly IlmarinenNote[]) {
    for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0) {
        const before = this.queue[index - 1];
        if (before.start < note.start) break;
        if (before.start === note.start && before.pitch <= note.pitch) break;
        index--;
      }
      this.queue.splice(index, 0, note);
    }
  }

  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear() {
    this.queue = [];
  }

  /** Forget every note and fade what sounds in a few milliseconds. */
  silence() {
    this.queue = [];
    if (!this.asleep && !this.cut) this.cut = this.cutSamples;
  }

  private get asleep() {
    return this.takes[0].resting && this.takes[1].resting;
  }

  /** Whether nothing sounds or waits */
  get finished() {
    return this.asleep && !this.queue.length;
  }

  /**
   * Decibels a second that the strings must fall to lose 10 dB behind the drive in `seconds`.
   * The drive holds the level for as long as the string is over its knee, and a low note is
   * over it by less, because the high-pass before the drive takes its fundamental.
   */
  private fall(seconds: number, hz: number) {
    const thinned = 10 * Math.log10(1 + (tightHz(this.target[P.tight]) / hz) ** 2);
    const over = driveDecibels(this.target[P.drive]) + HEADROOM_DECIBELS - thinned;
    return (Math.max(0, over) + 10) / seconds;
  }

  private strike(note: IlmarinenNote) {
    const { target, rate, takes } = this;
    const mono = Math.round(target[P.voices]) === 0;
    const wide = target[P.width] > 0;
    const velocity = clamp(note.velocity, 0, 1);
    const accented = velocity >= ACCENT_VELOCITY;
    const soft = Math.min(velocity, ACCENT_VELOCITY) / ACCENT_VELOCITY;
    const level = gain(
      (accented ? ACCENT_DECIBELS * target[P.accent] : 0) +
        VELOCITY_DECIBELS * target[P.velocity] * (soft - 1),
    );
    // A harder pick also drives the amplifier harder.
    const amp = STRING_LEVEL * (0.5 + 0.5 * velocity) * (accented ? 1.4 : 1);
    // Notes that have ended and whose strings have stopped are forgotten.
    this.sounding = this.sounding.filter(({ held, tag }) => held || takes[0].has(tag));
    const tag = ++this.serial;

    if (note.pitch < LOWEST_PITCH) {
      // A scrape: even keys run towards the bridge and rise, odd keys fall.
      if (mono) {
        for (const take of takes) take.choke();
        this.sounding = [];
      }
      const samples = Math.max(0.03, note.end - note.start) * rate;
      const rising = Math.round(note.pitch) % 2 === 0;
      const strength = 5 * amp * (0.3 + 0.7 * target[P.pick]);
      for (let t = 0; t < (wide ? 2 : 1); t++)
        takes[t].scrape(tag, samples, rising, strength, level);
      this.sounding.push({
        tag,
        end: note.end,
        held: true,
        ended: 0,
        pitch: note.pitch,
        root: 0,
        scrape: true,
        muted: false,
      });
      return;
    }

    const pitch = clamp(note.pitch, LOWEST_PITCH, HIGHEST_PITCH);
    const root = 440 * 2 ** ((pitch - 69) / 12);
    const last = this.sounding.at(-1);
    const open =
      last &&
      !last.scrape &&
      !last.muted &&
      (last.held || this.clock - last.ended <= SLIDE_GRACE_SECONDS * rate);
    if (mono && note.slideFrom !== undefined && last && open) {
      // A slide or a bend: the strings that sound move to the new pitch, and no pick strikes.
      const ratio = 2 ** ((pitch - last.pitch) / 12);
      const slew = 1 - Math.exp(-3 / (glideSeconds(target[P.glide]) * rate));
      for (const take of takes) {
        take.glide(last.tag, ratio, slew);
        if (!last.held) take.decay(last.tag, sustainDecibels(target[P.sustain]));
      }
      last.pitch = pitch;
      last.root = root;
      last.end = note.end;
      last.held = true;
      return;
    }

    const sixteenth = 15 / this.bpm;
    const limit = MUTE_STEPS[clamp(Math.round(target[P.muteMode]), 0, MUTE_STEPS.length - 1)];
    // A note that is shorter than the Mute switch says is played with the hand on the strings.
    const muted = note.end - note.start < limit * sixteenth * 0.97;
    const tone = muted ? 0.12 + 0.5 * target[P.muteTone] : 1;
    const pickSlew =
      1 - Math.exp((-TAU * Math.min(pickHz(target[P.pickTone]) * tone, 0.4 * rate)) / rate);
    const decay = muted
      ? this.fall(muteSeconds(target[P.muteTime]), root)
      : sustainDecibels(target[P.sustain]);
    const treble = muted ? 400 + 4000 * (1 - target[P.muteTone]) : dampDecibels(target[P.damp]);
    const cents = wide ? DETUNE_CENTS * target[P.detune] : 0;
    const strum = Math.round(STRUM_SECONDS * rate);
    let semitones: readonly number[] = [0];
    let wait = 0;
    let share = Math.SQRT1_2;
    if (mono) {
      for (const take of takes) take.choke();
      this.sounding = [];
      const chord =
        CHORD_SEMITONES[clamp(Math.round(target[P.chord]), 0, CHORD_SEMITONES.length - 1)];
      semitones = [0, ...chord].filter((added) => pitch + added <= HIGHEST_PITCH + 12);
      // The strings of a chord share the level of one string.
      share = 1 / Math.sqrt(semitones.length);
    } else {
      // A string that is picked again starts anew, and a seventh note takes the oldest string.
      const same = this.sounding.findIndex((sounding) => sounding.pitch === pitch);
      if (same >= 0) {
        for (const take of takes) take.choke(this.sounding[same].tag);
        this.sounding.splice(same, 1);
      }
      if (this.sounding.length >= MAX_NOTES) {
        const oldest = this.sounding.shift()!;
        for (const take of takes) take.choke(oldest.tag);
      }
      // Notes that start together are strummed: each string a moment after the one below.
      this.strummed = this.clock === this.struck ? this.strummed + 1 : 0;
      wait = this.strummed * strum;
    }
    this.struck = this.clock;
    const click = 4 * target[P.pick] ** 2 * amp * (muted ? 0.7 : 1);
    for (let t = 0; t < (wide ? 2 : 1); t++) {
      const offset = wide ? (t ? cents / 2 : -cents / 2) : 0;
      semitones.forEach((added, index) => {
        takes[t].strike(
          tag,
          root * 2 ** ((added + offset / 100) / 12),
          amp * share,
          decay,
          treble,
          pickSlew,
          // The second take picks a little nearer to the neck.
          0.06 + 0.24 * target[P.pickPosition] + 0.02 * t,
          wait + index * strum,
        );
      });
      // The pick is heard once for a strum.
      if (wait === 0) takes[t].pick(click, level);
    }
    this.sounding.push({
      tag,
      end: note.end,
      held: !muted,
      ended: 0,
      pitch,
      root,
      scrape: false,
      muted,
    });
  }

  private release(sounding: Sounding) {
    sounding.held = false;
    sounding.ended = this.clock;
    if (sounding.scrape) {
      for (const take of this.takes) take.endScrape();
      return;
    }
    const decay = this.fall(RELEASE_SECONDS, sounding.root);
    for (const take of this.takes) take.decay(sounding.tag, decay);
  }

  render(left: Float32Array, right: Float32Array, time: number) {
    const { rate, queue } = this;
    const frames = left.length;
    // An event is due at the first sample whose middle is at or after it. Half a sample of
    // tolerance keeps rounding from moving an onset.
    const origin = time * rate + 0.5;
    let position = 0;
    while (position < frames) {
      let length = Math.min(CHUNK - (this.clock % CHUNK), frames - position);
      if (this.cut > 0) {
        // Notes that came after the cut wait the few milliseconds until it is over.
        length = Math.min(length, this.cut);
      } else {
        while (queue.length && Math.ceil(queue[0].start * rate - origin) <= position) {
          this.strike(queue.shift()!);
        }
        let next = queue.length ? Math.ceil(queue[0].start * rate - origin) : Infinity;
        for (const sounding of this.sounding) {
          if (!sounding.held) continue;
          const end = Math.ceil(sounding.end * rate - origin);
          if (end <= position) this.release(sounding);
          else if (end < next) next = end;
        }
        if (next - position < length) length = next - position;
      }
      if (this.asleep) {
        left.fill(0, position, position + length);
        right.fill(0, position, position + length);
        this.rested = true;
        // The takes can come to rest during a cut. Notes would wait for its end for ever.
        this.cut = 0;
      } else {
        this.block(left, right, position, length);
      }
      position += length;
      this.clock += length;
    }
  }

  private block(left: Float32Array, right: Float32Array, position: number, length: number) {
    const { target, smooth, seen, settings, takes, a, b, late, rate } = this;
    if (this.rested) smooth.set(target);
    else for (let i = 0; i < smooth.length; i++) smooth[i] += this.slew * (target[i] - smooth[i]);
    this.rested = false;
    let moved = false;
    for (const id of [P.tight, P.lowCut, P.voice, P.presence, P.tone, P.cabinet]) {
      if (!(Math.abs(smooth[id] - seen[id]) <= 1e-4)) moved = true;
    }
    if (moved) {
      seen.set(smooth);
      settings.tightHz = tightHz(smooth[P.tight]);
      settings.lowCutHz = lowCutHz(smooth[P.lowCut]);
      settings.voiceHz = voiceHz(smooth[P.voice]);
      settings.presence = PRESENCE_DECIBELS * smooth[P.presence];
      settings.toneHz = toneHz(smooth[P.tone]);
      settings.cabinetHz = cabinetHz(smooth[P.cabinet]);
      takes[0].tune(settings);
      takes[1].tune(settings);
    }
    if (!(Math.abs(target[P.pickTone] - this.pickSeen) <= 1e-4)) {
      this.pickSeen = target[P.pickTone];
      for (const take of takes) take.shapeClick(1500 + 3500 * this.pickSeen);
    }
    const drive = driveDecibels(smooth[P.drive]);
    settings.first = gain(0.6 * drive);
    settings.second = gain(0.4 * drive);
    settings.flanger = Math.round(target[P.flanger]);
    settings.flangerHz = flangerHz(smooth[P.flangerRate]);
    settings.flangerDepth = smooth[P.flangerDepth];
    settings.flangerFeedback = MAX_FLANGER_FEEDBACK * smooth[P.flangerFeedback];
    settings.flangerMix = smooth[P.flangerMix];
    settings.wah = Math.round(target[P.wah]);
    settings.wahPedal = smooth[P.wahPedal];
    settings.wahEnvelope = smooth[P.wahEnvelope];
    settings.wahHz = wahRateHz(smooth[P.wahRate]);
    settings.wahSweep = smooth[P.wahSweep];
    settings.wahQ = 1.5 + 8 * smooth[P.wahPeak];
    const width = clamp(smooth[P.width], 0, 1);
    const volume = 0.1 * smooth[P.volume] ** 2;
    if (takes[0].resting) a.fill(0, 0, length);
    else takes[0].run(a, length, settings);
    if (takes[1].resting) b.fill(0, 0, length);
    else takes[1].run(b, length, settings);
    // One take in the middle with no width. With width the two takes move apart, and the second
    // one fades in over the first third of the travel.
    const angle = ((1 - width) * Math.PI) / 4;
    const near = Math.cos(angle);
    const far = Math.sin(angle);
    const share = Math.min(1, width / 0.3);
    const doubled = share * share * (3 - 2 * share);
    // The two sides together are as loud with two takes as with one.
    const scale = (volume * Math.SQRT2) / Math.sqrt(1 + doubled * doubled);
    const wait = clamp(Math.round(LOOSE_SECONDS * smooth[P.loose] * rate), 0, late.length - 1);
    let cut = this.cut;
    for (let i = 0; i < length; i++) {
      late[this.lateAt] = b[i];
      let from = this.lateAt - wait;
      if (from < 0) from += late.length;
      const other = late[from] * doubled;
      this.lateAt = this.lateAt + 1 === late.length ? 0 : this.lateAt + 1;
      let fade = 1;
      if (cut > 0) fade = --cut / this.cutSamples;
      left[position + i] = ceiling(scale * fade * (near * a[i] + far * other));
      right[position + i] = ceiling(scale * fade * (far * a[i] + near * other));
    }
    if (this.cut > 0 && cut === 0) {
      for (const take of takes) take.reset();
      late.fill(0);
      this.sounding = [];
    }
    this.cut = cut;
  }
}
