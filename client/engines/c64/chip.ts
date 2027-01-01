/**
 * A model of the SID, the sound chip of the Commodore 64, in its two versions: the MOS 6581 and
 * the 8580. It is written for this project from published descriptions of the chip and holds no
 * code or measured tables of another emulator. The chip is addressed as on the machine, through
 * its 25 write registers, and runs one clock cycle at a time: three voices with a 24-bit phase
 * accumulator, the four waveforms and their combinations, hard sync and ring modulation between
 * neighbours, an 8-bit envelope with its rate counter, and the filter and volume that follow.
 *
 * It is plain arithmetic on numbers, so the audio worklet and the offline tests run the same code.
 */

/** Clock cycles a second of a PAL machine */
export const PAL_CLOCK = 985_248;
/** Clock cycles between two calls of a music routine on a PAL machine: 312 lines of 63 cycles */
export const PAL_FRAME = 19_656;

export const MOS6581 = 0;
export const MOS8580 = 1;
export type ChipModel = typeof MOS6581 | typeof MOS8580;

// Registers, as offsets from $D400. A voice has seven, and voice n starts at 7 * n.
export const FREQ_LO = 0;
export const FREQ_HI = 1;
export const PW_LO = 2;
export const PW_HI = 3;
export const CONTROL = 4;
export const ATTACK_DECAY = 5;
export const SUSTAIN_RELEASE = 6;
export const CUTOFF_LO = 21;
export const CUTOFF_HI = 22;
export const RES_FILT = 23;
export const MODE_VOL = 24;
/** Read only: the upper eight bits of the waveform of voice 3, and its envelope */
export const OSC3 = 27;
export const ENV3 = 28;

// Bits of a control register
export const GATE = 0x01;
export const SYNC = 0x02;
export const RING = 0x04;
export const TEST = 0x08;
export const TRIANGLE = 0x10;
export const SAWTOOTH = 0x20;
export const PULSE = 0x40;
export const NOISE = 0x80;

// Bits of the mode and volume register
export const LOW_PASS = 0x10;
export const BAND_PASS = 0x20;
export const HIGH_PASS = 0x40;
export const VOICE3_OFF = 0x80;

/**
 * Clock cycles between two steps of the envelope for each of the 16 rates. An attack takes 255
 * steps, which gives the 2 ms to 8 s of the data sheet.
 */
export const RATE_PERIODS = [
  9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251,
] as const;

const ATTACK = 0;
const DECAY_SUSTAIN = 1;
const RELEASE = 2;

/** Clock cycles in one sample of the filter. The oscillators and envelopes run every cycle. */
const DECIMATION = 4;
/** The shift register of the noise after a reset */
const NOISE_RESET = 0x7ffff8;
/** Cycles that the test bit is held before the shift register of the noise fills with ones */
const TEST_FADE = [0x8000, 0x950000] as const;
/** The waveform value that gives no output: the 6581 sits well below the middle. */
const WAVE_ZERO = [0x380, 0x800] as const;
/** One voice at full level is ±1 before this. */
const OUTPUT_LEVEL = 0.3;

/*
 * The cutoff of the 6581 rises slowly at the bottom of its register, steeply in the middle and
 * flattens at the top, and no two chips agree on the numbers. This is one plausible chip.
 */
const CUTOFF_6581_LOW = 220;
const CUTOFF_6581_HIGH = 17_000;
const CUTOFF_6581_CENTRE = 0.39;
const CUTOFF_6581_SLOPE = 14;
/** The 8580 is close to a straight line. */
const CUTOFF_8580_LOW = 30;
const CUTOFF_8580_HIGH = 12_500;
/**
 * How far the signal moves the cutoff of the 6581, in hertz for a voice at full level. Its
 * resistors are transistors whose resistance depends on the voltage across them, so a loud
 * signal opens the filter on one half of the wave and closes it on the other.
 */
const BEND_HZ = 500;
/** Where the amplifiers of the 6581 filter start to flatten the wave */
const FILTER_HEADROOM = 3.2;
/** The RC filters between the chip and the audio socket of the machine */
const BOARD_LOW_PASS_HZ = 16_000;
const BOARD_HIGH_PASS_HZ = 16;

