//! The limiter of the master bus, a port of `client/effects/limiter.ts`. It finds the peaks of the
//! wave between the samples too, and turns both sides down together before one passes the ceiling.

use crate::block::Block;
use aeon_dsp::math::{exp, js_round, pow, sin};
use std::f64::consts::PI;

/// Decibels that the master bus turns the mix up by before its limiter (ADR 0020)
pub const MASTER_GAIN_DB: f64 = 3.233;
const CEILING_DB: f64 = -1.0;
/// Seconds over which the gain falls ahead of a peak
const LOOKAHEAD: f64 = 0.0015;
/// The time constant with which the gain comes back, in seconds
const RELEASE: f64 = 0.1;
/// A gain this close to unity cannot be heard, and unity leaves the samples as they are.
const REST: f64 = 1e-5;

/// Samples on each side of a point that the true peak is worked out from
pub(crate) const REACH: usize = 12;
pub(crate) const TAPS: usize = 2 * REACH;

/// The weights of the samples around a point between two samples, for each quarter of the way
pub(crate) fn true_peak_phases() -> [[f64; TAPS]; 3] {
    let bessel = |x: f64| {
        let (mut sum, mut term) = (1.0, 1.0);
        for k in 1..32 {
            term *= (x / (2 * k) as f64) * (x / (2 * k) as f64);
            sum += term;
        }
        sum
    };
    let beta = 8.0;
    std::array::from_fn(|index| {
        let offset = (index + 1) as f64 / 4.0;
        let taps: [f64; TAPS] = std::array::from_fn(|tap| {
            let distance = tap as f64 - REACH as f64 + 1.0 - offset;
            let sinc = sin(PI * distance) / (PI * distance);
            let share = distance / REACH as f64;
            sinc * bessel(beta * (1.0 - share * share).sqrt()) / bessel(beta)
        });
        let sum: f64 = taps.iter().sum();
        taps.map(|tap| tap / sum)
    })
}

fn lookahead(rate: f64) -> usize {
    js_round(LOOKAHEAD * rate).max(2.0) as usize
}

/// Frames by which the limiter delays the sound
pub fn limiter_latency(rate: f64) -> usize {
    lookahead(rate) + TAPS - 2
}

/// A mean over the last values
#[derive(Clone, Debug)]
struct Mean {
    values: Vec<f64>,
    sum: f64,
    at: usize,
}

impl Mean {
    fn new(length: usize) -> Self {
        Self {
            values: vec![1.0; length],
            sum: length as f64,
            at: 0,
        }
    }
    fn settle(&mut self) {
        self.values.fill(1.0);
        self.sum = self.values.len() as f64;
    }
    #[inline]
    fn next(&mut self, x: f64) -> f64 {
        self.sum += x - self.values[self.at];
        self.values[self.at] = x;
        self.at += 1;
        if self.at == self.values.len() {
            self.at = 0;
            // A sum that is counted anew does not gather the rounding of its changes.
            self.sum = self.values.iter().sum();
        }
        self.sum / self.values.len() as f64
    }
}

#[derive(Clone, Debug)]
pub struct Limiter {
    latency: usize,
    phases: [[f64; TAPS]; 3],
    /// Every sample is written twice, so that the newest samples lie in a row.
    lines: [Vec<f32>; 2],
    size: usize,
    write: usize,
    /// Frames for which the points between the samples are still worked out
    hot: usize,
    /// The lowest of the last gains that were needed: values that rise, and when each one ends
    held: Vec<(f64, u64)>,
    first: usize,
    count: usize,
    clock: u64,
    release: f64,
    envelope: f64,
    /// Frames since the envelope was last below one
    rest: usize,
    /// Two means in a row, which reach a new gain along a curve without a corner
    means: [Mean; 2],
    calm: f64,
    /// The lowest gain of the last block
    pub gain: f64,
}

