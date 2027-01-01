//! A model of the SID, the sound chip of the Commodore 64, in its two versions: the MOS 6581 and
//! the 8580. It is written for this project from published descriptions of the chip and holds no
//! code or measured tables of another emulator. The chip is addressed as on the machine, through
//! its 25 write registers, and runs one clock cycle at a time.

use aeon_dsp::math::{exp, js_round, pow, sin};
use std::f64::consts::PI;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

/// Clock cycles a second of a PAL machine
pub const PAL_CLOCK: f64 = 985_248.0;
/// Clock cycles between two calls of a music routine on a PAL machine: 312 lines of 63 cycles
pub const PAL_FRAME: f64 = 19_656.0;

#[derive(Clone, Copy, PartialEq)]
pub enum Model {
    Mos6581,
    Mos8580,
}

// Registers, as offsets from $D400. A voice has seven, and voice n starts at 7 * n.
pub const FREQ_LO: usize = 0;
pub const FREQ_HI: usize = 1;
pub const PW_LO: usize = 2;
pub const PW_HI: usize = 3;
pub const CONTROL: usize = 4;
pub const ATTACK_DECAY: usize = 5;
pub const SUSTAIN_RELEASE: usize = 6;
pub const CUTOFF_LO: usize = 21;
pub const CUTOFF_HI: usize = 22;
pub const RES_FILT: usize = 23;
pub const MODE_VOL: usize = 24;
const REGISTERS: usize = 25;

// Bits of a control register
pub const GATE: u8 = 0x01;
pub const SYNC: u8 = 0x02;
pub const RING: u8 = 0x04;
pub const TEST: u8 = 0x08;

// Bits of the mode and volume register
const LOW_PASS: u8 = 0x10;
const BAND_PASS: u8 = 0x20;
const HIGH_PASS: u8 = 0x40;
const VOICE3_OFF: u8 = 0x80;

/// Clock cycles between two steps of the envelope for each of the 16 rates. An attack takes 255
/// steps, which gives the 2 ms to 8 s of the data sheet.
const RATE_PERIODS: [u32; 16] = [
    9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251,
];

/// Clock cycles in one sample of the filter. The oscillators and envelopes run every cycle.
const DECIMATION: usize = 4;
const INNER_RATE: f64 = PAL_CLOCK / DECIMATION as f64;
/// The shift register of the noise after a reset
const NOISE_RESET: u32 = 0x7f_fff8;
/// One voice at full level is ±1 before this.
const OUTPUT_LEVEL: f64 = 0.3;

/*
 * The cutoff of the 6581 rises slowly at the bottom of its register, steeply in the middle and
 * flattens at the top, and no two chips agree on the numbers. This is one plausible chip.
 */
const CUTOFF_6581_LOW: f64 = 220.0;
const CUTOFF_6581_HIGH: f64 = 17_000.0;
const CUTOFF_6581_CENTRE: f64 = 0.39;
const CUTOFF_6581_SLOPE: f64 = 14.0;
/// The 8580 is close to a straight line.
const CUTOFF_8580_LOW: f64 = 30.0;
const CUTOFF_8580_HIGH: f64 = 12_500.0;
/// How far the signal moves the cutoff of the 6581, in hertz for a voice at full level. Its
/// resistors are transistors whose resistance depends on the voltage across them, so a loud
/// signal opens the filter on one half of the wave and closes it on the other.
const BEND_HZ: f64 = 500.0;
/// Where the amplifiers of the 6581 filter start to flatten the wave
const FILTER_HEADROOM: f64 = 3.2;
/// The RC filters between the chip and the audio socket of the machine
const BOARD_LOW_PASS_HZ: f64 = 16_000.0;
const BOARD_HIGH_PASS_HZ: f64 = 16.0;

/// Sub-sample positions of the resampling kernel
const PHASES: usize = 128;
const STOP_BAND_DECIBELS: f64 = 72.0;

fn parallel(a: f64, b: f64) -> f64 {
    if a == f64::INFINITY {
        b
    } else if b == f64::INFINITY {
        a
    } else {
        (a * b) / (a + b)
    }
}

