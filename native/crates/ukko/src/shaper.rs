//! The distortion that all voices share, at four times the sample rate

use crate::curves::DISTORTION_DB;
use aeon_dsp::half_band::HalfBand;
use aeon_dsp::math::{js_round, pow, sin, tanh};
use std::f64::consts::PI;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Curve {
    Soft,
    Hard,
    Fold,
    Rectify,
    Crush,
}

impl Curve {
    pub fn of(position: f64) -> Self {
        match position as u32 {
            0 => Self::Soft,
            1 => Self::Hard,
            2 => Self::Fold,
            3 => Self::Rectify,
            _ => Self::Crush,
        }
    }

    #[inline(always)]
    fn bend(self, x: f64, gain: f64) -> f64 {
        match self {
            Self::Soft => tanh(x * gain),
            Self::Hard => (x * gain).clamp(-1.0, 1.0),
            Self::Fold => sin(x * gain * (PI / 2.0)),
            Self::Rectify => {
                // Half of the negative side is turned up, which adds the octave. The output stage
                // removes DC.
                let y = tanh(x * gain);
                y + 0.5 * y.abs()
            }
            // The gain is the number of levels on each side of zero.
            Self::Crush => js_round(x * gain) / gain,
        }
    }

    /// Pre-gain of the distortion and the gain that evens out its loudness, for an amount
    pub fn gains(self, amount: f64) -> (f64, f64) {
        if self == Self::Crush {
            return (pow(2.0, 7.0 - 6.0 * amount), 1.0);
        }
        let gain = pow(10.0, (amount * DISTORTION_DB) / 20.0);
        let even = if self == Self::Fold { -0.2 } else { -0.35 };
        (gain, pow(gain, even))
    }
}

/// A value at both ends of a chunk
#[derive(Clone, Copy)]
pub struct Line {
    pub from: f64,
    pub to: f64,
}

/// Distortion of one channel
pub struct Shaper {
    outer: HalfBand<8>,
    inner: HalfBand<4>,
    pub dirty: bool,
}

impl Shaper {
    pub fn new() -> Self {
        Self {
            outer: HalfBand::new(5.65),
            inner: HalfBand::new(5.4),
            dirty: false,
        }
    }

    pub fn process(&mut self, buffer: &mut [f64], curve: Curve, gain: Line, trim: Line, mix: Line) {
        let count = buffer.len() as f64;
        let steps = [gain, trim, mix].map(|line| (line.to - line.from) / count);
        let [mut gain, mut trim, mut mix] = [gain.from, trim.from, mix.from];
        for sample in buffer {
            let dry = *sample;
            let (even, odd) = self.outer.up(dry);
            let (x, y) = self.inner.up(even);
            let a = self.inner.down(curve.bend(x, gain), curve.bend(y, gain));
            let (x, y) = self.inner.up(odd);
            let b = self.inner.down(curve.bend(x, gain), curve.bend(y, gain));
            *sample = dry + mix * (self.outer.down(a, b) * trim - dry);
            gain += steps[0];
            trim += steps[1];
            mix += steps[2];
        }
        self.dirty = true;
    }

    pub fn reset(&mut self) {
        self.outer.reset();
        self.inner.reset();
        self.dirty = false;
    }
}
