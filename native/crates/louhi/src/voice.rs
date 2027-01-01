use crate::spec::{BAR1, BAR2, BAR4, BAR8, BAR16, BAR113, BAR135, BAR223, BAR513};
use aeon_dsp::math::js_round;

/// A drawbar from low to high: its control, the harmonic of the lowest one, and its distance from
/// the key in semitones
pub struct Drawbar {
    pub param: usize,
    pub harmonic: f64,
    pub semitones: f64,
}

const fn drawbar(param: usize, harmonic: f64, semitones: f64) -> Drawbar {
    Drawbar {
        param,
        harmonic,
        semitones,
    }
}

pub const BARS: usize = 9;
pub const DRAWBARS: [Drawbar; BARS] = [
    drawbar(BAR16, 1.0, -12.0),
    drawbar(BAR513, 3.0, 7.0),
    drawbar(BAR8, 2.0, 0.0),
    drawbar(BAR4, 4.0, 12.0),
    drawbar(BAR223, 6.0, 19.0),
    drawbar(BAR2, 8.0, 24.0),
    drawbar(BAR135, 10.0, 28.0),
    drawbar(BAR113, 12.0, 31.0),
    drawbar(BAR1, 16.0, 36.0),
];
/// The drawbar of each tone that the percussion can strike, as its place in the list above
pub const STRIKE_BARS: [usize; 4] = [2, 1, 3, 4];

/// One key that is down or dying away
#[derive(Clone)]
pub struct Voice {
    pub id: u32,
    pub active: bool,
    /// The key is down
    pub held: bool,
    /// Fades out for another note, or for a cut
    pub giving: bool,
    pub mono: bool,
    pub born: u64,
    pub end: f64,
    /// Samples since the key was let go
    pub released: f64,
    /// In semitones, and where it slides to
    pub pitch: f64,
    pub aim: f64,
    pub glide: f64,
    /// In Mono, the phase of the tone of the 16′ drawbar in turns
    pub phase: f64,
    /// In Mono, the harmonic of each drawbar, and in Poly the turns of its wheel in a sample
    pub harmonics: [f64; BARS],
    pub turns: [f64; BARS],
    /// In Poly, the wheel of each drawbar, which is its pitch
    pub wheels: [usize; BARS],
    /// The contact of the key: 0 to 1, and down again when it is let go
    pub contact: f64,
    pub rising: bool,
    /// The envelope of the drawbars
    pub tone: f64,
    pub swelling: bool,
    pub strike: f64,
    pub strike_bar: usize,
    pub level: f64,
    pub level_aim: f64,
    pub strike_level: f64,
    /// What the velocity adds to Strike
    pub brighter: f64,
    /// The tick of the contacts: samples since it began, and its noise
    pub click_age: f64,
    pub click_level: f64,
    pub seed: i32,
    pub low: f64,
    pub band: f64,
}

impl Voice {
    pub fn new() -> Self {
        Self {
            id: 0,
            active: false,
            held: false,
            giving: false,
            mono: false,
            born: 0,
            end: 0.0,
            released: 0.0,
            pitch: 0.0,
            aim: 0.0,
            glide: 1.0,
            phase: 0.0,
            harmonics: [0.0; BARS],
            turns: [0.0; BARS],
            wheels: [0; BARS],
            contact: 0.0,
            rising: true,
            tone: 0.0,
            swelling: true,
            strike: 0.0,
            strike_bar: 0,
            level: 1.0,
            level_aim: 1.0,
            strike_level: 1.0,
            brighter: 0.0,
            click_age: f64::INFINITY,
            click_level: 0.0,
            seed: 1,
            low: 0.0,
            band: 0.0,
        }
    }

    pub fn give(&mut self) {
        self.giving = true;
        self.held = false;
    }

    pub fn tick(&mut self, level: f64) {
        self.click_age = 0.0;
        self.click_level = level;
        self.low = 0.0;
        self.band = 0.0;
        // The same key always gets the same noise, also in a loop and after a seek.
        let key = js_round(self.aim * 8.0) as i32 + 1;
        self.seed = (0x6d2b_79f5 ^ key.wrapping_mul(0x9e37_79b1_u32 as i32)) | 1;
    }
}