/// The output of a resistor-ladder converter for every input, from 0 to 1. `leg` is the
/// resistance of a leg over that of a rung. A leg of 2 with a terminating resistor is the ideal
/// converter; the 6581 has legs near 2.2 and no terminator, which makes its steps uneven.
fn ladder(bits: usize, model: Model) -> Vec<f64> {
    let old = model == Model::Mos6581;
    let leg = if old { 2.2 } else { 2.0 };
    // What each node sees towards the lowest bit and towards the output, its own leg left out
    let mut below = vec![if old { f64::INFINITY } else { leg }; bits];
    let mut above = vec![f64::INFINITY; bits];
    for i in 1..bits {
        below[i] = 1.0 + parallel(leg, below[i - 1]);
    }
    for i in (0..bits - 1).rev() {
        above[i] = 1.0 + parallel(leg, above[i + 1]);
    }
    let mut table = vec![0.0; 1];
    for i in 0..bits {
        let rest = parallel(below[i], above[i]);
        let mut volts = if rest == f64::INFINITY {
            1.0
        } else {
            rest / (leg + rest)
        };
        for &above in &above[i + 1..] {
            let load = parallel(leg, above);
            volts *= load / (1.0 + load);
        }
        // The values with this bit as their highest
        for value in 0..1 << i {
            table.push(table[value] + volts);
        }
    }
    let full = table[table.len() - 1];
    for level in &mut table {
        *level /= full;
    }
    table
}

struct Tables {
    /// The level of a 12-bit waveform value around the value that gives no output
    wave: Vec<f64>,
    /// The level of the envelope, from 0 to 1
    envelope: Vec<f64>,
    /// Hertz of the filter for each of the 2048 cutoff values
    cutoff: Vec<f64>,
}

impl Tables {
    fn of(model: Model) -> &'static Self {
        static TABLES: [OnceLock<Tables>; 2] = [const { OnceLock::new() }; 2];
        TABLES[model as usize].get_or_init(|| Self::new(model))
    }

    fn new(model: Model) -> Self {
        let mut wave = ladder(12, model);
        // The waveform value that gives no output: the 6581 sits well below the middle.
        let zero = wave[match model {
            Model::Mos6581 => 0x380,
            Model::Mos8580 => 0x800,
        }];
        for level in &mut wave {
            *level = (*level - zero) * 2.0;
        }
        let mut cutoff = ladder(11, model);
        for level in &mut cutoff {
            let position = *level;
            *level = match model {
                Model::Mos6581 => {
                    let curve = 1.0
                        / (1.0 + exp(-CUTOFF_6581_SLOPE * (position - CUTOFF_6581_CENTRE)))
                        - 1.0 / (1.0 + exp(CUTOFF_6581_SLOPE * CUTOFF_6581_CENTRE));
                    CUTOFF_6581_LOW * pow(CUTOFF_6581_HIGH / CUTOFF_6581_LOW, curve)
                }
                Model::Mos8580 => CUTOFF_8580_LOW + (CUTOFF_8580_HIGH - CUTOFF_8580_LOW) * position,
            };
        }
        Self {
            wave,
            envelope: ladder(8, model),
            cutoff,
        }
    }
}

/// The frequency register for a pitch in hertz, limited to its 16 bits
pub fn frequency_register(hertz: f64) -> u32 {
    js_round((hertz * 16_777_216.0) / PAL_CLOCK).clamp(0.0, 65_535.0) as u32
}

/// Where two or more waveforms are selected, the chip does not add them: their output bits are
/// tied together, and a bit that is low pulls its neighbours down. The result is thinner and
/// quieter than the logical AND, on the 6581 much more so: little is left but a peak where the
/// waves are near their top. Each pass here clears every bit that has a low neighbour. The passes
/// for triangle + saw, pulse + triangle, pulse + saw and all three are an estimate of that
/// behaviour, not a measurement of a chip.
const PULL_PASSES: [[u32; 4]; 2] = [[3, 1, 3, 4], [1, 1, 1, 1]];

fn pull(mut value: u32, passes: u32) -> u32 {
    for _ in 0..passes {
        value &= ((value >> 1) | 0x800) & ((value << 1) | 1);
    }
    value
}

