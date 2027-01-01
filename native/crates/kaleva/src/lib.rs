//! Kaleva, the drum machine with recordings of a TR-909. The recordings are not in this crate: its
//! host gives them, at the sample rate that it plays at.

#[rustfmt::skip]
pub mod spec;

use aeon_drums::{DrumKit, RecordedKit, Shape, Sound};

pub struct Kaleva(RecordedKit);

impl DrumKit for Kaleva {
    const SOUNDS: &'static [Sound] = spec::SOUNDS;

    fn new(rate: f64) -> Self {
        Self(RecordedKit::new(rate, spec::RECORDINGS))
    }

    fn record(&mut self, sound: usize, samples: &[f32]) {
        self.0.record(sound, samples);
    }

    fn render(&mut self, sound: usize, shape: &Shape) -> Vec<f32> {
        self.0.render(sound, shape)
    }
}
