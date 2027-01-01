//! Signal model of Otava, a virtual-analog polysynth built around a seven-saw oscillator.
//!
//! It is a port of `client/engines/otava/dsp.ts` with the same order of operations. While both
//! exist, `client/engines/otava/parity.test.ts` compares them, so a change of the sound has to be
//! made in both.

mod curves;
mod effects;
mod engine;
#[rustfmt::skip]
pub mod spec;
mod voice;
mod waves;

pub use engine::{MAX_VOICES, Otava};