impl Limiter {
    pub fn new(rate: f64) -> Self {
        let ahead = lookahead(rate);
        let latency = limiter_latency(rate);
        let phases = true_peak_phases();
        let overshoot = phases
            .iter()
            .map(|taps| taps.iter().map(|tap| tap.abs()).sum())
            .fold(0.0, f64::max);
        let size = TAPS.max(latency + 1).next_power_of_two();
        let first = (ahead + 1).div_ceil(2);
        Self {
            latency,
            phases,
            lines: std::array::from_fn(|_| vec![0.0; 2 * size]),
            size,
            write: 0,
            hot: 0,
            held: vec![(0.0, 0); (latency + 2).next_power_of_two()],
            first: 0,
            count: 0,
            clock: 0,
            release: exp(-1.0 / (RELEASE * rate)),
            envelope: 1.0,
            rest: ahead + 1,
            means: [Mean::new(first), Mean::new(ahead + 1 - first)],
            calm: pow(10.0, CEILING_DB / 20.0) / overshoot * 0.999,
            gain: 1.0,
        }
    }

    pub fn reset(&mut self) {
        for line in &mut self.lines {
            line.fill(0.0);
        }
        (self.hot, self.first, self.count) = (0, 0, 0);
        self.envelope = 1.0;
        for mean in &mut self.means {
            mean.settle();
        }
        self.rest = self.settled();
    }

    fn settled(&self) -> usize {
        self.means[0].values.len() + self.means[1].values.len()
    }

    pub fn process(&mut self, block: &mut Block, gain_db: f64) {
        let mask = self.size - 1;
        let queue = self.held.len() - 1;
        let drive = pow(10.0, gain_db / 20.0);
        let ceiling = pow(10.0, CEILING_DB / 20.0);
        let settled = self.settled();
        self.gain = 1.0;
        block.each(|_, left, right| {
            for (line, x) in self.lines.iter_mut().zip([*left, *right]) {
                let x = (f64::from(x) * drive) as f32;
                line[self.write] = x;
                line[self.write + self.size] = x;
                if f64::from(x.abs()) > self.calm {
                    self.hot = TAPS;
                }
            }
            // The highest point from the sample that is REACH frames old to the one behind it
            let at = (self.write + self.size - REACH) & mask;
            let mut peak = f64::from(self.lines[0][at].abs().max(self.lines[1][at].abs()));
            if self.hot > 0 {
                self.hot -= 1;
                let from = self.write + self.size + 1 - TAPS;
                for line in &self.lines {
                    let samples = &line[from..from + TAPS];
                    for taps in &self.phases {
                        let sum: f64 = taps
                            .iter()
                            .zip(samples)
                            .map(|(a, b)| a * f64::from(*b))
                            .sum();
                        peak = peak.max(sum.abs());
                    }
                }
            }
            let needed = if peak > ceiling { ceiling / peak } else { 1.0 };
            // The lowest gain that was needed in the last frames of the hold
            while self.count > 0 && self.held[(self.first + self.count - 1) & queue].0 >= needed {
                self.count -= 1;
            }
            let hold = self.latency as u64 + 1;
            self.held[(self.first + self.count) & queue] = (needed, self.clock + hold);
            self.count += 1;
            if self.held[self.first].1 <= self.clock {
                self.first = (self.first + 1) & queue;
                self.count -= 1;
            }
            self.clock += 1;
            let target = self.held[self.first].0;
            if target < self.envelope {
                self.envelope = target;
            } else {
                self.envelope = target + self.release * (self.envelope - target);
                if target == 1.0 && self.envelope > 1.0 - REST {
                    self.envelope = 1.0;
                }
            }
            let mut gain = 1.0;
            if self.envelope == 1.0 && self.rest >= settled {
                // At rest every mean is exactly one, whatever the sums have gathered in rounding.
                if self.rest == settled {
                    for mean in &mut self.means {
                        mean.settle();
                    }
                    self.rest += 1;
                }
            } else {
                self.rest = if self.envelope == 1.0 {
                    self.rest + 1
                } else {
                    0
                };
                let mean = self.means[0].next(self.envelope);
                gain = self.means[1].next(mean).min(1.0);
                self.gain = self.gain.min(gain);
            }
            let delayed = (self.write + self.size - self.latency) & mask;
            let heard = [0, 1].map(|side| (f64::from(self.lines[side][delayed]) * gain) as f32);
            (*left, *right) = (heard[0], heard[1]);
            self.write = (self.write + 1) & mask;
        });
        block.mono = false;
    }
}
