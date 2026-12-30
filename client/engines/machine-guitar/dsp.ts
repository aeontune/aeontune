/**
 * Signal model of a machine guitar: a hard, tight, distorted guitar that is played from notes.
 *
 * Plain TypeScript without Web Audio or DOM types, so the same class runs in an AudioWorklet and
 * in Node for tests and measurements. Nothing is sampled: a string is a delay line with a loop
 * filter, the pick is a pair of pulses and a burst of seeded noise, and the amplifier and the
 * cabinet are a waveshaper between filters.
 *
 *   strings (1 to 3) + pick noise ─ high-pass ─ pickup ─ drive (4x) ─ level ─ cabinet ─┐  a take
 *                                                                                      ▼
 *                                         take A, take B (detuned, late) ─ width ─ volume ─ out
 */
import {
  ACCENT_DECIBELS,
  ACCENT_VELOCITY,
  CHORD_SEMITONES,
  DETUNE_CENTS,
  GUITAR_PARAMS,
  HIGHEST_PITCH,
  LOOSE_SECONDS,
  LOWEST_PITCH,
  MUTE_STEPS,
  PRESENCE_DECIBELS,
  VELOCITY_DECIBELS,
  cabinetHz,
  dampDecibels,
  driveDecibels,
  lowCutHz,
  muteSeconds,
  pickHz,
  sustainDecibels,
  tightHz,
  toneHz,
  voiceHz,
} from './params.js';

export interface GuitarNote {
  /** Seconds on the clock that `render` is called with */
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
}

export type GuitarValues = Readonly<Record<string, number>>;

const P = Object.fromEntries(GUITAR_PARAMS.map(({ id }, index) => [id, index])) as Record<
  string,
  number
>;

const CHUNK = 32;
const MAX_QUEUE = 4096;
/** Strings of one chord: the note, its fifth or fourth, and the octave */
const COURSES = 3;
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

const TAU = 2 * Math.PI;
const gain = (decibels: number) => 10 ** (decibels / 20);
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
const S_TUNE = 1;
const S_STIFF = 2;
const S_DAMP = 3;
const S_GAIN = 4;
const S_TUNE_IN = 5;
const S_TUNE_OUT = 6;
const S_STIFF_IN = 7;
const S_STIFF_OUT = 8;
const S_DAMP_IN = 9;
const S_PICK_1 = 10;
const S_PICK_2 = 11;
const S_PICK_SLEW = 12;
const S_AMP = 13;
const S_FADE = 14;
const S_FADE_STEP = 15;
const S_PICKUP = 16;
const S_PERIOD = 17;
const S_HZ = 18;
const S_PEAK = 19;
const S_SHARE = 20;
const S_STATE = 21;

/** One string: a delay line whose loop loses a little of its treble on every round */
class GuitarString {
  private readonly line: Float64Array;
  private readonly mask: number;
  private readonly s = new Float64Array(S_STATE);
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

  constructor(private readonly rate: number) {
    let size = 1024;
    while (size < rate / 36) size *= 2;
    this.line = new Float64Array(size);
    this.mask = size - 1;
  }