/** Sub-sample positions of the resampling kernel */
const PHASES = 128;
const STOP_BAND_DECIBELS = 72;

const parallel = (a: number, b: number) =>
  a === Infinity ? b : b === Infinity ? a : (a * b) / (a + b);

/**
 * The output of a resistor-ladder converter for every input, from 0 to 1. `leg` is the resistance
 * of a leg over that of a rung. A leg of 2 with a terminating resistor is the ideal converter;
 * the 6581 has legs near 2.2 and no terminator, which makes its steps uneven.
 */
export function ladder(bits: number, leg = 2, terminated = true) {
  // What each node sees towards the lowest bit and towards the output, its own leg left out
  const below = new Float64Array(bits);
  const above = new Float64Array(bits);
  for (let i = 0; i < bits; i++) {
    below[i] = i === 0 ? (terminated ? leg : Infinity) : 1 + parallel(leg, below[i - 1]);
  }
  for (let i = bits - 1; i >= 0; i--) {
    above[i] = i === bits - 1 ? Infinity : 1 + parallel(leg, above[i + 1]);
  }
  const weights = new Float64Array(bits);
  for (let i = 0; i < bits; i++) {
    const rest = parallel(below[i], above[i]);
    let volts = rest === Infinity ? 1 : rest / (leg + rest);
    for (let node = i + 1; node < bits; node++) {
      const load = parallel(leg, above[node]);
      volts *= load / (1 + load);
    }
    weights[i] = volts;
  }
  const table = new Float64Array(1 << bits);
  for (let value = 1; value < table.length; value++) {
    const bit = 31 - Math.clz32(value);
    table[value] = table[value ^ (1 << bit)] + weights[bit];
  }
  const full = table[table.length - 1];
  for (let value = 0; value < table.length; value++) table[value] /= full;
  return table;
}

interface Tables {
  /** The level of a 12-bit waveform value around the value that gives no output */
  wave: Float64Array;
  /** The level of the envelope, from 0 to 1 */
  envelope: Float64Array;
  /** Hertz of the filter for each of the 2048 cutoff values */
  cutoff: Float64Array;
}

function buildTables(model: ChipModel): Tables {
  const old = model === MOS6581;
  const waveDac = old ? ladder(12, 2.2, false) : ladder(12);
  const wave = new Float64Array(4096);
  const zero = waveDac[WAVE_ZERO[model]];
  for (let value = 0; value < 4096; value++) wave[value] = (waveDac[value] - zero) * 2;
  const envelope = old ? ladder(8, 2.2, false) : ladder(8);
  const cutoffDac = old ? ladder(11, 2.2, false) : ladder(11);
  const cutoff = new Float64Array(2048);
  for (let value = 0; value < 2048; value++) {
    const position = cutoffDac[value];
    if (old) {
      const curve =
        1 / (1 + Math.exp(-CUTOFF_6581_SLOPE * (position - CUTOFF_6581_CENTRE))) -
        1 / (1 + Math.exp(CUTOFF_6581_SLOPE * CUTOFF_6581_CENTRE));
      cutoff[value] = CUTOFF_6581_LOW * (CUTOFF_6581_HIGH / CUTOFF_6581_LOW) ** curve;
    } else {
      cutoff[value] = CUTOFF_8580_LOW + (CUTOFF_8580_HIGH - CUTOFF_8580_LOW) * position;
    }
  }
  return { wave, envelope, cutoff };
}

const tables: (Tables | undefined)[] = [];
const tablesOf = (model: ChipModel) => (tables[model] ??= buildTables(model));

/** Hertz of the filter for a cutoff value from 0 to 2047 */
export const cutoffHertz = (model: ChipModel, value: number) =>
  tablesOf(model).cutoff[Math.min(2047, Math.max(0, Math.round(value)))];

/** The frequency register for a pitch in hertz, limited to its 16 bits */
export const frequencyRegister = (hertz: number, clock = PAL_CLOCK) =>
  Math.min(0xffff, Math.max(0, Math.round((hertz * 0x1000000) / clock)));

