//! Small things that every drum needs

use aeon_dsp::math::js_round;

/// Seeded uniform random numbers in [0, 1) (mulberry32)
pub struct Seeded(u32);

impl Seeded {
    pub fn new(seed: u32) -> Self {
        Self(seed)
    }

    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

/// Samples in a time
pub fn seconds(rate: f64, time: f64) -> i64 {
    js_round(rate * time) as i64
}

/// The sample at a place, and silence outside of the sound
#[inline]
pub fn at(samples: &[f32], place: i64) -> f64 {
    usize::try_from(place)
        .ok()
        .and_then(|place| samples.get(place))
        .map_or(0.0, |&x| f64::from(x))
}
