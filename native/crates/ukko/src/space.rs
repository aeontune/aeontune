//! A small reverb: two all-pass diffusers for each channel into four delay lines that feed each
//! other through a matrix which keeps the energy, each with a low-pass in its loop.

use aeon_dsp::math::{exp, flush, js_round, pow};
use std::f64::consts::PI;

const LINE_SAMPLES: [f64; 4] = [1361.0, 1787.0, 2221.0, 2707.0];
const DIFFUSER_SAMPLES: [f64; 4] = [113.0, 337.0, 131.0, 373.0];
const DIFFUSION: f64 = 0.6;

/// A ring of samples
struct Delay {
    buffer: Vec<f64>,
    at: usize,
}

impl Delay {
    fn new(length: f64) -> Self {
        Self {
            buffer: vec![0.0; js_round(length) as usize],
            at: 0,
        }
    }
    #[inline(always)]
    fn read(&self) -> f64 {
        self.buffer[self.at]
    }
    #[inline(always)]
    fn write(&mut self, x: f64) {
        self.buffer[self.at] = x;
        self.at += 1;
        if self.at == self.buffer.len() {
            self.at = 0;
        }
    }
    #[inline(always)]
    fn diffuse(&mut self, x: f64) -> f64 {
        let y = self.read() - DIFFUSION * x;
        self.write(x + DIFFUSION * y);
        y
    }
}

pub struct Space {
    rate: f64,
    lines: [Delay; 4],
    diffusers: [Delay; 4],
    damp: [f64; 4],
    gains: [f64; 4],
    damping: f64,
    low_cut: f64,
    low_l: f64,
    low_r: f64,
    /// Keeps the level of the tail alike for every decay time
    norm: f64,
    /// Opens the input over a hundredth of a second, so that a sounding note enters without a click
    feed: f64,
    feed_step: f64,
    pub dirty: bool,
}

impl Space {
    pub fn new(rate: f64) -> Self {
        let scale = rate / 48_000.0;
        Self {
            rate,
            lines: LINE_SAMPLES.map(|length| Delay::new(length * scale)),
            diffusers: DIFFUSER_SAMPLES.map(|length| Delay::new(length * scale)),
            damp: [0.0; 4],
            gains: [0.0; 4],
            damping: 1.0 - exp((-2.0 * PI * 5500.0) / rate),
            low_cut: 1.0 - exp((-2.0 * PI * 140.0) / rate),
            low_l: 0.0,
            low_r: 0.0,
            norm: 1.0,
            feed: 0.0,
            feed_step: 1.0 / (0.01 * rate),
            dirty: false,
        }
    }

    pub fn decay(&mut self, seconds: f64) {
        let mut power = 0.0;
        for (gain, line) in self.gains.iter_mut().zip(&self.lines) {
            *gain = pow(
                10.0,
                (-3.0 * line.buffer.len() as f64) / (seconds * self.rate),
            );
            power += *gain * *gain / 4.0;
        }
        self.norm = (1.0 - power).sqrt();
    }

    /// Adds the reverb to the buffers and returns the peak of the tail.
    pub fn process(
        &mut self,
        left: &mut [f64],
        right: &mut [f64],
        mut mix: f64,
        mix_end: f64,
    ) -> f64 {
        let d_mix = (mix_end - mix) / left.len() as f64;
        let mut peak = 0.0;
        for (l, r) in left.iter_mut().zip(right.iter_mut()) {
            let (dry_l, dry_r) = (*l, *r);
            // Bass stays out of the reverb.
            self.low_l += self.low_cut * (dry_l - self.low_l);
            self.low_r += self.low_cut * (dry_r - self.low_r);
            if self.feed < 1.0 {
                self.feed = (self.feed + self.feed_step).min(1.0);
            }
            let [d0, d1, d2, d3] = &mut self.diffusers;
            let in_l = d1.diffuse(d0.diffuse((dry_l - self.low_l) * self.feed));
            let in_r = d3.diffuse(d2.diffuse((dry_r - self.low_r) * self.feed));
            let out = [0, 1, 2, 3].map(|i| self.lines[i].read());
            for (damp, x) in self.damp.iter_mut().zip(out) {
                *damp += self.damping * (x - *damp);
            }
            let damp = self.damp;
            let half = 0.5 * (damp[0] + damp[1] + damp[2] + damp[3]);
            for (i, input) in [in_l, in_r, in_l, in_r].into_iter().enumerate() {
                self.lines[i].write((damp[i] - half) * self.gains[i] + input);
            }
            let wet_l = (out[0] - out[2]) * self.norm;
            let wet_r = (out[1] - out[3]) * self.norm;
            let level = wet_l.abs() + wet_r.abs();
            if level > peak {
                peak = level;
            }
            *l = dry_l * (1.0 - 0.5 * mix) + wet_l * mix;
            *r = dry_r * (1.0 - 0.5 * mix) + wet_r * mix;
            mix += d_mix;
        }
        self.damp = self.damp.map(flush);
        self.dirty = true;
        peak
    }

    pub fn clear(&mut self) {
        // The lines are long, so leave them alone where they are empty.
        if !self.dirty {
            return;
        }
        for delay in self.lines.iter_mut().chain(&mut self.diffusers) {
            delay.buffer.fill(0.0);
        }
        self.damp = [0.0; 4];
        self.low_l = 0.0;
        self.low_r = 0.0;
        self.feed = 0.0;
        self.dirty = false;
    }
}