  /**
   * Pick the string.
   * @param decay decibels a second that the fundamental falls
   * @param treble decibels a second that 4 kHz falls on top of that
   * @param pickSlew coefficient of the low-pass that rounds the pick
   * @param position where the pick strikes, as a share of the string
   * @param pickup where the pickup sits, as a share of the string
   * @param wait samples until the pick strikes
   */
  strike(
    hz: number,
    amp: number,
    decay: number,
    treble: number,
    pickSlew: number,
    position: number,
    pickup: number,
    wait: number,
  ) {
    const { s, rate } = this;
    this.line.fill(0);
    s.fill(0);
    const period = rate / hz;
    const w = TAU / period;
    // The loop filter: a low-pass of one pole, which takes a little of the treble on every
    // round. `keep` is its pole, found from the loss that 4 kHz is to have in one period.
    const through = 10 ** (-treble / hz / 10);
    const turn = Math.cos((TAU * Math.min(4000, 0.4 * rate)) / rate);
    const keep =
      through >= 1
        ? 0
        : (1 - through * turn - Math.sqrt((1 - through * turn) ** 2 - (1 - through) ** 2)) /
          (1 - through);
    const dampDelay = Math.atan2(keep * Math.sin(w), 1 - keep * Math.cos(w)) / w;
    // Stiffness: an all-pass that delays the low partials more, so the high ones run sharp and
    // the shape of the wave keeps moving, as it does on a steel string.
    const slow = 1 + STIFFNESS * period;
    const stiff = (1 - slow) / (1 + slow);
    const stiffDelay = allPassDelay(stiff, w);
    const whole = Math.max(1, Math.floor(period - dampDelay - stiffDelay - 0.5));
    const fraction = period - dampDelay - stiffDelay - whole;
    s[S_DELAY] = whole;
    s[S_TUNE] = Math.sin(((1 - fraction) * w) / 2) / Math.sin(((1 + fraction) * w) / 2);
    s[S_STIFF] = stiff;
    s[S_DAMP] = keep;
    s[S_PERIOD] = period;
    s[S_HZ] = hz;
    this.decay(decay);
    // A plucked string leaves the pick as a wave of two levels: one for as long as the pick is
    // from the bridge, the other for the rest of the period. It has no mean, and it is scaled so
    // that every pitch and every place of the pick has the same level. Two low-passes round it.
    const share = clamp(position, 0.02, 0.5);
    s[S_PICK_SLEW] = pickSlew;
    s[S_AMP] = amp / Math.sqrt(share * (1 - share));
    s[S_SHARE] = share;
    const gap = Math.max(1, share * period);
    this.first = wait;
    this.second = wait + Math.floor(gap);
    this.split = gap - Math.floor(gap);
    this.last = wait + Math.round(period);
    this.excited = this.last + 2 + Math.ceil(20 / pickSlew);
    s[S_PICKUP] = Math.max(1, pickup * period);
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
    const w = TAU / s[S_PERIOD];
    const keep = s[S_DAMP];
    const loop = (1 - keep) / Math.sqrt(1 - 2 * keep * Math.cos(w) + keep * keep);
    // A loop gain over one would let the string grow below its fundamental.
    s[S_GAIN] = Math.min(1, 10 ** (-decibels / s[S_HZ] / 20) / loop);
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

  /** Add the pickup signal of the string to `out`. */
  run(out: Float64Array, length: number) {
    const { s, line, mask, first, second, split, last, excited } = this;
    const delay = s[S_DELAY];
    const tune = s[S_TUNE];
    const stiff = s[S_STIFF];
    const keep = s[S_DAMP];
    const loop = s[S_GAIN];
    const slew = s[S_PICK_SLEW];
    const amp = s[S_AMP];
    const share = s[S_SHARE];
    const fadeStep = this.fading ? s[S_FADE_STEP] : 0;
    const pickup = s[S_PICKUP];
    const reach = Math.floor(pickup);
    const part = pickup - reach;
    let tuneIn = s[S_TUNE_IN];
    let tuneOut = s[S_TUNE_OUT];
    let stiffIn = s[S_STIFF_IN];
    let stiffOut = s[S_STIFF_OUT];
    let damped = s[S_DAMP_IN];
    let pick1 = s[S_PICK_1];
    let pick2 = s[S_PICK_2];
    let fade = s[S_FADE];
    let { write, age } = this;
    let peak = 0;
    for (let i = 0; i < length; i++) {
      let x = 0;
      if (age <= excited) {
        let pulse = 0;
        if (age >= first && age < last) {
          if (age < second) pulse = amp * (1 - share);
          else if (age === second) pulse = amp * (split - share);
          else pulse = -amp * share;
        }
        pick1 += slew * (pulse - pick1);
        pick2 += slew * (pick1 - pick2);
        x = pick2;
      }
      const back = line[(write - delay) & mask];
      const stiffened = stiff * (back - stiffOut) + stiffIn;
      stiffIn = back;
      stiffOut = stiffened;
      const tuned = tune * (stiffened - tuneOut) + tuneIn;
      tuneIn = stiffened;
      tuneOut = tuned;
      damped = tuned + keep * (damped - tuned);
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
    s[S_TUNE_IN] = tuneIn;
    s[S_TUNE_OUT] = tuneOut;
    s[S_STIFF_IN] = stiffIn;
    s[S_STIFF_OUT] = stiffOut;
    s[S_DAMP_IN] = damped;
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
      if (age > excited && s[S_PEAK] < 1e-7) this.stop();
      this.watched = 0;
      s[S_PEAK] = 0;
    }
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

// What a take is told for a block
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
}

/** One guitarist: the strings of a chord, the pick, the amplifier and the cabinet */
class Take {
  /** Two sets of strings, so that the note before can fade while the new one starts */
  private readonly strings: GuitarString[];
  private set = 0;
  private readonly f = new Float64Array(FILTERS);
  private readonly outer = new HalfBand(8, 5.65);
  private readonly inner = new HalfBand(4, 5.4);
  /** The burst of noise that the pick makes, and where the sounding one is in it */
  private readonly click: Float64Array;
  private clickAt = Infinity;
  private clickGain = 0;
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
  private readonly mix = new Float64Array(CHUNK);
  private quiet = 0;
  resting = true;

  constructor(
    private readonly rate: number,
    private readonly index: number,
  ) {
    this.strings = Array.from({ length: 2 * COURSES }, () => new GuitarString(rate));
    this.blockSlew = Math.exp((-TAU * 30) / (4 * rate));
    this.roundSlew = 1 - Math.exp((-TAU * 9000) / (4 * rate));
    this.levelSlew = 1 - Math.exp(-1 / (LEVEL_SECONDS * rate));
    this.click = new Float64Array(Math.round(0.02 * rate));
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

  /** Pick a note: the strings of its chord start, and the ones that sound give way. */
  strike(
    hz: readonly number[],
    amp: number,
    level: number,
    click: number,
    decay: number,
    treble: number,
    pickSlew: number,
    position: number,
  ) {
    const { strings, rate, index } = this;
    for (let i = 0; i < COURSES; i++) {
      const old = strings[this.set * COURSES + i];
      if (old.active) old.choke(Math.max(1, Math.round(CHOKE_SECONDS * rate)));
    }
    this.set = 1 - this.set;
    const strum = Math.round(STRUM_SECONDS * rate);
    for (let i = 0; i < hz.length && i < COURSES; i++) {
      strings[this.set * COURSES + i].strike(
        hz[i],
        // The strings of a chord share the level of one string.
        amp / Math.sqrt(hz.length),
        decay,
        treble,
        pickSlew,
        position,
        PICKUP[index],
        i * strum,
      );
    }
    this.levelAim = level;
    this.clickAt = 0;
    this.clickGain = click;
    this.resting = false;
    this.quiet = 0;
  }

  /** The strings of the sounding note fall by so many decibels a second from now on. */
  decay(decibels: number) {
    for (let i = 0; i < COURSES; i++) {
      const string = this.strings[this.set * COURSES + i];
      if (string.active && !string.fading) string.decay(decibels);
    }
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
    this.blocked = this.blockedIn = this.rounded = this.tilt = 0;
    this.level = this.levelAim = 0;
    this.clickAt = Infinity;
    this.resting = true;
    this.quiet = 0;
  }

  /** Whether a string of the take still moves */
  get ringing() {
    return this.strings.some((string) => string.active);
  }

  /** Render the take into `out`. */
  run(out: Float64Array, length: number, first: number, second: number) {
    const { mix, strings, f, click, outer, inner, blockSlew, roundSlew, levelSlew } = this;
    mix.fill(0, 0, length);
    for (const string of strings) if (string.active) string.run(mix, length);
    if (this.clickAt < click.length) {
      const count = Math.min(length, click.length - this.clickAt);
      for (let i = 0; i < count; i++) mix[i] += this.clickGain * click[this.clickAt + i];
      this.clickAt += count;
    }
    let { blocked, blockedIn, rounded, level, tilt } = this;
    const { tiltSlew } = this;
    const aim = this.levelAim;
    let peak = 0;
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
      // hard one, with a high-pass and a low-pass between them.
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
      const size = y < 0 ? -y : y;
      if (size > peak) peak = size;
    }
    this.blocked = blocked;
    this.blockedIn = blockedIn;
    this.rounded = rounded;
    this.level = level;
    this.tilt = tilt;
    // The take rests once its strings have stopped and the cabinet has rung out.
    if (this.ringing || this.clickAt < click.length || peak > 1e-6) this.quiet = 0;
    else this.quiet += length;
    if (this.quiet > TAIL_SECONDS * this.rate) this.reset();
  }
}

/** The machine guitar of one track: one note at a time, played by one or two takes */
export class MachineGuitar {
  private readonly target = Float64Array.from(GUITAR_PARAMS, ({ initial }) => initial);
  private readonly smooth = Float64Array.from(GUITAR_PARAMS, ({ initial }) => initial);
  private queue: GuitarNote[] = [];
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
  };
  /** The positions that the filters were last worked out for */
  private readonly seen = new Float64Array(GUITAR_PARAMS.length).fill(Number.NaN);
  private clock = 0;
  /** The note that sounds: its end in seconds, and whether it rings open and is still held */
  private end = 0;
  private held = false;
  /** Frequency of the note that sounds */
  private root = 110;
  private cut = 0;
  private readonly cutSamples: number;
  private readonly slew: number;
  private readonly bpm: number;
  private rested = true;

  constructor(
    private readonly rate: number,
    bpm = 120,
    values: GuitarValues = {},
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
  set(values: GuitarValues) {
    for (const [id, value] of Object.entries(values)) {
      if (Object.hasOwn(P, id) && Number.isFinite(value)) this.target[P[id]] = value;
    }
  }

  add(notes: readonly GuitarNote[]) {
    for (const note of notes) {
      if (![note.start, note.end, note.pitch, note.velocity].every(Number.isFinite)) continue;
      if (this.queue.length >= MAX_QUEUE) continue;
      let index = this.queue.length;
      while (index > 0 && this.queue[index - 1].start > note.start) index--;
      this.queue.splice(index, 0, note);
    }
  }

  /** Forget the notes that have not started. The sounding note runs to its end. */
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

  private strike(note: GuitarNote) {
    const { target, rate } = this;
    const sixteenth = 15 / this.bpm;
    const limit = MUTE_STEPS[clamp(Math.round(target[P.muteMode]), 0, MUTE_STEPS.length - 1)];
    // A note that is shorter than the Mute switch says is played with the hand on the strings.
    const muted = note.end - note.start < limit * sixteenth * 0.97;
    const velocity = clamp(note.velocity, 0, 1);
    const accented = velocity >= ACCENT_VELOCITY;
    const soft = Math.min(velocity, ACCENT_VELOCITY) / ACCENT_VELOCITY;
    const level = gain(
      (accented ? ACCENT_DECIBELS * target[P.accent] : 0) +
        VELOCITY_DECIBELS * target[P.velocity] * (soft - 1),
    );
    // A harder pick also drives the amplifier harder.
    const amp = STRING_LEVEL * (0.5 + 0.5 * velocity) * (accented ? 1.4 : 1);
    const pitch = clamp(note.pitch, LOWEST_PITCH, HIGHEST_PITCH);
    const root = 440 * 2 ** ((pitch - 69) / 12);
    const chord =
      CHORD_SEMITONES[clamp(Math.round(target[P.chord]), 0, CHORD_SEMITONES.length - 1)];
    const wide = target[P.width] > 0;
    const cents = wide ? DETUNE_CENTS * target[P.detune] : 0;
    const tone = muted ? 0.12 + 0.5 * target[P.muteTone] : 1;
    const pickSlew =
      1 - Math.exp((-TAU * Math.min(pickHz(target[P.pickTone]) * tone, 0.4 * rate)) / rate);
    const decay = muted
      ? this.fall(muteSeconds(target[P.muteTime]), root)
      : sustainDecibels(target[P.sustain]);
    const treble = muted ? 400 + 4000 * (1 - target[P.muteTone]) : dampDecibels(target[P.damp]);
    const click = 4 * target[P.pick] ** 2 * amp * (muted ? 0.7 : 1);
    for (let t = 0; t < (wide ? 2 : 1); t++) {
      const offset = wide ? (t ? cents / 2 : -cents / 2) : 0;
      const hz = [0, ...chord]
        .filter((semitones) => pitch + semitones <= HIGHEST_PITCH + 12)
        .map((semitones) => 440 * 2 ** ((pitch + semitones - 69 + offset / 100) / 12));
      this.takes[t].strike(
        hz,
        amp,
        level,
        click,
        decay,
        treble,
        pickSlew,
        // The second take picks a little nearer to the neck.
        0.06 + 0.24 * target[P.pickPosition] + 0.02 * t,
      );
    }
    this.end = note.end;
    this.held = !muted;
    this.root = root;
  }

  private release() {
    this.held = false;
    const decay = this.fall(RELEASE_SECONDS, this.root);
    for (const take of this.takes) take.decay(decay);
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
        if (this.held) {
          const end = Math.ceil(this.end * rate - origin);
          if (end <= position) this.release();
          else if (end < next) next = end;
        }
        if (next - position < length) length = next - position;
      }
      if (this.asleep) {
        left.fill(0, position, position + length);
        right.fill(0, position, position + length);
        this.rested = true;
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
    const drive = driveDecibels(smooth[P.drive]);
    const first = gain(0.6 * drive);
    const second = gain(0.4 * drive);
    const width = clamp(smooth[P.width], 0, 1);
    const volume = 0.2 * smooth[P.volume] ** 2;
    if (takes[0].resting) a.fill(0, 0, length);
    else takes[0].run(a, length, first, second);
    const doubled = !takes[1].resting;
    if (doubled) takes[1].run(b, length, first, second);
    else b.fill(0, 0, length);
    // One take in the middle with no width. With width the two takes move apart, and the second
    // one fades in over the first third of the travel.
    const angle = ((1 - width) * Math.PI) / 4;
    const near = Math.cos(angle);
    const far = Math.sin(angle);
    const share = Math.min(1, width / 0.3);
    const second2 = share * share * (3 - 2 * share);
    // The two sides together are as loud with two takes as with one.
    const scale = (volume * Math.SQRT2) / Math.sqrt(1 + second2 * second2);
    const wait = clamp(Math.round(LOOSE_SECONDS * smooth[P.loose] * rate), 0, late.length - 1);
    let cut = this.cut;
    for (let i = 0; i < length; i++) {
      late[this.lateAt] = b[i];
      let from = this.lateAt - wait;
      if (from < 0) from += late.length;
      const other = late[from] * second2;
      this.lateAt = this.lateAt + 1 === late.length ? 0 : this.lateAt + 1;
      let fade = 1;
      if (cut > 0) fade = --cut / this.cutSamples;
      left[position + i] = scale * fade * (near * a[i] + far * other);
      right[position + i] = scale * fade * (far * a[i] + near * other);
    }
    if (this.cut > 0 && cut === 0) {
      for (const take of takes) take.reset();
      late.fill(0);
      this.held = false;
    }
    this.cut = cut;
  }
}