/**
 * Where two or more waveforms are selected, the chip does not add them: their output bits are
 * tied together, and a bit that is low pulls its neighbours down. The result is thinner and
 * quieter than the logical AND, on the 6581 much more so: little is left but a peak where the
 * waves are near their top. Each pass here clears every bit that has a low neighbour. The passes
 * per combination are an estimate of that behaviour, not a measurement of a chip.
 */
const PULL_PASSES = [
  // 6581: triangle + saw, pulse + triangle, pulse + saw, all three
  [3, 1, 3, 4],
  // 8580
  [1, 1, 1, 1],
] as const;

function pull(value: number, passes: number) {
  for (let pass = 0; pass < passes; pass++) {
    value &= ((value >> 1) | 0x800) & ((value << 1) | 1);
  }
  return value;
}

/** A Kaiser window, by the distance from its middle as a fraction of its half width */
function kaiser(x: number, beta: number) {
  const bessel = (value: number) => {
    let sum = 1;
    let term = 1;
    for (let k = 1; k < 40; k++) {
      term *= (value / (2 * k)) ** 2;
      sum += term;
    }
    return sum;
  };
  return Math.abs(x) >= 1 ? 0 : bessel(beta * Math.sqrt(1 - x * x)) / bessel(beta);
}

interface Kernel {
  taps: number;
  values: Float32Array;
}

/** The low-pass that takes the signal of the chip to an output rate, by sub-sample position */
function buildKernel(innerRate: number, rate: number): Kernel {
  // The pass band ends below the highest pitch of the output and the stop band starts as far
  // above half the output rate, so what folds back lands above the pass band.
  const pass = Math.min(20_000, 0.42 * rate);
  const stop = rate - pass;
  const width = (stop - pass) / innerRate;
  const beta = 0.1102 * (STOP_BAND_DECIBELS - 8.7);
  const taps = 2 * Math.ceil((STOP_BAND_DECIBELS - 7.95) / (14.36 * width) / 2);
  const centre = (pass + stop) / 2 / innerRate;
  const values = new Float32Array(PHASES * taps);
  for (let phase = 0; phase < PHASES; phase++) {
    const row = phase * taps;
    let sum = 0;
    for (let tap = 0; tap < taps; tap++) {
      const distance = tap - taps + 1 - phase / PHASES + taps / 2;
      const angle = 2 * Math.PI * centre * distance;
      const value =
        (angle === 0 ? 1 : Math.sin(angle) / angle) * kaiser(distance / (taps / 2), beta);
      values[row + tap] = value;
      sum += value;
    }
    for (let tap = 0; tap < taps; tap++) values[row + tap] /= sum;
  }
  return { taps, values };
}

const kernels = new Map<string, Kernel>();
/** The kernel of a rate. It takes milliseconds to compute, so it is kept. */
function kernelOf(rate: number, clock = PAL_CLOCK) {
  const innerRate = clock / DECIMATION;
  const key = `${innerRate} ${rate}`;
  const kernel = kernels.get(key) ?? buildKernel(innerRate, rate);
  kernels.set(key, kernel);
  return kernel;
}

/** Compute what every chip needs, before anything plays. */
export function prepareChip(rate: number) {
  kernelOf(rate);
  tablesOf(MOS6581);
  tablesOf(MOS8580);
}

export class SidChip {
  /** Samples a second of the filter and of the signal that is resampled to the output rate */
  readonly innerRate: number;
  private model: ChipModel;
  private wave: Float64Array;
  private envelopeLevel: Float64Array;
  private cutoffTable: Float64Array;
  private readonly registers = new Uint8Array(25);

  // The voices
  private readonly accumulator = new Int32Array(3);
  private readonly frequency = new Int32Array(3);
  private readonly pulseWidth = new Int32Array(3);
  private readonly control = new Int32Array(3);
  private readonly shift = new Int32Array(3).fill(NOISE_RESET);
  private readonly noise = new Int32Array(3);
  private readonly held = new Int32Array(3);
  private readonly testCycles = new Int32Array(3);
  private readonly rising = new Int32Array(3);
  private readonly envelope = new Int32Array(3);
  private readonly stage = new Int32Array(3).fill(RELEASE);
  private readonly rateCounter = new Int32Array(3);
  private readonly ratePeriod = new Int32Array(3).fill(RATE_PERIODS[0]);
  private readonly expCounter = new Int32Array(3);
  private readonly expPeriod = new Int32Array(3).fill(1);
  private readonly holdZero = new Int32Array(3).fill(1);
  private readonly sustain = new Int32Array(3);

