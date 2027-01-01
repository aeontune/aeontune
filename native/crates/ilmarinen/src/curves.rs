//! What the positions of the controls mean, as in `params.ts`

use aeon_dsp::math::pow;

/// Sixteenth notes that a note must last to ring open, by position of the Mute switch
pub const MUTE_STEPS: [f64; 5] = [0.0, 0.5, 1.0, 2.0, f64::INFINITY];
/// Semitones from the note to each string of a chord
pub const CHORD_SEMITONES: [&[f64]; 5] = [
    &[0.0],
    &[0.0, 7.0],
    &[0.0, 5.0],
    &[0.0, 12.0],
    &[0.0, 7.0, 12.0],
];
/// Notes that sound at once in Chords, as a guitar has six strings
pub const MAX_NOTES: usize = 6;
/// Notes below this are not played as notes: they are scrapes of the pick along a string.
pub const LOWEST_PITCH: f64 = 28.0;
pub const HIGHEST_PITCH: f64 = 96.0;
pub const PRESENCE_DECIBELS: f64 = 12.0;
/// The longest delay of the flanger in seconds, on top of its shortest
pub const FLANGER_SWEEP_SECONDS: f64 = 0.005;
pub const FLANGER_BASE_SECONDS: f64 = 0.0003;
pub const MAX_FLANGER_FEEDBACK: f64 = 0.9;
pub const ACCENT_DECIBELS: f64 = 12.0;
/// Decibels between the softest and the hardest note that is not accented, at full depth
pub const VELOCITY_DECIBELS: f64 = 24.0;
/// Cents between the two takes at full detune
pub const DETUNE_CENTS: f64 = 20.0;
/// Seconds that the second take is late at full looseness
pub const LOOSE_SECONDS: f64 = 0.025;
/// Notes at or above this velocity are accented, as the accent of a note sets 115 of 127.
pub const ACCENT_VELOCITY: f64 = 110.0 / 127.0;

/// Decibels that the fundamental of an open string falls in a second. The top holds for ever.
pub fn sustain_decibels(position: f64) -> f64 {
    if position >= 1.0 {
        0.0
    } else {
        60.0 / (0.4 * pow(60.0, position.clamp(0.0, 1.0)))
    }
}
/// Decibels a second that the string loses at 4 kHz on top of that
pub fn damp_decibels(position: f64) -> f64 {
    5.0 * pow(400.0, position)
}
/// Seconds in which a muted note falls by 10 dB behind the drive
pub fn mute_seconds(position: f64) -> f64 {
    0.02 * pow(6.0, position)
}
/// Corner of the low-pass that shapes the pick
pub fn pick_hz(position: f64) -> f64 {
    900.0 * pow(10.0, position)
}
/// Corner of the high-pass before the drive
pub fn tight_hz(position: f64) -> f64 {
    40.0 * pow(20.0, position)
}
pub fn drive_decibels(position: f64) -> f64 {
    6.0 + 48.0 * position
}
/// Corner of the high-pass of the cabinet
pub fn low_cut_hz(position: f64) -> f64 {
    50.0 * pow(5.0, position)
}
/// Centre of the peak of the cabinet
pub fn voice_hz(position: f64) -> f64 {
    800.0 * pow(3.5, position)
}
/// Corner of the gentle low-pass that makes the sound darker or brighter
pub fn tone_hz(position: f64) -> f64 {
    400.0 * pow(30.0, position)
}
/// Corner of the steep low-pass of the cabinet
pub fn cabinet_hz(position: f64) -> f64 {
    2500.0 * pow(3.2, position)
}
/// Seconds in which a slide covers most of the way to its note
pub fn glide_seconds(position: f64) -> f64 {
    0.005 * pow(80.0, position)
}
pub fn flanger_hz(position: f64) -> f64 {
    0.05 * pow(240.0, position)
}
pub fn wah_hz(position: f64) -> f64 {
    280.0 * pow(10.0, position.clamp(0.0, 1.0))
}
pub fn wah_rate_hz(position: f64) -> f64 {
    0.1 * pow(120.0, position)
}
pub fn gain(decibels: f64) -> f64 {
    pow(10.0, decibels / 20.0)
}
