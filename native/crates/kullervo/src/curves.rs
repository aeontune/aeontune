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
pub const DRIVE_DECIBELS: f64 = 24.0;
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

pub fn cutoff_hz(cutoff: f64) -> f64 {
    20.0 * pow(1000.0, cutoff)
}
/// The high-pass is out of the path at zero and starts under the lowest notes.
pub fn high_pass_hz(position: f64) -> f64 {
    16.0 * pow(125.0, position)
}
/// Feedback around the four stages of the ladder. The top of the travel is the steepest.
pub fn resonance_feedback(resonance: f64) -> f64 {
    resonance * (3.4 + 0.8 * resonance)
}
pub fn attack_seconds(position: f64) -> f64 {
    0.001 * pow(10_000.0, position)
}
/// The decay and release controls. The level is 95% of the way after this time.
pub fn decay_seconds(position: f64) -> f64 {
    0.005 * pow(4000.0, position)
}
pub fn lfo_hz(position: f64) -> f64 {
    0.05 * pow(400.0, position)
}
/// Time until the LFO has its full depth on pitch and cutoff after a note starts
pub fn fade_seconds(position: f64) -> f64 {
    if position <= 0.0 {
        0.0
    } else {
        0.05 * pow(100.0, position)
    }
}
pub fn lfo_pitch_semitones(depth: f64) -> f64 {
    12.0 * depth * depth
}
/// Cents between the note and the outermost unison layers
pub fn unison_cents(detune: f64) -> f64 {
    60.0 * detune * detune
}
pub fn glide_seconds(position: f64) -> f64 {
    if position <= 0.0 {
        0.0
    } else {
        0.005 * pow(400.0, position)
    }
}
/// Time in which the tail of the reverb falls by 60 dB
pub fn reverb_seconds(position: f64) -> f64 {
    0.8 * pow(15.0, position)
}
pub fn decibel_gain(decibels: f64) -> f64 {
    pow(10.0, decibels / 20.0)
}

/// What a curve makes of a control, worked out again only when the control moved
pub struct Curve {
    at: f64,
    value: f64,
}

impl Curve {
    pub const NEW: Self = Self {
        at: f64::NAN,
        value: 0.0,
    };

    pub fn of(&mut self, x: f64, curve: impl FnOnce(f64) -> f64) -> f64 {
        if x != self.at {
            self.at = x;
            self.value = curve(x);
        }
        self.value
    }
}
