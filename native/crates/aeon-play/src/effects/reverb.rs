//! The reverb, a port of `client/effects/reverb.ts`: a feedback delay network of 16 lines that a
//! Hadamard matrix mixes without loss. The same input always gives the same tail.

use crate::block::{BLOCK, Block};
use aeon_dsp::math::{exp, js_round, pow};
use std::f64::consts::PI;

/// Lengths of the delay lines at 48 kHz: primes, so that no echoes line up
const LINES: [usize; 16] = [
    631, 743, 877, 1009, 1151, 1301, 1447, 1607, 1777, 1949, 2129, 2311, 2503, 2699, 2909, 3137,
];
const COUNT: usize = LINES.len();
/// All-pass filters that blur the input, in series, for the left and the right channel
const DIFFUSERS: [[usize; 4]; 2] = [[113, 173, 281, 419], [127, 191, 307, 397]];
const DIFFUSION: f64 = 0.6;
/// Bass below this stays out of the tail.
const LOW_CUT_HZ: f64 = 120.0;
/// With full damping the highest frequencies fade this much faster than the lowest.
const DARKEST: f64 = 0.03;
/// A tail that stays below this, -140 dB, has ended.
const SILENCE: f64 = 1e-7;

#[derive(Clone, Debug)]
struct Line {
    memory: Vec<f32>,
    at: usize,
}

impl Line {
    fn new(frames: usize) -> Self {
        Self {
            memory: vec![0.0; frames],
            at: 0,
        }
    }
    #[inline]
    fn read(&self) -> f64 {
        f64::from(self.memory[self.at])
    }
    #[inline]
    fn write(&mut self, x: f64) {
        self.memory[self.at] = x as f32;
        self.at += 1;
        if self.at == self.memory.len() {
            self.at = 0;
        }
    }
    #[inline]
    fn all_pass(&mut self, x: f64) -> f64 {
        let y = self.read() - DIFFUSION * x;
        self.write(x + DIFFUSION * y);
        y
    }
}

#[derive(Clone, Debug)]
pub struct Reverb {
    rate: f64,
    lines: Vec<Line>,
    diffusers: [Vec<Line>; 2],
    low: [f64; COUNT],
    pass: [f64; COUNT],
    keep: [f64; COUNT],
    low_cut: f64,
    bass: [f64; 2],
    /// Keeps the level of the tail alike for every decay
    norm: f64,
    tuned: (f64, f64),
    /// Frames of silence after which nothing is left in the lines, and how many there were
    longest: usize,
    quiet: usize,
}

impl Reverb {
    pub fn new(rate: f64) -> Self {
        let frames = |length: usize| js_round(length as f64 * rate / 48_000.0).max(1.0) as usize;
        Self {
            rate,
            lines: LINES.iter().map(|x| Line::new(frames(*x))).collect(),
            diffusers: DIFFUSERS.map(|side| side.iter().map(|x| Line::new(frames(*x))).collect()),
            low: [0.0; COUNT],
            pass: [0.0; COUNT],
            keep: [0.0; COUNT],
            low_cut: 1.0 - exp(-2.0 * PI * LOW_CUT_HZ / rate),
            bass: [0.0; 2],
            norm: 1.0,
            tuned: (0.0, 0.0),
            longest: frames(LINES[COUNT - 1] + DIFFUSERS[0].iter().sum::<usize>()),
            quiet: usize::MAX,
        }
    }

    fn resting(&self) -> bool {
        self.quiet > self.longest
    }

    fn tune(&mut self, decay: f64, damping: f64) {
        if self.tuned == (decay, damping) {
            return;
        }
        self.tuned = (decay, damping);
        let mut power = 0.0;
        for index in 0..COUNT {
            // A pass through the line at 0 Hz and at the highest frequency
            let passes = self.rate * decay / self.lines[index].memory.len() as f64;
            let slow = pow(10.0, -3.0 / passes);
            let fast = pow(10.0, -3.0 / (passes * pow(DARKEST, damping)));
            let pole = (slow - fast) / (slow + fast);
            self.keep[index] = pole;
            self.pass[index] = slow * (1.0 - pole);
            power += slow * slow / COUNT as f64;
        }
        self.norm = ((1.0 - power) / (COUNT as f64 / 2.0)).sqrt();
    }

    /// Turn the block into its tail, without the sound itself.
    /// @param decay Seconds until the low frequencies have fallen by 60 dB
    /// @param damping From 0 to 1
    pub fn process(&mut self, block: &mut Block, decay: f64, damping: f64) {
        self.tune(decay, damping);
        let mut peak = f64::from(block.peak());
        block.mono = false;
        if peak == 0.0 && self.resting() {
            return;
        }
        block.each(|_, left, right| {
            let mut input = [f64::from(*left), f64::from(*right)];
            for (side, x) in input.iter_mut().enumerate() {
                self.bass[side] += self.low_cut * (*x - self.bass[side]);
                *x -= self.bass[side];
                for filter in &mut self.diffusers[side] {
                    *x = filter.all_pass(*x);
                }
            }
            let mut wet = [0.0; 2];
            let mut heard = [0.0; COUNT];
            for index in 0..COUNT {
                let sign = if index & 2 == 0 { 1.0 } else { -1.0 };
                let sample = self.lines[index].read();
                wet[index & 1] += sign * sample;
                self.low[index] = self.pass[index] * sample + self.keep[index] * self.low[index];
                heard[index] = self.low[index];
            }
            // The fast Hadamard transform
            let mut step = 1;
            while step < COUNT {
                for start in (0..COUNT).step_by(2 * step) {
                    for index in start..start + step {
                        let (a, b) = (heard[index], heard[index + step]);
                        heard[index] = a + b;
                        heard[index + step] = a - b;
                    }
                }
                step *= 2;
            }
            for (index, line) in self.lines.iter_mut().enumerate() {
                // The transform of 16 lines is four times too loud.
                line.write(heard[index] / 4.0 + input[index & 1]);
            }
            let wet = wet.map(|x| x * self.norm);
            peak = peak.max(wet[0].abs()).max(wet[1].abs());
            (*left, *right) = (wet[0] as f32, wet[1] as f32);
        });
        if peak >= SILENCE {
            self.quiet = 0;
        } else {
            self.quiet = self.quiet.saturating_add(BLOCK);
            if self.resting() {
                self.reset();
            }
        }
    }

    pub fn reset(&mut self) {
        for line in self
            .lines
            .iter_mut()
            .chain(self.diffusers.iter_mut().flatten())
        {
            line.memory.fill(0.0);
        }
        self.low = [0.0; COUNT];
        self.bass = [0.0; 2];
        self.quiet = usize::MAX;
    }
}
