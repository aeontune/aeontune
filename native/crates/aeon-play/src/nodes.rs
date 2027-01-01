//! What the web version takes from the browser: filters, a delay, an overdriven curve, the panner
//! and a triangle wave. `tests/nodes.rs` compares each with what Chromium does.

use crate::block::{BLOCK, Block};
use aeon_dsp::math::{cos, log2, pow, sin, tanh};
use std::f64::consts::{FRAC_PI_2, PI, SQRT_2, TAU};
use std::sync::OnceLock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    LowPass,
    HighPass,
    Peaking,
    LowShelf,
    HighShelf,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Coefficients {
    b: [f64; 3],
    a: [f64; 2],
}

impl Coefficients {
    /// The formulas of the Web Audio API
    /// @param amount What `amount` gives for the resonance or the gain
    fn new(shape: Shape, hz: f64, q: f64, amount: f64, rate: f64) -> Self {
        let angle = TAU * hz / rate;
        let (sine, cosine) = (sin(angle), cos(angle));
        let (b, a) = match shape {
            Shape::LowPass | Shape::HighPass => {
                let alpha = sine / (2.0 * amount);
                let sign = if shape == Shape::LowPass { -1.0 } else { 1.0 };
                let edge = (1.0 + sign * cosine) / 2.0;
                (
                    [edge, -sign * 2.0 * edge, edge],
                    [1.0 + alpha, -2.0 * cosine, 1.0 - alpha],
                )
            }
            Shape::Peaking => {
                let alpha = sine / (2.0 * q);
                (
                    [1.0 + alpha * amount, -2.0 * cosine, 1.0 - alpha * amount],
                    [1.0 + alpha / amount, -2.0 * cosine, 1.0 - alpha / amount],
                )
            }
            Shape::LowShelf | Shape::HighShelf => {
                let slope = amount.sqrt() * sine * SQRT_2;
                let side = if shape == Shape::LowShelf { 1.0 } else { -1.0 };
                let (more, less) = (amount + 1.0, side * (amount - 1.0));
                (
                    [
                        amount * (more - less * cosine + slope),
                        side * 2.0 * amount * ((amount - 1.0) - side * more * cosine),
                        amount * (more - less * cosine - slope),
                    ],
                    [
                        more + less * cosine + slope,
                        -side * 2.0 * ((amount - 1.0) + side * more * cosine),
                        more + less * cosine - slope,
                    ],
                )
            }
        };
        Self {
            b: b.map(|x| x / a[0]),
            a: [a[1] / a[0], a[2] / a[0]],
        }
    }
}

/// The resonance of a pass filter, which is in decibels, or the gain of the others as an amplitude
fn amount(shape: Shape, q: f64, gain_db: f64) -> f64 {
    match shape {
        Shape::LowPass | Shape::HighPass => pow(10.0, q / 20.0),
        _ => pow(10.0, gain_db / 40.0),
    }
}

/// A filter of the second order for two channels
#[derive(Clone, Debug)]
pub struct Biquad {
    shape: Shape,
    rate: f64,
    /// What the coefficients were worked out for
    tuned: [f64; 3],
    /// What `amount` gave for that. It is slow, and a filter that sweeps seldom changes it.
    amount: f64,
    coefficients: Coefficients,
    /// Two inputs and two outputs before, for each side
    memory: [[f64; 4]; 2],
}

impl Biquad {
    pub fn new(shape: Shape, rate: f64) -> Self {
        Self {
            shape,
            rate,
            tuned: [f64::NAN; 3],
            amount: 1.0,
            coefficients: Coefficients::default(),
            memory: [[0.0; 4]; 2],
        }
    }

    pub fn set_shape(&mut self, shape: Shape) {
        if shape != self.shape {
            self.shape = shape;
            self.tuned = [f64::NAN; 3];
        }
    }

