use aeon_dsp::math::{cos, pow, sin};
use std::f64::consts::TAU;

/// A filter of two poles and two zeros. Tuning it keeps its state.
#[derive(Default)]
pub struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

/// Cosine and alpha of a corner
fn corner(hz: f64, q: f64, rate: f64) -> (f64, f64) {
    let w = (TAU * hz.min(0.45 * rate)) / rate;
    (cos(w), sin(w) / (2.0 * q))
}

impl Biquad {
    pub fn low_pass(&mut self, hz: f64, q: f64, rate: f64) {
        let (cos, alpha) = corner(hz, q, rate);
        let a0 = 1.0 + alpha;
        self.b0 = (1.0 - cos) / 2.0 / a0;
        self.b1 = (1.0 - cos) / a0;
        self.b2 = (1.0 - cos) / 2.0 / a0;
        self.a1 = (-2.0 * cos) / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    pub fn high_pass(&mut self, hz: f64, q: f64, rate: f64) {
        let (cos, alpha) = corner(hz, q, rate);
        let a0 = 1.0 + alpha;
        self.b0 = (1.0 + cos) / 2.0 / a0;
        self.b1 = -(1.0 + cos) / a0;
        self.b2 = (1.0 + cos) / 2.0 / a0;
        self.a1 = (-2.0 * cos) / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    pub fn peaking(&mut self, hz: f64, q: f64, decibels: f64, rate: f64) {
        let (cos, alpha) = corner(hz, q, rate);
        let amount = pow(10.0, decibels / 40.0);
        let a0 = 1.0 + alpha / amount;
        self.b0 = (1.0 + alpha * amount) / a0;
        self.b1 = (-2.0 * cos) / a0;
        self.b2 = (1.0 - alpha * amount) / a0;
        self.a1 = (-2.0 * cos) / a0;
        self.a2 = (1.0 - alpha / amount) / a0;
    }

    #[inline]
    pub fn next(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }

    pub fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
}
