//! What the positions of the controls mean, as in `params.ts`

use aeon_dsp::math::pow;

pub fn attack_seconds(x: f64) -> f64 {
    0.001 * pow(8000.0, x)
}
/// Decay and release: the time to fall by 60 dB
pub fn decay_seconds(x: f64) -> f64 {
    0.005 * pow(2000.0, x)
}
pub fn lfo_hz(x: f64) -> f64 {
    0.05 * pow(800.0, x)
}
pub fn glide_seconds(x: f64) -> f64 {
    2.0 * x * x
}
pub fn detune_cents(x: f64) -> f64 {
    100.0 * x * x
}
pub fn level_gain(x: f64) -> f64 {
    x * x
}
pub fn space_seconds(x: f64) -> f64 {
    0.4 * pow(20.0, x)
}
/// Resonance as the quality of the filter, from 0.5 to 20
pub fn filter_q(x: f64) -> f64 {
    0.5 * pow(40.0, x)
}
pub fn lfo_pitch(x: f64) -> f64 {
    24.0 * x * x.abs()
}

pub const FILTER_DRIVE_DB: f64 = 24.0;
pub const DISTORTION_DB: f64 = 36.0;
pub const ENV_CUTOFF_OCTAVES: f64 = 8.0;
pub const LFO_CUTOFF_OCTAVES: f64 = 5.0;
pub const RAMP_CUTOFF_OCTAVES: f64 = 10.0;
pub const RAMP_RATE_OCTAVES: f64 = 5.0;
pub const VELOCITY_CUTOFF_OCTAVES: f64 = 6.0;
pub const EVEN_VELOCITY: f64 = 96.0 / 127.0;
pub const MODE_LEGATO: f64 = 0.0;
pub const MODE_POLY: f64 = 2.0;
pub const FILTER_STEADY: f64 = 1.0;
