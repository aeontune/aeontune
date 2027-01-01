//! The controls of a drum, and the two of them that work on every finished sound alike

use aeon_dsp::math::{clamp01, cos, pow, sin};
use std::f64::consts::{PI, SQRT_2};

/// The controls of one sound, as a project file has them
#[derive(Clone, Copy, Debug)]
pub struct Shape {
    /// Semitones above its own pitch
    pub tune: f64,
    /// How much longer the drum sounds, as a factor
    pub length: f64,
    /// Decibels that everything behind the click is louder
    pub body: f64,
    /// How much longer the pitch takes to fall, as a factor
    pub fall: f64,
    /// Decibels that the top of the drum is louder against the rest of it. Its level stays.
    pub tone: f64,
}

impl Default for Shape {
    /// The sound as it is
    fn default() -> Self {
        Self {
            tune: 0.0,
            length: 1.0,
            body: 0.0,
            fall: 1.0,
            tone: 0.0,
        }
    }
}

/// What a renderer changes in its sound, as factors on pitch, length and fall
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Strike {
    pub pitch: f64,
    pub length: f64,
    pub fall: f64,
}

pub const PLAIN: Strike = Strike {
    pitch: 1.0,
    length: 1.0,
    fall: 1.0,
};

impl Shape {
    pub fn is_plain(&self) -> bool {
        self.strike() == PLAIN && self.body == 0.0 && self.tone == 0.0
    }

    /// Whether a sound can have it at all. Ranges belong to whoever takes the values.
    pub fn is_sound(&self) -> bool {
        let Self {
            tune,
            length,
            body,
            fall,
            tone,
        } = *self;
        [tune, length, body, fall, tone]
            .iter()
            .all(|x| x.is_finite())
            && length > 0.0
            && fall > 0.0
    }

    pub fn strike(&self) -> Strike {
        Strike {
            pitch: pow(2.0, self.tune / 12.0),
            length: self.length,
            fall: self.fall,
        }
    }
}

/// Seconds in which the click is over and the body begins
const CLICK: f64 = 0.004;
const RISE: f64 = 0.02;

/// Everything behind the click louder or softer. The click stays as it is.
fn weigh(samples: &mut [f32], rate: f64, decibels: f64) {
    if decibels == 0.0 {
        return;
    }
    let gain = pow(10.0, decibels / 20.0);
    for (i, sample) in samples.iter_mut().enumerate() {
        let place = clamp01((i as f64 / rate - CLICK) / RISE);
        // In decibels along a raised cosine, so that the level has no corner
        let here = if place == 1.0 {
            gain
        } else {
            pow(gain, 0.5 - 0.5 * cos(PI * place))
        };
        *sample = (f64::from(*sample) * here) as f32;
    }
}

/// Hz around which Tone tilts a hat: its noise and metal below, its air above
const AIR: f64 = 8000.0;

/// The top louder or softer against the rest. The sound keeps the energy that it has.
fn tint(samples: &mut [f32], rate: f64, decibels: f64) {
    if decibels == 0.0 {
        return;
    }
    let mut shelf = HighShelf::new(rate, AIR, decibels);
    let mut before = 0.0;
    let mut after = 0.0;
    for sample in samples.iter_mut() {
        let x = f64::from(*sample);
        before += x * x;
        *sample = shelf.next(x) as f32;
        let y = f64::from(*sample);
        after += y * y;
    }
    let gain = if after > 0.0 {
        f64::sqrt(before / after)
    } else {
        1.0
    };
    for sample in samples {
        *sample = (f64::from(*sample) * gain) as f32;
    }
}

/// What the controls that need no renderer make of a finished sound
pub fn colored(mut samples: Vec<f32>, rate: f64, shape: &Shape) -> Vec<f32> {
    weigh(&mut samples, rate, shape.body);
    tint(&mut samples, rate, shape.tone);
    samples
}

/// A second-order section (RBJ cookbook), transposed direct form II
struct HighShelf {
    z1: f64,
    z2: f64,
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

impl HighShelf {
    fn new(rate: f64, frequency: f64, decibels: f64) -> Self {
        let a = pow(10.0, decibels / 40.0);
        let w = (2.0 * PI * frequency.min(rate * 0.49)) / rate;
        let cos = cos(w);
        let slope = SQRT_2 * sin(w) * f64::sqrt(a);
        let a0 = a + 1.0 - (a - 1.0) * cos + slope;
        Self {
            z1: 0.0,
            z2: 0.0,
            b0: (a * (a + 1.0 + (a - 1.0) * cos + slope)) / a0,
            b1: (-2.0 * a * (a - 1.0 + (a + 1.0) * cos)) / a0,
            b2: (a * (a + 1.0 + (a - 1.0) * cos - slope)) / a0,
            a1: (2.0 * (a - 1.0 - (a + 1.0) * cos)) / a0,
            a2: (a + 1.0 - (a - 1.0) * cos - slope) / a0,
        }
    }

    fn next(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}
