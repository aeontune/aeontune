//! What the positions of the controls mean, as in `params.ts`

use aeon_dsp::math::{pow, tanh};

/// The velocity at which the knobs stand as they are: a plain note of the step editor
pub const PLAIN_VELOCITY: f64 = 96.0 / 127.0;
/// Decibels between a silent velocity and a full one at full Velocity
pub const VELOCITY_DECIBELS: f64 = 30.0;
pub const DRIVE_DECIBELS: f64 = 36.0;
/// Decibels between two of the eight steps of a drawbar
const STEP_DECIBELS: f64 = 3.0;
/// Octaves that the envelope opens the filter at full Env
pub const ENVELOPE_OCTAVES: f64 = 6.0;
/// Octaves between a silent velocity and a full one at full Vel filter
pub const VELOCITY_OCTAVES: f64 = 5.0;

/// The gain of a drawbar: 3 dB for each of its eight steps, and down to nothing in the first
pub fn bar_gain(position: f64) -> f64 {
    let steps = 8.0 * position;
    let gain = pow(10.0, (STEP_DECIBELS * (steps.max(1.0) - 8.0)) / 20.0);
    if steps < 1.0 {
        gain * steps.max(0.0)
    } else {
        gain
    }
}
/// Seconds in which the percussion falls to a tenth
pub fn strike_seconds(position: f64) -> f64 {
    0.03 * pow(100.0, position)
}
pub fn attack_seconds(position: f64) -> f64 {
    0.001 * pow(500.0, position)
}
/// Seconds in which the held tone falls to a tenth of the way to its Hold level
pub fn fade_seconds(position: f64) -> f64 {
    0.05 * pow(80.0, position)
}
/// Seconds in which a released note falls to a tenth
pub fn release_seconds(position: f64) -> f64 {
    0.006 * pow(200.0, position)
}
pub fn click_hz(position: f64) -> f64 {
    500.0 * pow(16.0, position)
}
pub fn cutoff_hz(position: f64) -> f64 {
    80.0 * pow(250.0, position)
}
/// Seconds in which the filter envelope falls to a tenth
pub fn sweep_seconds(position: f64) -> f64 {
    0.03 * pow(60.0, position)
}
/// Seconds in which a slide covers most of the way to its note
pub fn slide_seconds(position: f64) -> f64 {
    0.01 * pow(40.0, position)
}

pub fn gain(decibels: f64) -> f64 {
    pow(10.0, decibels / 20.0)
}
pub fn hertz(pitch: f64) -> f64 {
    440.0 * pow(2.0, (pitch - 69.0) / 12.0)
}

/// The hyperbolic tangent to within 2.5%, and flat beyond 3
#[inline]
pub fn soft(x: f64) -> f64 {
    if x > 3.0 {
        1.0
    } else if x < -3.0 {
        -1.0
    } else {
        (x * (27.0 + x * x)) / (27.0 + 9.0 * x * x)
    }
}

const KNEE: f64 = 0.75;
/// The output as it is up to the knee, and rounded off towards full scale above it
#[inline]
pub fn ceiling(x: f64) -> f64 {
    if x > KNEE {
        KNEE + (1.0 - KNEE) * tanh((x - KNEE) / (1.0 - KNEE))
    } else if x < -KNEE {
        -KNEE - (1.0 - KNEE) * tanh((-x - KNEE) / (1.0 - KNEE))
    } else {
        x
    }
}