    #[inline]
    pub fn tune(&mut self, hz: f64, q: f64, gain_db: f64) {
        let wanted = [hz, q, gain_db];
        if wanted != self.tuned {
            if [q, gain_db] != self.tuned[1..] {
                self.amount = amount(self.shape, q, gain_db);
            }
            self.tuned = wanted;
            self.coefficients = Coefficients::new(self.shape, hz, q, self.amount, self.rate);
        }
    }

    #[inline]
    pub fn next(&mut self, side: usize, x: f32) -> f32 {
        let Coefficients { b, a } = &self.coefficients;
        let [x1, x2, y1, y2] = self.memory[side];
        let x = f64::from(x);
        let y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
        let y = aeon_dsp::math::flush(y);
        self.memory[side] = [x, x1, y, y1];
        y as f32
    }

    pub fn reset(&mut self) {
        self.memory = [[0.0; 4]; 2];
    }
}

/// Frames that the feedback of a delay comes back later than the delay itself, because the browser
/// hears a loop one block late
pub const LOOP_LATENCY: usize = BLOCK;

/// A ring of samples that is read between two of them
#[derive(Clone, Debug)]
pub struct DelayLine {
    memory: Vec<[f32; 2]>,
    at: usize,
}

impl DelayLine {
    /// @param longest Frames of the longest delay
    pub fn new(longest: f64) -> Self {
        let blocks = longest as usize / BLOCK + 2;
        Self {
            memory: vec![[0.0; 2]; blocks * BLOCK],
            at: 0,
        }
    }

    /// The frame that was written so many frames before the next one. The browser counts the place
    /// in 32 bits, so a long delay is heard up to 1/128 of a frame off, and here too.
    #[inline]
    pub fn read(&self, frames: f64) -> [f32; 2] {
        let length = self.memory.len();
        let place = ((self.at + length) as f64 - frames) as f32;
        let whole = place as usize;
        let share = place - whole as f32;
        let first = self.memory[whole % length];
        if share == 0.0 {
            return first;
        }
        let second = self.memory[(whole + 1) % length];
        [0, 1].map(|side| first[side] + (second[side] - first[side]) * share)
    }

    #[inline]
    pub fn write(&mut self, frame: [f32; 2]) {
        self.memory[self.at] = frame;
        self.at += 1;
        if self.at == self.memory.len() {
            self.at = 0;
        }
    }

    pub fn reset(&mut self) {
        self.memory.fill([0.0; 2]);
    }
}

const UP: usize = 128;
const DOWN: usize = 256;
/// Points of the curve of the overdrive, from -1 to 1
const CURVE: usize = 1025;

struct DriveTables {
    /// The samples between the samples at twice the rate
    up: [f32; UP],
    /// The odd taps of the filter back to the rate. The even ones are zero, and the middle a half.
    down: [f32; DOWN / 2],
    curve: [f32; CURVE],
}

fn drive_tables() -> &'static DriveTables {
    static TABLES: OnceLock<Box<DriveTables>> = OnceLock::new();
    TABLES.get_or_init(|| {
        let window = |x: f64| 0.42 - 0.5 * cos(TAU * x) + 0.08 * cos(2.0 * TAU * x);
        let sinc = |x: f64| if x == 0.0 { 1.0 } else { sin(x) / x };
        Box::new(DriveTables {
            up: std::array::from_fn(|tap| {
                let place = tap as f64 + 0.5;
                let sinc = sinc(PI * (place - UP as f64 / 2.0));
                (sinc * window(place / UP as f64)) as f32
            }),
            down: std::array::from_fn(|index| {
                let tap = (2 * index + 1) as f64;
                let sinc = sinc(FRAC_PI_2 * (tap - DOWN as f64 / 2.0));
                (0.5 * sinc * window(tap / DOWN as f64)) as f32
            }),
            curve: std::array::from_fn(|index| tanh((index as f64 / 512.0 - 1.0) * 2.0) as f32),
        })
    })
}