  // The filter and what follows it
  private routed = 0;
  private modes = 0;
  private volume = 0;
  private w0 = 0;
  private damping = 1;
  private bend = 0;
  private floor = 0;
  private low = 0;
  private band = 0;
  private boardLow = 0;
  private readonly boardLowStep: number;
  private dcIn = 0;
  private dcOut = 0;
  private readonly dcKeep: number;

  // The resampler
  private readonly taps: number;
  private readonly kernel: Float32Array;
  private readonly ring: Float32Array;
  private readonly mask: number;
  private written = 0;
  private position: number;
  private readonly ratio: number;

  constructor(
    private readonly rate: number,
    model: ChipModel = MOS6581,
    private readonly clock = PAL_CLOCK,
  ) {
    this.innerRate = clock / DECIMATION;
    this.model = model;
    ({ wave: this.wave, envelope: this.envelopeLevel, cutoff: this.cutoffTable } = tablesOf(model));
    this.boardLowStep = 1 - Math.exp((-2 * Math.PI * BOARD_LOW_PASS_HZ) / this.innerRate);
    this.dcKeep = Math.exp((-2 * Math.PI * BOARD_HIGH_PASS_HZ) / rate);
    this.ratio = this.innerRate / rate;

    const { taps, values } = kernelOf(rate, clock);
    this.taps = taps;
    this.kernel = values;
    let size = 64;
    while (size < this.taps + 2 * Math.ceil(this.ratio) + 8) size *= 2;
    this.ring = new Float32Array(size);
    this.mask = size - 1;
    this.position = this.taps;
    this.tune();
  }

  /** Seconds between a write to a register and its effect at the output */
  get latency() {
    return this.taps / 2 / this.innerRate;
  }

  /** Swap the chip. The registers and the state of the voices stay. */
  setModel(model: ChipModel) {
    if (model === this.model) return;
    this.model = model;
    ({ wave: this.wave, envelope: this.envelopeLevel, cutoff: this.cutoffTable } = tablesOf(model));
    this.tune();
  }

  /** Write a register, from 0 to 24 */
  write(register: number, value: number) {
    if (register < 0 || register > 24) return;
    value &= 0xff;
    const { registers } = this;
    const before = registers[register];
    registers[register] = value;
    if (register > 20) {
      this.routed = registers[RES_FILT] & 7;
      this.modes = registers[MODE_VOL] & 0xf0;
      this.volume = (registers[MODE_VOL] & 15) / 15;
      this.tune();
      return;
    }
    const voice = (register / 7) | 0;
    const base = voice * 7;
    switch (register - base) {
      case FREQ_LO:
      case FREQ_HI:
        this.frequency[voice] = registers[base] | (registers[base + 1] << 8);
        break;
      case PW_LO:
      case PW_HI:
        this.pulseWidth[voice] = registers[base + 2] | ((registers[base + 3] & 15) << 8);
        break;
      case CONTROL:
        this.setControl(voice, before, value);
        break;
      default:
        this.sustain[voice] = (registers[base + 6] >> 4) * 17;
        this.setRate(voice);
    }
  }

  /** Read a register. Only the oscillator and the envelope of voice 3 answer. */
  read(register: number) {
    if (register === ENV3) return this.envelope[2];
    if (register === OSC3) return this.waveform(2) >> 4;
    return 0;
  }

  /** The envelope of a voice, from 0 to 255 */
  envelopeOf(voice: number) {
    return this.envelope[voice];
  }

  /** Whether the gate of a voice is open */
  gated(voice: number) {
    return (this.control[voice] & GATE) !== 0;
  }

  /** Whether every envelope has run out, so the chip gives nothing but silence */
  get quiet() {
    const { envelope, control } = this;
    return (
      !(envelope[0] | envelope[1] | envelope[2]) && !((control[0] | control[1] | control[2]) & GATE)
    );
  }

