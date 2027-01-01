//! What the positions of the controls mean, as in `params.ts`

use aeon_dsp::math::pow;

/// Octaves that the filter envelope moves the cutoff at full depth
pub const ENV_OCTAVES: f64 = 8.0;
/// Octaves that the LFO moves the cutoff at full depth, each way
pub const LFO_FILTER_OCTAVES: f64 = 4.0;
/// Octaves that a silent velocity closes the filter at full depth
pub const VELOCITY_OCTAVES: f64 = 4.0;
pub const LFO_PULSE_WIDTH: f64 = 0.45;
pub const MAX_FEEDBACK: f64 = 0.9;
/// Quarter notes in one cycle of a tempo-synced LFO, by position of the Sync switch
pub const LFO_BEATS: [f64; 9] = [
    0.0,
    4.0,
    2.0,
    1.0,
    1.0 / 2.0,
    1.0 / 3.0,
    1.0 / 4.0,
    1.0 / 6.0,
    1.0 / 8.0,
];
/// Quarter notes between the echoes, by position of the delay Time switch
pub const DELAY_BEATS: [f64; 5] = [1.0 / 4.0, 1.0 / 3.0, 1.0 / 2.0, 3.0 / 4.0, 1.0];

/// Cents between the centre saw and the outermost side saws
pub fn detune_cents(detune: f64) -> f64 {
    1.2 + 45.0 * detune + 150.0 * pow(detune, 6.0)
}
pub fn cutoff_hz(cutoff: f64) -> f64 {
    20.0 * pow(1000.0, cutoff)
}
pub fn attack_seconds(position: f64) -> f64 {
    0.0005 * pow(8000.0, position)
}
/// The decay and release controls. The level is 95% of the way after this time.
pub fn decay_seconds(position: f64) -> f64 {
    0.003 * pow(4000.0, position)
}
pub fn lfo_hz(position: f64) -> f64 {
    0.05 * pow(400.0, position)
}
pub fn lfo_pitch_semitones(depth: f64) -> f64 {
    12.0 * depth * depth
}
pub fn chorus_hz(position: f64) -> f64 {
    0.1 * pow(50.0, position)
}
pub fn glide_seconds(position: f64) -> f64 {
    if position <= 0.0 {
        0.0
    } else {
        0.004 * pow(300.0, position)
    }
}
pub fn decibel_gain(decibels: f64) -> f64 {
    pow(10.0, decibels / 20.0)
}
