//! What the positions of the controls mean, as in `params.ts`

use aeon_dsp::math::pow;

/// The waveform bits of the control register, by position of the Wave switch
pub const WAVE_BITS: [u8; 9] = [0, 0x10, 0x20, 0x40, 0x80, 0x30, 0x50, 0x60, 0x70];
/// The mode bits of the volume register, by position of the Mode switch
pub const FILTER_BITS: [u8; 8] = [0, 0x10, 0x20, 0x40, 0x50, 0x30, 0x60, 0x70];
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
pub const MAX_CUTOFF: f64 = 2047.0;
/// Cutoff values that a semitone moves the filter at full key tracking
pub const KEY_TRACK_STEPS: f64 = 24.0;
/// Cutoff values that the LFO moves the filter at full depth, each way
pub const LFO_CUTOFF_STEPS: f64 = 1023.0;
/// Part of the pulse width that the sweep covers at full depth, each way
pub const PWM_WIDTH: f64 = 0.48;

pub fn vibrato_hz(position: f64) -> f64 {
    pow(16.0, position)
}
pub fn vibrato_cents(depth: f64) -> f64 {
    200.0 * depth * depth
}
pub fn vibrato_delay_seconds(position: f64) -> f64 {
    2.0 * position * position
}
pub fn lfo_hz(position: f64) -> f64 {
    0.05 * pow(400.0, position)
}
pub fn lfo_pitch_semitones(depth: f64) -> f64 {
    24.0 * depth * depth
}
pub fn filter_attack_seconds(position: f64) -> f64 {
    if position <= 0.0 {
        0.0
    } else {
        0.005 * pow(400.0, position)
    }
}
/// The filter envelope is 95% of the way after this time.
pub fn filter_decay_seconds(position: f64) -> f64 {
    0.02 * pow(400.0, position)
}
pub fn pitch_seconds(position: f64) -> f64 {
    0.01 * pow(300.0, position)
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
