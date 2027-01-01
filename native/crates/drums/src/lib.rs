//! What the drum machines share. A drum is a one-shot: a kit renders the whole sound before it is
//! played, and whoever plays it keeps the result. Nothing here runs on an audio thread.
//!
//! It is a port of `recorded.ts`, `recorded-hat.ts` and `shape.ts` in `client/drum-synth` with the
//! same order of operations. While both exist, `client/engines/kaleva/parity.test.ts` compares
//! them, so a change of the sound has to be made in both.

mod hat;
mod kit;
mod noise;
mod shape;
mod tonal;

pub use kit::RecordedKit;
pub use shape::Shape;
pub use tonal::Recording;

/// One sound of a kit. The list comes from the TypeScript of the studio.
#[derive(Debug)]
pub struct Sound {
    pub id: &'static str,
    pub name: &'static str,
    /// The MIDI notes that play it. The first one names it in a project.
    pub pitches: &'static [u8],
    /// Gain that balances it with the other sounds
    pub level: f64,
}

/// How a recording is taken apart when its controls are turned
#[derive(Debug)]
pub enum Source {
    /// A falling tone with a click, such as a kick or a snare
    Tonal(Recording),
    Hat,
    /// A sound without controls
    Plain,
}

/// A drum machine. Every platform gets its sounds through this.
pub trait DrumKit {
    const SOUNDS: &'static [Sound];

    fn new(rate: f64) -> Self;
    /// Give a kit of recordings the samples of one sound, at the rate of `new`. A kit that makes
    /// its sounds itself needs none.
    fn record(&mut self, _sound: usize, _samples: &[f32]) {}
    /// A sound in mono. Empty where there is none.
    fn render(&mut self, sound: usize, shape: &Shape) -> Vec<f32>;
}