fn bessel(value: f64) -> f64 {
    let mut sum = 1.0;
    let mut term = 1.0;
    for k in 1..40 {
        let part = value / (2.0 * f64::from(k));
        term *= part * part;
        sum += term;
    }
    sum
}

/// The low-pass that takes the signal of the chip to an output rate, by sub-sample position
struct Kernel {
    rate: f64,
    taps: usize,
    values: Vec<f64>,
}

impl Kernel {
    fn new(rate: f64) -> Self {
        // The pass band ends below the highest pitch of the output and the stop band starts as
        // far above half the output rate, so what folds back lands above the pass band.
        let pass = (0.42 * rate).min(20_000.0);
        let stop = rate - pass;
        let width = (stop - pass) / INNER_RATE;
        let beta = 0.1102 * (STOP_BAND_DECIBELS - 8.7);
        let taps = 2.0 * ((STOP_BAND_DECIBELS - 7.95) / (14.36 * width) / 2.0).ceil();
        let centre = (pass + stop) / 2.0 / INNER_RATE;
        let full = bessel(beta);
        let count = taps as usize;
        let mut values = vec![0.0; PHASES * count];
        for (phase, row) in values.chunks_exact_mut(count).enumerate() {
            let mut sum = 0.0;
            for (tap, out) in row.iter_mut().enumerate() {
                let distance = tap as f64 - taps + 1.0 - phase as f64 / PHASES as f64 + taps / 2.0;
                let angle = 2.0 * PI * centre * distance;
                let x = distance / (taps / 2.0);
                // A Kaiser window
                let window = if x.abs() >= 1.0 {
                    0.0
                } else {
                    bessel(beta * (1.0 - x * x).sqrt()) / full
                };
                let value = if angle == 0.0 {
                    1.0
                } else {
                    sin(angle) / angle
                } * window;
                // The version in TypeScript keeps these in single precision.
                *out = f64::from(value as f32);
                sum += value;
            }
            for out in row {
                *out = f64::from((*out / sum) as f32);
            }
        }
        Self {
            rate,
            taps: count,
            values,
        }
    }

    /// The kernel of a rate. It takes milliseconds to compute, so it is kept.
    fn of(rate: f64) -> Arc<Self> {
        static KERNELS: Mutex<Vec<Arc<Kernel>>> = Mutex::new(Vec::new());
        let mut kernels = KERNELS.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(kernel) = kernels.iter().find(|kernel| kernel.rate == rate) {
            return Arc::clone(kernel);
        }
        let kernel = Arc::new(Self::new(rate));
        kernels.push(Arc::clone(&kernel));
        kernel
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Attack,
    DecaySustain,
    Release,
}

struct Voice {
    accumulator: u32,
    frequency: u32,
    pulse_width: u32,
    control: u8,
    shift: u32,
    noise: u32,
    held: u32,
    test_cycles: u32,
    /// The top bit of the accumulator rose in this cycle
    rising: bool,
    envelope: u8,
    stage: Stage,
    rate_counter: u32,
    rate_period: u32,
    exp_counter: u32,
    exp_period: u32,
    hold_zero: bool,
    sustain: u8,
    /// The period of the decay, for the end of the attack
    decay_period: u32,
}

impl Voice {
    fn new() -> Self {
        Self {
            accumulator: 0,
            frequency: 0,
            pulse_width: 0,
            control: 0,
            shift: NOISE_RESET,
            noise: 0,
            held: 0,
            test_cycles: 0,
            rising: false,
            envelope: 0,
            stage: Stage::Release,
            rate_counter: 0,
            rate_period: RATE_PERIODS[0],
            exp_counter: 0,
            exp_period: 1,
            hold_zero: true,
            sustain: 0,
            decay_period: RATE_PERIODS[0],
        }
    }

    #[inline]
    fn has(&self, bit: u8) -> bool {
        self.control & bit != 0
    }

