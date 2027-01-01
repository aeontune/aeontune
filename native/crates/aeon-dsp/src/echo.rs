//! Delay lines, and echoes made of them

use crate::math::exp;
use std::f64::consts::PI;

const DELAY_SLEW_SECONDS: f64 = 0.06;
pub const MAX_DELAY_SECONDS: f64 = 2.0;

/// A delay line whose length is a power of two
pub struct Line(pub Box<[f64]>);

impl Line {
    pub fn new(samples: f64) -> Self {
        Self(vec![0.0; (samples.ceil() as usize).next_power_of_two()].into_boxed_slice())
    }
    #[inline]
    pub fn read(&self, at: f64) -> f64 {
        let mask = self.0.len() - 1;
        let index = at.floor();
        let part = at - index;
        let place = index as isize as usize;
        let a = self.0[place & mask];
        a + part * (self.0[place.wrapping_add(1) & mask] - a)
    }
}

/// Echoes that alternate between the sides and lose treble and bass on the way
pub struct Echo {
    left: Line,
    right: Line,
    slew: f64,
    damping: f64,
    rumble: f64,
    write: usize,
    time: f64,
    low_left: f64,
    low_right: f64,
    bass: f64,
}

impl Echo {
    /// `damping` is the frequency in hertz above which an echo loses its treble.
    pub fn new(rate: f64, damping: f64) -> Self {
        Self {
            left: Line::new(MAX_DELAY_SECONDS * rate + 4.0),
            right: Line::new(MAX_DELAY_SECONDS * rate + 4.0),
            slew: 1.0 - exp(-1.0 / (DELAY_SLEW_SECONDS * rate)),
            damping: 1.0 - exp((-2.0 * PI * damping) / rate),
            rumble: 1.0 - exp((-2.0 * PI * 140.0) / rate),
            write: 0,
            time: 0.0,
            low_left: 0.0,
            low_right: 0.0,
            bass: 0.0,
        }
    }

    pub fn reset(&mut self) {
        self.left.0.fill(0.0);
        self.right.0.fill(0.0);
        self.low_left = 0.0;
        self.low_right = 0.0;
        self.bass = 0.0;
        self.time = 0.0;
    }

    pub fn process(&mut self, l: &mut [f64], r: &mut [f64], mix: f64, feedback: f64, samples: f64) {
        // The first echo comes at the set time. Only a change while echoes run bends their pitch.
        if self.time == 0.0 {
            self.time = samples;
        }
        let mask = self.left.0.len() - 1;
        for (l, r) in l.iter_mut().zip(r) {
            self.time += self.slew * (samples - self.time);
            let at = self.write as f64 - self.time;
            let out_left = self.left.read(at);
            let out_right = self.right.read(at);
            self.low_left += self.damping * (out_right - self.low_left);
            self.bass += self.rumble * (self.low_left - self.bass);
            self.low_right += self.damping * (out_left - self.low_right);
            self.left.0[self.write] = 0.5 * (*l + *r) + feedback * (self.low_left - self.bass);
            self.right.0[self.write] = feedback * self.low_right;
            *l += mix * out_left;
            *r += mix * out_right;
            self.write = (self.write + 1) & mask;
        }
    }
}
