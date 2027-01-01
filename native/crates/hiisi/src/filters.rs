//! The diode ladder with the filters around it. The notice of Open303 is in `lib.rs`.

use aeon_dsp::math::{cos, exp, sin};
use std::f64::consts::{FRAC_1_SQRT_2, PI};

pub struct HighPass {
    x: f64,
    y: f64,
    a: f64,
}

impl HighPass {
    pub fn new(hz: f64, rate: f64) -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            a: exp((-2.0 * PI * hz) / rate),
        }
    }

    #[inline]
    pub fn next(&mut self, input: f64) -> f64 {
        self.y = 0.5 * (1.0 + self.a) * (input - self.x) + self.a * self.y;
        self.x = input;
        self.y
    }

    pub fn reset(&mut self) {
        self.x = 0.0;
        self.y = 0.0;
    }
}

/// Second-order lowpass from the Audio EQ Cookbook
pub struct LowPass {
    s1: f64,
    s2: f64,
    b: f64,
    a1: f64,
    a2: f64,
}

impl LowPass {
    pub fn new(hz: f64, q: f64, rate: f64) -> Self {
        let w = (2.0 * PI * hz) / rate;
        let alpha = sin(w) / (2.0 * q);
        Self {
            s1: 0.0,
            s2: 0.0,
            b: (1.0 - cos(w)) / 2.0 / (1.0 + alpha),
            a1: (-2.0 * cos(w)) / (1.0 + alpha),
            a2: (1.0 - alpha) / (1.0 + alpha),
        }
    }

    #[inline]
    pub fn next(&mut self, input: f64) -> f64 {
        let output = self.b * input + self.s1;
        self.s1 = 2.0 * self.b * input - self.a1 * output + self.s2;
        self.s2 = self.b * input - self.a2 * output;
        output
    }

    pub fn reset(&mut self) {
        self.s1 = 0.0;
        self.s2 = 0.0;
    }
}

/// Four-pole diode ladder with a highpass in the feedback path
pub struct DiodeLadder {
    rate: f64,
    y1: f64,
    y2: f64,
    y3: f64,
    y4: f64,
    b: f64,
    k: f64,
    g: f64,
    feedback: HighPass,
    /// `1 - exp(-3)`
    full: f64,
}

impl DiodeLadder {
    pub fn new(rate: f64) -> Self {
        Self {
            rate,
            y1: 0.0,
            y2: 0.0,
            y3: 0.0,
            y4: 0.0,
            b: 0.0,
            k: 0.0,
            g: 1.0,
            feedback: HighPass::new(150.0, rate),
            full: 1.0 - exp(-3.0),
        }
    }

    pub fn tune(&mut self, hz: f64, resonance: f64) {
        let r = (1.0 - exp(-3.0 * resonance)) / self.full;
        let f = (hz.clamp(200.0, 20_000.0) * FRAC_1_SQRT_2) / self.rate;
        self.b =
            (0.000_455_223_46 + 6.192_218_9 * f) / (1.0 + 12.358_354 * f + 4.415_634_5 * f * f);
        let k = f
            * (f * (f * (f * (f * (f + 7198.6997) - 5837.7917) - 476.47308) + 614.95611)
                + 213.87126)
            + 16.998792;
        self.g = ((k / 17.0 - 1.0) * r + 1.0) * (1.0 + r);
        self.k = k * r;
    }

    #[inline]
    pub fn next(&mut self, input: f64) -> f64 {
        let b = self.b;
        let y0 = input - self.feedback.next(self.k * self.y4);
        self.y1 += 2.0 * b * (y0 - self.y1 + self.y2);
        self.y2 += b * (self.y1 - 2.0 * self.y2 + self.y3);
        self.y3 += b * (self.y2 - 2.0 * self.y3 + self.y4);
        self.y4 += b * (self.y3 - 2.0 * self.y4);
        2.0 * self.g * self.y4
    }

    pub fn reset(&mut self) {
        self.y1 = 0.0;
        self.y2 = 0.0;
        self.y3 = 0.0;
        self.y4 = 0.0;
        self.feedback.reset();
    }
}