/// A curve that bends one channel at twice the rate, as the wave shaper of the browser does. It is
/// late by 128 frames.
#[derive(Clone)]
pub struct Overdrive {
    tables: &'static DriveTables,
    /// Every sample is written twice, so that the newest ones lie in a row.
    input: [f32; 2 * UP],
    /// The bent samples at the places of the samples, and those between them
    even: [f32; 2 * UP],
    odd: [f32; 2 * UP],
    at: usize,
}

impl Default for Overdrive {
    fn default() -> Self {
        Self {
            tables: drive_tables(),
            input: [0.0; 2 * UP],
            even: [0.0; 2 * UP],
            odd: [0.0; 2 * UP],
            at: 0,
        }
    }
}

impl Overdrive {
    #[inline]
    fn bend(&self, x: f32) -> f32 {
        let place = (x + 1.0) * 0.5 * (CURVE - 1) as f32;
        let curve = &self.tables.curve;
        if place <= 0.0 {
            return curve[0];
        }
        if place >= (CURVE - 1) as f32 {
            return curve[CURVE - 1];
        }
        let index = place as usize;
        let share = place - index as f32;
        (1.0 - share) * curve[index] + share * curve[index + 1]
    }

    #[inline]
    pub fn next(&mut self, x: f32) -> f32 {
        fn put(line: &mut [f32; 2 * UP], at: usize, x: f32) {
            line[at] = x;
            line[at + UP] = x;
        }
        /// The taps against the samples from the newest one back
        #[inline]
        fn filter(taps: &[f32; UP], line: &[f32; 2 * UP], at: usize) -> f32 {
            let samples = &line[at + 1..at + 1 + UP];
            // Eight sums side by side, which the compiler turns into vectors
            let mut sums = [0.0_f32; 8];
            for (taps, samples) in taps
                .as_chunks::<8>()
                .0
                .iter()
                .zip(samples.as_rchunks::<8>().1.iter().rev())
            {
                for lane in 0..8 {
                    sums[lane] += taps[lane] * samples[7 - lane];
                }
            }
            sums.iter().sum()
        }
        let at = self.at;
        put(&mut self.input, at, x);
        let even = self.input[at + UP - UP / 2];
        let odd = filter(&self.tables.up, &self.input, at);
        let (even, odd) = (self.bend(even), self.bend(odd));
        put(&mut self.even, at, even);
        // The sample between two belongs to the frame behind it.
        let y =
            0.5 * self.even[at + UP - UP / 2] + filter(&self.tables.down, &self.odd, self.last());
        put(&mut self.odd, at, odd);
        self.at = (at + 1) % UP;
        y
    }

