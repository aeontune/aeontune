//! Small curves that several instruments share

use crate::math::tanh;

const CLIP_KNEE: f64 = 0.7;

/// Move a control towards where it was turned.
pub fn settle(value: f64, target: f64, slew: f64) -> f64 {
    let next = value + slew * (target - value);
    // Arriving keeps the difference from shrinking into numbers that are slow to compute.
    if (target - next).abs() < 1e-9 {
        target
    } else {
        next
    }
}

/// Leaves the level alone up to the knee and bends what is above it under full scale
pub fn clip(x: f64) -> f64 {
    let a = x.abs();
    if a <= CLIP_KNEE {
        return x;
    }
    let y = CLIP_KNEE + (1.0 - CLIP_KNEE) * tanh((a - CLIP_KNEE) / (1.0 - CLIP_KNEE));
    if x < 0.0 { -y } else { y }
}

/// Quarter notes in a minute, or 120 for what is not a tempo
pub fn tempo(bpm: f64) -> f64 {
    if bpm > 0.0 && bpm.is_finite() {
        bpm
    } else {
        120.0
    }
}
