use aeon_dsp::math::cos;
use std::f64::consts::{PI, TAU};

/// A half-band filter, a windowed sinc with every second tap zero, for doubling and halving
pub struct HalfBand<const PAIRS: usize> {
    taps: [f64; PAIRS],
    ring: [f64; 32],
    at: usize,
}

impl<const PAIRS: usize> HalfBand<PAIRS> {
    pub fn new() -> Self {
        let taps: [f64; PAIRS] = std::array::from_fn(|i| {
            let k = (2 * i + 1) as f64;
            let x = k / (2 * PAIRS) as f64;
            // A Blackman window
            let window = 0.42 + 0.5 * cos(PI * x) + 0.08 * cos(TAU * x);
            (if i % 2 == 1 { -1.0 } else { 1.0 } / (PI * k)) * window
        });
        let sum = taps.iter().fold(0.0, |total, tap| total + tap);
        Self {
            taps: taps.map(|tap| (tap * 0.25) / sum),
            ring: [0.0; 32],
            at: 0,
        }
    }

    /// One sample in, and two out
    #[inline]
    pub fn up(&mut self, x: f64) -> [f64; 2] {
        self.at = (self.at + 1) & 31;
        let at = self.at + 32;
        self.ring[at & 31] = x;
        let mut sum = 0.0;
        for (i, tap) in self.taps.iter().enumerate() {
            sum += tap * (self.ring[(at + 1 + i - PAIRS) & 31] + self.ring[(at - PAIRS - i) & 31]);
        }
        [2.0 * sum, self.ring[(at + 1 - PAIRS) & 31]]
    }

    /// Two samples in, and one out
    #[inline]
    pub fn down(&mut self, even: f64, odd: f64) -> f64 {
        self.at = (self.at + 2) & 31;
        let at = self.at + 64;
        self.ring[(at - 1) & 31] = even;
        self.ring[at & 31] = odd;
        let centre = at + 1 - 2 * PAIRS;
        let mut sum = 0.5 * self.ring[centre & 31];
        for (i, tap) in self.taps.iter().enumerate() {
            let k = 2 * i + 1;
            sum += tap * (self.ring[(centre - k) & 31] + self.ring[(centre + k) & 31]);
        }
        sum
    }

    pub fn reset(&mut self) {
        self.ring = [0.0; 32];
    }
}