  private setControl(voice: number, before: number, value: number) {
    this.control[voice] = value;
    if (value & TEST && !(before & TEST)) {
      this.accumulator[voice] = 0;
      this.testCycles[voice] = TEST_FADE[this.model];
    } else if (before & TEST && !(value & TEST)) {
      // Releasing the test bit clocks the shift register once.
      const shift = this.shift[voice];
      this.shift[voice] = ((shift << 1) & 0x7fffff) | (~(shift >> 17) & 1);
      this.noise[voice] = noiseBits(this.shift[voice]);
    }
    if (value & GATE && !(before & GATE)) {
      this.stage[voice] = ATTACK;
      this.holdZero[voice] = 0;
    } else if (!(value & GATE) && before & GATE) {
      this.stage[voice] = RELEASE;
    }
    this.setRate(voice);
  }

  /**
   * The rate counter runs on while the rate changes. A new period below the counter is reached
   * only after the counter has wrapped around its 15 bits, about 33 ms later: the late attack
   * that C-64 musicians avoid with a hard restart.
   */
  private setRate(voice: number) {
    const base = voice * 7;
    const stage = this.stage[voice];
    const attackDecay = this.registers[base + ATTACK_DECAY];
    this.ratePeriod[voice] =
      RATE_PERIODS[
        stage === ATTACK
          ? attackDecay >> 4
          : stage === DECAY_SUSTAIN
            ? attackDecay & 15
            : this.registers[base + SUSTAIN_RELEASE] & 15
      ];
  }

  /** The filter coefficients for the registers as they stand */
  private tune() {
    const { registers, innerRate } = this;
    const value = (registers[CUTOFF_LO] & 7) | (registers[CUTOFF_HI] << 3);
    const hertz = Math.min(this.cutoffTable[value], innerRate / 8);
    this.w0 = 2 * Math.sin((Math.PI * hertz) / innerRate);
    const resonance = registers[RES_FILT] >> 4;
    // The 6581 never comes near to ringing on its own; the 8580 peaks about twice as high.
    const q = this.model === MOS6581 ? 0.707 + resonance / 15 : 0.707 * 2 ** (resonance / 8);
    this.damping = 1 / q;
    this.bend = this.model === MOS6581 ? (2 * Math.PI * BEND_HZ) / innerRate : 0;
    // A fixed resistor beside each transistor keeps the cutoff from falling below its lowest value.
    this.floor = 2 * Math.sin((Math.PI * this.cutoffTable[0]) / innerRate);
  }

  /** The 12-bit output of the waveform selector of a voice */
  private waveform(voice: number) {
    const control = this.control[voice];
    const selected = control >> 4;
    if (!selected) return this.held[voice];
    const accumulator = this.accumulator[voice];
    let value = 0xfff;
    let ramps = 0;
    if (selected & 1) {
      const source = control & RING ? accumulator ^ this.accumulator[(voice + 2) % 3] : accumulator;
      value = ((source & 0x800000 ? ~accumulator : accumulator) >> 11) & 0xfff;
      ramps = 1;
    }
    if (selected & 2) {
      value &= accumulator >> 12;
      ramps += 2;
    }
    if (selected & 4) {
      if (!(control & TEST) && accumulator >> 12 < this.pulseWidth[voice]) value = 0;
      else if (ramps) value = pull(value, PULL_PASSES[this.model][ramps]);
    } else if (ramps === 3) {
      value = pull(value, PULL_PASSES[this.model][0]);
    }
    if (selected & 8) {
      value &= this.noise[voice];
      if (selected > 8) {
        // The other waveforms pull the noise bits low, and the shift register keeps what it
        // sees, so noise in a combination soon falls silent until the test bit resets it.
        this.shift[voice] &= noiseMask(value);
        this.noise[voice] = noiseBits(this.shift[voice]);
      }
    }
    this.held[voice] = value;
    return value;
  }

