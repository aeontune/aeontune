use aeon_dsp::envelope::Envelope;
use std::f64::consts::SQRT_2;

/// Layers of both oscillators that one note can stack
pub const MAX_UNISON: usize = 4;
/// Oscillators of a voice: two for each unison layer
pub const UNITS: usize = 2 * MAX_UNISON;

pub struct Voice {
    pub id: u32,
    pub active: bool,
    pub gate: bool,
    /// Gave way to a newer note and fades out
    pub fading: bool,
    pub fade: f64,
    /// Order of the note-ons, for finding the oldest
    pub born: u64,
    pub start: f64,
    pub end: f64,
    /// The pitch of the note, and the pitch that sounds while it glides there
    pub key: f64,
    pub pitch: f64,
    /// Semitones a sample of a glide
    pub glide_step: f64,
    pub glide_left: f64,
    /// What the velocity makes of the level, and where the level is on its way there
    pub gain: f64,
    pub level: f64,
    pub cutoff_offset: f64,
    /// Phases of the oscillators, two for each unison layer
    pub phase: [f64; UNITS],
    pub sub: f64,
    pub noise: i32,
    /// How far each oscillator of this voice and its filter are off, from -1 to 1. That is fixed
    /// for the life of the synth, as the trimmers of a voice board are.
    pub trim: [f64; UNITS],
    pub cutoff_trim: f64,
    /// Where each oscillator has wandered and where it is heading
    pub wander: [f64; UNITS],
    pub heading: [f64; UNITS],
    /// Samples until the wander turns
    pub turn: f64,
    /// Samples since the note started, for the fade-in of the LFO
    pub age: f64,
    pub amp: Envelope,
    pub filter: Envelope,
    /// Tangent of the cutoff, negative until the first block has set it
    pub g: f64,
    pub left: Side,
    pub right: Side,
}

impl Voice {
    pub fn new() -> Self {
        Self {
            id: 0,
            active: false,
            gate: false,
            fading: false,
            fade: 0.0,
            born: 0,
            start: 0.0,
            end: 0.0,
            key: 60.0,
            pitch: 0.0,
            glide_step: 0.0,
            glide_left: 0.0,
            gain: 0.0,
            level: 0.0,
            cutoff_offset: 0.0,
            phase: [0.0; UNITS],
            sub: 0.0,
            noise: 1,
            trim: [0.0; UNITS],
            cutoff_trim: 0.0,
            wander: [0.0; UNITS],
            heading: [0.0; UNITS],
            turn: 0.0,
            age: 0.0,
            amp: Envelope::REST,
            filter: Envelope::REST,
            g: -1.0,
            left: Side::default(),
            right: Side::default(),
        }
    }

    pub fn reset_filter(&mut self) {
        self.left = Side::default();
        self.right = Side::default();
        self.g = -1.0;
    }
}

/// The filters of one side of a voice
#[derive(Clone, Copy, Default)]
pub struct Side {
    ladder: [f64; 4],
    pub high: [f64; 2],
}

impl Side {
    /// A high-pass of 12 dB an octave, in place, with its coefficients by sample
    pub fn high_pass(&mut self, x: &mut [f64], coefficients: &[[f64; 3]]) {
        let [mut s1, mut s2] = self.high;
        for (x, &[a1, a2, a3]) in x.iter_mut().zip(coefficients) {
            let input = *x;
            let v3 = input - s2;
            let v1 = a1 * s1 + a2 * v3;
            let v2 = s2 + a2 * s1 + a3 * v3;
            s1 = v1 + v1 - s1;
            s2 = v2 + v2 - s2;
            *x = input - SQRT_2 * v1 - v2;
        }
        self.high = [s1, s2];
    }

    /// The ladder, in place. The input of the first stage is solved from the states of all four,
    /// as if the loop had no delay, and then bent: it passes unchanged up to 1 and approaches 2
    /// above that. The bend holds the level of a filter that rings by itself.
    ///
    /// `loops` has the feedback and the drive by sample, and `stages` the gain of a stage and the
    /// solved loop.
    pub fn ladder(&mut self, x: &mut [f64], loops: &[[f64; 2]], stages: &[[f64; 2]]) {
        let [mut s1, mut s2, mut s3, mut s4] = self.ladder;
        for ((x, &[feedback, drive]), &[g, solved]) in x.iter_mut().zip(loops).zip(stages) {
            let rest = (1.0 - g) * (g * (g * (g * s1 + s2) + s3) + s4);
            let mut u = (drive * *x - feedback * rest) * solved;
            if u > 1.0 {
                u = 2.0 - 1.0 / u;
            } else if u < -1.0 {
                u = -2.0 - 1.0 / u;
            }
            let stage = |x: f64, s: &mut f64| {
                let v = (x - *s) * g;
                let y = v + *s;
                *s = y + v;
                y
            };
            let y = stage(u, &mut s1);
            let y = stage(y, &mut s2);
            let y = stage(y, &mut s3);
            *x = stage(y, &mut s4);
        }
        self.ladder = [s1, s2, s3, s4];
    }
}