    /// One clock cycle
    #[inline]
    fn cycle(&mut self) {
        // The oscillator
        if self.has(TEST) {
            self.rising = false;
            if self.test_cycles > 0 {
                self.test_cycles -= 1;
                if self.test_cycles == 0 {
                    self.shift = 0x7f_ffff;
                    self.noise = 0xff0;
                }
            }
        } else {
            let before = self.accumulator;
            let after = (before + self.frequency) & 0xff_ffff;
            self.accumulator = after;
            let raised = !before & after;
            self.rising = raised & 0x80_0000 != 0;
            if raised & 0x08_0000 != 0 {
                let register = self.shift;
                self.shift =
                    ((register << 1) & 0x7f_ffff) | (((register >> 22) ^ (register >> 17)) & 1);
                self.noise = noise_bits(self.shift);
            }
        }

        // The envelope
        let mut counter = self.rate_counter + 1;
        if counter & 0x8000 != 0 {
            counter = (counter + 1) & 0x7fff;
        }
        if counter != self.rate_period {
            self.rate_counter = counter;
            return;
        }
        self.rate_counter = 0;
        self.step();
    }

    /// A step of the envelope
    fn step(&mut self) {
        if self.stage != Stage::Attack {
            self.exp_counter += 1;
            if self.exp_counter != self.exp_period {
                return;
            }
        }
        self.exp_counter = 0;
        if self.hold_zero {
            return;
        }
        match self.stage {
            Stage::Attack => {
                // An attack that starts at the top wraps around to zero, where the envelope
                // freezes until the gate is closed and opened again. The chip does this; the
                // player avoids it.
                self.envelope = self.envelope.wrapping_add(1);
                if self.envelope == 0xff {
                    self.stage = Stage::DecaySustain;
                    self.rate_period = self.decay_period;
                }
            }
            Stage::DecaySustain => {
                if self.envelope != self.sustain {
                    self.envelope = self.envelope.wrapping_sub(1);
                }
            }
            Stage::Release => self.envelope = self.envelope.wrapping_sub(1),
        }
        // The fall slows down in steps, which bends its line towards an exponential curve.
        match self.envelope {
            0xff => self.exp_period = 1,
            0x5d => self.exp_period = 2,
            0x36 => self.exp_period = 4,
            0x1a => self.exp_period = 8,
            0x0e => self.exp_period = 16,
            0x06 => self.exp_period = 30,
            0 => {
                self.exp_period = 1;
                self.hold_zero = true;
            }
            _ => {}
        }
    }
}

pub struct SidChip {
    model: Model,
    tables: &'static Tables,
    registers: [u8; REGISTERS],
    voices: [Voice; 3],

    // The filter and what follows it
    routed: u8,
    modes: u8,
    volume: f64,
    w0: f64,
    damping: f64,
    bend: f64,
    floor: f64,
    low: f64,
    band: f64,
    board_low: f64,
    board_low_step: f64,
    dc_in: f64,
    dc_out: f64,
    dc_keep: f64,

    // The resampler
    kernel: Arc<Kernel>,
    /// Every sample is here twice, a turn apart, so that the newest lie in one piece.
    ring: Box<[f64]>,
    written: usize,
    position: f64,
    ratio: f64,
}

impl SidChip {
    /// Compute what all chips share.
    pub fn prepare() {
        Tables::of(Model::Mos6581);
        Tables::of(Model::Mos8580);
    }

    pub fn new(rate: f64) -> Self {
        let model = Model::Mos6581;
        let kernel = Kernel::of(rate);
        let ratio = INNER_RATE / rate;
        let size = (kernel.taps + 2 * ratio.ceil() as usize + 8)
            .next_power_of_two()
            .max(64);
        let mut chip = Self {
            model,
            tables: Tables::of(model),
            registers: [0; REGISTERS],
            voices: std::array::from_fn(|_| Voice::new()),
            routed: 0,
            modes: 0,
            volume: 0.0,
            w0: 0.0,
            damping: 1.0,
            bend: 0.0,
            floor: 0.0,
            low: 0.0,
            band: 0.0,
            board_low: 0.0,
            board_low_step: 1.0 - exp((-2.0 * PI * BOARD_LOW_PASS_HZ) / INNER_RATE),
            dc_in: 0.0,
            dc_out: 0.0,
            dc_keep: exp((-2.0 * PI * BOARD_HIGH_PASS_HZ) / rate),
            ring: vec![0.0; 2 * size].into_boxed_slice(),
            written: 0,
            position: kernel.taps as f64,
            kernel,
            ratio,
        };
        chip.tune();
        chip
    }

