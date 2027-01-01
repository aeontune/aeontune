//! The detector of a compressor, a port of `client/effects/compressor.ts`

use aeon_dsp::math::exp;
use std::f64::consts::LN_10;

/// The width of the bend at the threshold, in decibels
const KNEE_DB: f64 = 6.0;
const DB: f64 = 20.0 / LN_10;
/// A gain this close to unity cannot be heard.
const REST_DB: f64 = 1e-4;

/// Decibels that a steady level is turned down by, with a soft bend around the threshold
pub fn gain_reduction(level_db: f64, threshold_db: f64, ratio: f64) -> f64 {
    let over = level_db - threshold_db;
    if 2.0 * over <= -KNEE_DB {
        return 0.0;
    }
    let slope = 1.0 - 1.0 / ratio;
    if 2.0 * over < KNEE_DB {
        slope * (over + KNEE_DB / 2.0) * (over + KNEE_DB / 2.0) / (2.0 * KNEE_DB)
    } else {
        slope * over
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Settings {
    pub threshold_db: f64,
    pub ratio: f64,
    /// Seconds
    pub attack: f64,
    pub release: f64,
}

/// Hears a signal and gives the gain for another one. Feed-forward in decibels with the smooth
/// decoupled peak detector of Giannoulis, Massberg and Reiss, JAES 60 (6), 2012.
#[derive(Clone, Debug)]
pub struct Compressor {
    rate: f64,
    released: f64,
    reduction: f64,
}

impl Compressor {
    pub fn new(rate: f64) -> Self {
        Self {
            rate,
            released: 0.0,
            reduction: 0.0,
        }
    }

    pub fn reset(&mut self) {
        (self.released, self.reduction) = (0.0, 0.0);
    }

    /// Write the change of the gain for each frame: the gain minus one. Both sides share it.
    pub fn process(&mut self, left: &[f32], right: &[f32], change: &mut [f32], settings: Settings) {
        let Settings {
            threshold_db,
            ratio,
            ..
        } = settings;
        let attack = exp(-1.0 / (settings.attack * self.rate));
        let release = exp(-1.0 / (settings.release * self.rate));
        // Below this level the bend has not begun.
        let floor = exp((threshold_db - KNEE_DB / 2.0) / DB);
        for ((change, left), right) in change.iter_mut().zip(left).zip(right) {
            let peak = f64::from(left.abs().max(right.abs()));
            let wanted = if peak > floor {
                gain_reduction(DB * libm::log(peak), threshold_db, ratio)
            } else {
                0.0
            };
            self.released = wanted.max(release * self.released + (1.0 - release) * wanted);
            self.reduction = attack * self.reduction + (1.0 - attack) * self.released;
            if wanted == 0.0 && self.released < REST_DB && self.reduction < REST_DB {
                self.reset();
            }
            *change = if self.reduction == 0.0 {
                0.0
            } else {
                (exp(-self.reduction / DB) - 1.0) as f32
            };
        }
    }
}