    #[inline]
    fn last(&self) -> usize {
        (self.at + UP - 1) % UP
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

/// Place a signal between the sides at equal power. The pan goes from -1 to 1 for each frame.
pub fn pan(block: &mut Block, pans: &[f64; BLOCK]) {
    let mono = block.mono;
    let mut last = f64::NAN;
    let (mut near, mut far) = (0.0_f32, 0.0_f32);
    block.each(|index, left, right| {
        let pan = pans[index].clamp(-1.0, 1.0);
        if pan != last {
            last = pan;
            let angle = FRAC_PI_2
                * if mono {
                    (pan + 1.0) / 2.0
                } else if pan <= 0.0 {
                    pan + 1.0
                } else {
                    pan
                };
            (near, far) = (cos(angle) as f32, sin(angle) as f32);
        }
        let (l, r) = (*left, *right);
        (*left, *right) = if mono {
            (l * near, l * far)
        } else if pan <= 0.0 {
            (l + r * near, r * far)
        } else {
            (l * near, r + l * far)
        };
    });
    block.mono = false;
}

const WAVE: usize = 4096;
/// Tables for every third of an octave, each with the overtones that fit under half of the rate
const RANGES: usize = 36;

/// A triangle wave without overtones above half of the rate, as the oscillator of the browser
pub struct Triangle {
    tables: Vec<f32>,
}

impl Triangle {
    pub fn shared() -> &'static Self {
        static WAVES: OnceLock<Triangle> = OnceLock::new();
        WAVES.get_or_init(|| {
            let sine: Vec<f64> = (0..WAVE)
                .map(|index| sin(TAU * index as f64 / WAVE as f64))
                .collect();
            let mut tables = vec![0.0_f64; RANGES * WAVE];
            for (range, table) in tables.as_chunks_mut::<WAVE>().0.iter_mut().enumerate() {
                let most = ((WAVE / 2) as f64 * pow(2.0, -(range as f64) / 3.0)) as usize;
                for overtone in (1..most.max(2)).step_by(2) {
                    let sign = if overtone % 4 == 1 { 1.0 } else { -1.0 };
                    let level = sign * 8.0 / (PI * PI * (overtone * overtone) as f64);
                    for (index, sample) in table.iter_mut().enumerate() {
                        *sample += level * sine[index * overtone % WAVE];
                    }
                }
            }
            let peak = tables[..WAVE]
                .iter()
                .fold(0.0_f64, |peak, x| peak.max(x.abs()));
            Self {
                tables: tables.iter().map(|x| (x / peak) as f32).collect(),
            }
        })
    }

    /// The wave at a phase from 0 to 1, for a tone of a frequency
    #[inline]
    pub fn at(&self, phase: f64, hz: f64, rate: f64) -> f32 {
        let lowest = rate / WAVE as f64;
        let range = (1.0 + 3.0 * log2((hz / lowest).max(0.5))).clamp(0.0, (RANGES - 1) as f64);
        let first = range as usize;
        let second = (first + 1).min(RANGES - 1);
        let place = phase * WAVE as f64;
        let index = place as usize % WAVE;
        let share = (place - place.floor()) as f32;
        let read = |range: usize| {
            let table = &self.tables[range * WAVE..][..WAVE];
            table[index] + (table[(index + 1) % WAVE] - table[index]) * share
        };
        let blend = (range - first as f64) as f32;
        read(first) * (1.0 - blend) + read(second) * blend
    }
}

/// Frames that a source may start early by, so that rounding never moves a note that is exactly on a
/// frame, as many are at 120 beats a minute. In the browser some of them start one frame later.
pub const EARLY: f64 = 0.5 / 1024.0;

/// The frequency of an oscillator of the browser that nobody has set
const UNSET_HZ: f64 = 440.0;

/// A triangle wave whose frequency is written for the time of its start, which may lie between two
/// frames. Its first frame behind that time has the phase zero.
///
/// Where it starts inside a block, the browser reads the frequencies of that block from its
/// beginning and not from the start of the note. The frequency is not written for the time before
/// the note, so the note begins with the one of an untouched oscillator, for 3 ms at most.
#[derive(Clone, Copy, Debug, Default)]
pub struct Oscillator {
    phase: f64,
    started: bool,
}

impl Oscillator {
    /// Replace the block, whose first frame is at `time`.
    /// @param hz The frequency so many seconds after the start
    pub fn render(
        &mut self,
        output: &mut [f32; BLOCK],
        time: f64,
        start: f64,
        rate: f64,
        hz: impl Fn(f64) -> f64,
    ) {
        let wave = Triangle::shared();
        let mut early = 0.0;
        for (frame, output) in output.iter_mut().enumerate() {
            let since = time + frame as f64 / rate - start;
            if since * rate < -EARLY {
                *output = 0.0;
                continue;
            }
            if !self.started {
                self.started = true;
                early = frame as f64 / rate;
            }
            let hz = if since < early {
                UNSET_HZ
            } else {
                hz(since - early)
            };
            *output = wave.at(self.phase, hz, rate);
            self.phase = (self.phase + hz / rate).fract();
        }
    }
}