    /// Swap the chip. The registers and the state of the voices stay.
    pub fn set_model(&mut self, model: Model) {
        if model != self.model {
            self.model = model;
            self.tables = Tables::of(model);
            self.tune();
        }
    }

    /// Write a register, from 0 to 24
    pub fn write(&mut self, register: usize, value: u8) {
        let before = self.registers[register];
        self.registers[register] = value;
        let registers = &self.registers;
        if register >= CUTOFF_LO {
            self.routed = registers[RES_FILT] & 7;
            self.modes = registers[MODE_VOL] & 0xf0;
            self.volume = f64::from(registers[MODE_VOL] & 15) / 15.0;
            self.tune();
            return;
        }
        let index = register / 7;
        let base = index * 7;
        let of = |offset: usize| u32::from(registers[base + offset]);
        let voice = &mut self.voices[index];
        match register - base {
            FREQ_LO | FREQ_HI => voice.frequency = of(FREQ_LO) | (of(FREQ_HI) << 8),
            PW_LO | PW_HI => voice.pulse_width = of(PW_LO) | ((of(PW_HI) & 15) << 8),
            CONTROL => self.set_control(index, before, value),
            _ => {
                voice.sustain = (registers[base + SUSTAIN_RELEASE] >> 4) * 17;
                self.set_rate(index);
            }
        }
    }

    /// The envelope of a voice, from 0 to 255
    pub fn envelope_of(&self, voice: usize) -> u8 {
        self.voices[voice].envelope
    }

    /// Whether the gate of a voice is open
    pub fn gated(&self, voice: usize) -> bool {
        self.voices[voice].has(GATE)
    }

    /// Whether every envelope has run out, so the chip gives nothing but silence
    pub fn quiet(&self) -> bool {
        self.voices
            .iter()
            .all(|voice| voice.envelope == 0 && !voice.has(GATE))
    }

    fn set_control(&mut self, index: usize, before: u8, value: u8) {
        let voice = &mut self.voices[index];
        voice.control = value;
        if value & TEST != 0 && before & TEST == 0 {
            voice.accumulator = 0;
            // Cycles until the shift register of the noise fills with ones
            voice.test_cycles = match self.model {
                Model::Mos6581 => 0x8000,
                Model::Mos8580 => 0x95_0000,
            };
        } else if before & TEST != 0 && value & TEST == 0 {
            // Releasing the test bit clocks the shift register once.
            voice.shift = ((voice.shift << 1) & 0x7f_ffff) | (!(voice.shift >> 17) & 1);
            voice.noise = noise_bits(voice.shift);
        }
        if value & GATE != 0 && before & GATE == 0 {
            voice.stage = Stage::Attack;
            voice.hold_zero = false;
        } else if value & GATE == 0 && before & GATE != 0 {
            voice.stage = Stage::Release;
        }
        self.set_rate(index);
    }

    /// The rate counter runs on while the rate changes. A new period below the counter is reached
    /// only after the counter has wrapped around its 15 bits, about 33 ms later: the late attack
    /// that C-64 musicians avoid with a hard restart.
    fn set_rate(&mut self, index: usize) {
        let attack_decay = self.registers[index * 7 + ATTACK_DECAY];
        let release = self.registers[index * 7 + SUSTAIN_RELEASE] & 15;
        let voice = &mut self.voices[index];
        voice.decay_period = RATE_PERIODS[usize::from(attack_decay & 15)];
        voice.rate_period = match voice.stage {
            Stage::Attack => RATE_PERIODS[usize::from(attack_decay >> 4)],
            Stage::DecaySustain => voice.decay_period,
            Stage::Release => RATE_PERIODS[usize::from(release)],
        };
    }