  /** Run the chip and add its output to `out` from `start` for `length` samples. */
  render(out: Float32Array, start: number, length: number) {
    const { ring, mask, kernel, taps, ratio, dcKeep } = this;
    let { position, dcIn, dcOut } = this;
    for (let i = 0; i < length; i++) {
      const whole = Math.floor(position);
      while (this.written <= whole) this.advance();
      const row = Math.min(PHASES - 1, Math.floor((position - whole) * PHASES)) * taps;
      const first = whole - taps + 1;
      let sum = 0;
      for (let tap = 0; tap < taps; tap++) sum += ring[(first + tap) & mask] * kernel[row + tap];
      // The coupling capacitor at the audio socket takes the offset of the 6581 away.
      dcOut = sum - dcIn + dcKeep * dcOut;
      dcIn = sum;
      out[start + i] += dcOut * OUTPUT_LEVEL;
      position += ratio;
    }
    // Keep the numbers small: both counters fall back by whole turns of the ring.
    if (position > 0x40000000) {
      const turns = Math.floor(position / ring.length) - 1;
      position -= turns * ring.length;
      this.written -= turns * ring.length;
    }
    this.position = position;
    this.dcIn = dcIn;
    this.dcOut = Math.abs(dcOut) < 1e-20 ? 0 : dcOut;
  }

  /** Forget what sounds: the voices fall silent and the filter and the resampler empty. */
  reset() {
    for (let register = 0; register < 25; register++) this.write(register, 0);
    this.accumulator.fill(0);
    this.shift.fill(NOISE_RESET);
    this.noise.fill(0);
    this.held.fill(0);
    this.envelope.fill(0);
    this.stage.fill(RELEASE);
    this.rateCounter.fill(0);
    this.expCounter.fill(0);
    this.expPeriod.fill(1);
    this.holdZero.fill(1);
    this.low = this.band = this.boardLow = this.dcIn = this.dcOut = 0;
    this.ring.fill(0);
  }