    /// The filter coefficients for the registers as they stand
    fn tune(&mut self) {
        let value = usize::from(self.registers[CUTOFF_LO] & 7)
            | (usize::from(self.registers[CUTOFF_HI]) << 3);
        let cutoff = &self.tables.cutoff;
        let hertz = cutoff[value].min(INNER_RATE / 8.0);
        self.w0 = 2.0 * sin((PI * hertz) / INNER_RATE);
        let resonance = f64::from(self.registers[RES_FILT] >> 4);
        // The 6581 never comes near to ringing on its own; the 8580 peaks about twice as high.
        let (q, bend) = match self.model {
            Model::Mos6581 => (0.707 + resonance / 15.0, (2.0 * PI * BEND_HZ) / INNER_RATE),
            Model::Mos8580 => (0.707 * pow(2.0, resonance / 8.0), 0.0),
        };
        self.damping = 1.0 / q;
        self.bend = bend;
        // A fixed resistor beside each transistor keeps the cutoff from falling below its lowest
        // value.
        self.floor = 2.0 * sin((PI * cutoff[0]) / INNER_RATE);
    }

    /// The 12-bit output of the waveform selector of a voice
    #[inline]
    fn waveform(&mut self, index: usize) -> u32 {
        let neighbour = self.voices[(index + 2) % 3].accumulator;
        let passes = &PULL_PASSES[self.model as usize];
        let voice = &mut self.voices[index];
        let selected = voice.control >> 4;
        if selected == 0 {
            return voice.held;
        }
        let accumulator = voice.accumulator;
        let mut value = 0xfff;
        let mut ramps = 0;
        if selected & 1 != 0 {
            let source = if voice.has(RING) {
                accumulator ^ neighbour
            } else {
                accumulator
            };
            let folded = if source & 0x80_0000 != 0 {
                !accumulator
            } else {
                accumulator
            };
            value = (folded >> 11) & 0xfff;
            ramps = 1;
        }
        if selected & 2 != 0 {
            value &= accumulator >> 12;
            ramps += 2;
        }
        if selected & 4 != 0 {
            if !voice.has(TEST) && accumulator >> 12 < voice.pulse_width {
                value = 0;
            } else if ramps > 0 {
                value = pull(value, passes[ramps]);
            }
        } else if ramps == 3 {
            value = pull(value, passes[0]);
        }
        if selected & 8 != 0 {
            value &= voice.noise;
            if selected > 8 {
                // The other waveforms pull the noise bits low, and the shift register keeps what
                // it sees, so noise in a combination soon falls silent until the test bit resets
                // it.
                voice.shift &= noise_mask(value);
                voice.noise = noise_bits(voice.shift);
            }
        }
        voice.held = value;
        value
    }

    /// Render the output of the chip.
    pub fn render(&mut self, out: &mut [f32]) {
        let taps = self.kernel.taps;
        let size = self.ring.len() / 2;
        for out in out {
            let floor = self.position.floor();
            let whole = floor as usize;
            while self.written <= whole {
                self.advance();
            }
            let phase = ((self.position - floor) * PHASES as f64) as usize;
            let row = phase.min(PHASES - 1) * taps;
            let first = (whole + 1 - taps) & (size - 1);
            let mut sum = 0.0;
            for (x, weight) in self.ring[first..first + taps]
                .iter()
                .zip(&self.kernel.values[row..row + taps])
            {
                sum += x * weight;
            }
            // The coupling capacitor at the audio socket takes the offset of the 6581 away.
            self.dc_out = sum - self.dc_in + self.dc_keep * self.dc_out;
            self.dc_in = sum;
            *out = (self.dc_out * OUTPUT_LEVEL) as f32;
            self.position += self.ratio;
        }
        // Keep the numbers small: both counters fall back by whole turns of the ring.
        if self.position > 1_073_741_824.0 {
            let back = (self.position as usize / size - 1) * size;
            self.position -= back as f64;
            self.written -= back;
        }
        if self.dc_out.abs() < 1e-20 {
            self.dc_out = 0.0;
        }
    }

    /// Forget what sounds: the voices fall silent and the filter and the resampler empty.
    pub fn reset(&mut self) {
        for register in 0..REGISTERS {
            self.write(register, 0);
        }
        for voice in &mut self.voices {
            *voice = Voice {
                test_cycles: voice.test_cycles,
                ..Voice::new()
            };
        }
        self.low = 0.0;
        self.band = 0.0;
        self.board_low = 0.0;
        self.dc_in = 0.0;
        self.dc_out = 0.0;
        self.ring.fill(0.0);
    }