  /** One sample of the filter: four clock cycles of the voices, then the filter and the volume */
  private advance() {
    const {
      accumulator,
      frequency,
      control,
      shift,
      noise,
      rising,
      envelope,
      stage,
      rateCounter,
      ratePeriod,
      expCounter,
      expPeriod,
      holdZero,
      sustain,
      wave,
      envelopeLevel,
    } = this;
    let sum0 = 0;
    let sum1 = 0;
    let sum2 = 0;
    for (let cycle = 0; cycle < DECIMATION; cycle++) {
      for (let voice = 0; voice < 3; voice++) {
        // The oscillator
        if (control[voice] & TEST) {
          rising[voice] = 0;
          if (this.testCycles[voice] > 0 && --this.testCycles[voice] === 0) {
            shift[voice] = 0x7fffff;
            noise[voice] = 0xff0;
          }
        } else {
          const before = accumulator[voice];
          const after = (before + frequency[voice]) & 0xffffff;
          accumulator[voice] = after;
          const raised = ~before & after;
          rising[voice] = raised & 0x800000;
          if (raised & 0x080000) {
            const register = shift[voice];
            const next = ((register << 1) & 0x7fffff) | (((register >> 22) ^ (register >> 17)) & 1);
            shift[voice] = next;
            noise[voice] = noiseBits(next);
          }
        }

        // The envelope
        let counter = rateCounter[voice] + 1;
        if (counter & 0x8000) counter = (counter + 1) & 0x7fff;
        if (counter !== ratePeriod[voice]) {
          rateCounter[voice] = counter;
          continue;
        }
        rateCounter[voice] = 0;
        const now = stage[voice];
        if (now !== ATTACK && ++expCounter[voice] !== expPeriod[voice]) continue;
        expCounter[voice] = 0;
        if (holdZero[voice]) continue;
        let level = envelope[voice];
        if (now === ATTACK) {
          // An attack that starts at the top wraps around to zero, where the envelope freezes
          // until the gate is closed and opened again. The chip does this; the player avoids it.
          level = (level + 1) & 0xff;
          if (level === 0xff) {
            stage[voice] = DECAY_SUSTAIN;
            ratePeriod[voice] = RATE_PERIODS[this.registers[voice * 7 + ATTACK_DECAY] & 15];
          }
        } else if (now === DECAY_SUSTAIN) {
          if (level !== sustain[voice]) level = (level - 1) & 0xff;
        } else {
          level = (level - 1) & 0xff;
        }
        envelope[voice] = level;
        // The fall slows down in steps, which bends its line towards an exponential curve.
        if (level === 0xff) expPeriod[voice] = 1;
        else if (level === 0x5d) expPeriod[voice] = 2;
        else if (level === 0x36) expPeriod[voice] = 4;
        else if (level === 0x1a) expPeriod[voice] = 8;
        else if (level === 0x0e) expPeriod[voice] = 16;
        else if (level === 0x06) expPeriod[voice] = 30;
        else if (level === 0) {
          expPeriod[voice] = 1;
          holdZero[voice] = 1;
        }
      }

      // Hard sync: a voice starts its wave again when its neighbour below completes a turn.
      const sync0 = control[0] & SYNC && rising[2] && !(control[2] & SYNC && rising[1]);
      const sync1 = control[1] & SYNC && rising[0] && !(control[0] & SYNC && rising[2]);
      const sync2 = control[2] & SYNC && rising[1] && !(control[1] & SYNC && rising[0]);
      if (sync0) accumulator[0] = 0;
      if (sync1) accumulator[1] = 0;
      if (sync2) accumulator[2] = 0;

      if (envelope[0]) sum0 += wave[this.waveform(0)] * envelopeLevel[envelope[0]];
      if (envelope[1]) sum1 += wave[this.waveform(1)] * envelopeLevel[envelope[1]];
      if (envelope[2]) sum2 += wave[this.waveform(2)] * envelopeLevel[envelope[2]];
    }

    const { routed, modes } = this;
    let filtered = 0;
    let direct = 0;
    if (routed & 1) filtered += sum0;
    else direct += sum0;
    if (routed & 2) filtered += sum1;
    else direct += sum1;
    if (routed & 4) filtered += sum2;
    else if (!(modes & VOICE3_OFF)) direct += sum2;
    filtered /= DECIMATION;
    direct /= DECIMATION;

    // Two integrators in a loop. Each inverts, so the band-pass output is upside down.
    let { low, band } = this;
    const high = band * this.damping - low - filtered;
    let w1 = this.w0;
    let w2 = w1;
    if (this.bend) {
      w1 = Math.min(1.2, Math.max(this.floor, w1 + this.bend * high));
      w2 = Math.min(1.2, Math.max(this.floor, w2 + this.bend * band));
    }
    band -= w1 * high;
    low -= w2 * band;
    if (this.bend) {
      band /= 1 + Math.abs(band) * (1 / FILTER_HEADROOM) ** 2 * Math.abs(band);
      low /= 1 + Math.abs(low) * (1 / FILTER_HEADROOM) ** 2 * Math.abs(low);
    }
    this.low = Math.abs(low) < 1e-20 ? 0 : low;
    this.band = Math.abs(band) < 1e-20 ? 0 : band;

    let mixed = direct;
    if (modes & LOW_PASS) mixed += low;
    if (modes & BAND_PASS) mixed += band;
    if (modes & HIGH_PASS) mixed += high;
    this.boardLow += this.boardLowStep * (mixed * this.volume - this.boardLow);
    this.ring[this.written++ & this.mask] = this.boardLow;
  }
}

/** The eight bits of the shift register that the noise waveform shows, as its upper output bits */
function noiseBits(shift: number) {
  return (
    ((shift & 0x400000) >> 11) |
    ((shift & 0x100000) >> 10) |
    ((shift & 0x010000) >> 7) |
    ((shift & 0x002000) >> 5) |
    ((shift & 0x000800) >> 4) |
    ((shift & 0x000080) >> 1) |
    ((shift & 0x000010) << 1) |
    ((shift & 0x000004) << 2)
  );
}

/** Every bit of the shift register, with those that the output shows taken from a waveform value */
function noiseMask(value: number) {
  return (
    ~0x5129a94 |
    ((value & 0x800) << 11) |
    ((value & 0x400) << 10) |
    ((value & 0x200) << 7) |
    ((value & 0x100) << 5) |
    ((value & 0x080) << 4) |
    ((value & 0x040) << 1) |
    ((value & 0x020) >> 1) |
    ((value & 0x010) >> 2)
  );
}