    /// One sample of the filter: four clock cycles of the voices, then the filter and the volume
    fn advance(&mut self) {
        let Tables { wave, envelope, .. } = self.tables;
        let mut sums = [0.0; 3];
        for _ in 0..DECIMATION {
            for voice in &mut self.voices {
                voice.cycle();
            }

            // Hard sync: a voice starts its wave again when its neighbour below completes a turn.
            let [a, b, c] = &self.voices;
            let rose = [a.rising, b.rising, c.rising];
            if rose != [false; 3] {
                let synced = [a.has(SYNC), b.has(SYNC), c.has(SYNC)];
                for (i, voice) in self.voices.iter_mut().enumerate() {
                    let (below, lowest) = ((i + 2) % 3, (i + 1) % 3);
                    if synced[i] && rose[below] && !(synced[below] && rose[lowest]) {
                        voice.accumulator = 0;
                    }
                }
            }

            for (i, sum) in sums.iter_mut().enumerate() {
                let level = self.voices[i].envelope;
                if level != 0 {
                    *sum += wave[self.waveform(i) as usize] * envelope[usize::from(level)];
                }
            }
        }

        let Self { routed, modes, .. } = *self;
        let mut filtered = 0.0;
        let mut direct = 0.0;
        for (i, sum) in sums.iter().enumerate() {
            if routed & (1 << i) != 0 {
                filtered += sum;
            } else if i < 2 || modes & VOICE3_OFF == 0 {
                direct += sum;
            }
        }
        filtered /= DECIMATION as f64;
        direct /= DECIMATION as f64;

        // Two integrators in a loop. Each inverts, so the band-pass output is upside down.
        let (mut low, mut band) = (self.low, self.band);
        let high = band * self.damping - low - filtered;
        let (mut w1, mut w2) = (self.w0, self.w0);
        if self.bend != 0.0 {
            w1 = (w1 + self.bend * high).max(self.floor).min(1.2);
            w2 = (w2 + self.bend * band).max(self.floor).min(1.2);
        }
        band -= w1 * high;
        low -= w2 * band;
        if self.bend != 0.0 {
            let flatten = |x: f64| {
                let knee = 1.0 / FILTER_HEADROOM;
                x / (1.0 + x.abs() * (knee * knee) * x.abs())
            };
            band = flatten(band);
            low = flatten(low);
        }
        self.low = if low.abs() < 1e-20 { 0.0 } else { low };
        self.band = if band.abs() < 1e-20 { 0.0 } else { band };

        let mut mixed = direct;
        if modes & LOW_PASS != 0 {
            mixed += low;
        }
        if modes & BAND_PASS != 0 {
            mixed += band;
        }
        if modes & HIGH_PASS != 0 {
            mixed += high;
        }
        self.board_low += self.board_low_step * (mixed * self.volume - self.board_low);
        let size = self.ring.len() / 2;
        let at = self.written & (size - 1);
        // The version in TypeScript keeps these in single precision.
        let sample = f64::from(self.board_low as f32);
        self.ring[at] = sample;
        self.ring[at + size] = sample;
        self.written += 1;
    }
}

/// The eight bits of the shift register that the noise waveform shows, as its upper output bits
fn noise_bits(shift: u32) -> u32 {
    ((shift & 0x40_0000) >> 11)
        | ((shift & 0x10_0000) >> 10)
        | ((shift & 0x01_0000) >> 7)
        | ((shift & 0x00_2000) >> 5)
        | ((shift & 0x00_0800) >> 4)
        | ((shift & 0x00_0080) >> 1)
        | ((shift & 0x00_0010) << 1)
        | ((shift & 0x00_0004) << 2)
}

/// Every bit of the shift register, with those that the output shows taken from a waveform value
fn noise_mask(value: u32) -> u32 {
    !0x512_9a94
        | ((value & 0x800) << 11)
        | ((value & 0x400) << 10)
        | ((value & 0x200) << 7)
        | ((value & 0x100) << 5)
        | ((value & 0x080) << 4)
        | ((value & 0x040) << 1)
        | ((value & 0x020) >> 1)
        | ((value & 0x010) >> 2)
}
