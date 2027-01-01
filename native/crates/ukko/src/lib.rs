//! Signal model of Ukko, a wavetable synth.
//!
//! Two wavetable oscillators, a sine sub and noise go through a drive stage and a multimode filter
//! in each voice. The voices share a distortion, a small reverb and the output stage. Modulation is
//! computed once per chunk of at most 16 samples, and everything that could be heard as a step is
//! interpolated from sample to sample.
//!
//! It is a port of `client/engines/ukko/dsp.ts` with the same order of operations. While both
//! exist, `client/engines/ukko/parity.test.ts` compares them, so a change of the sound has to be
//! made in both.

mod curves;
mod engine;
mod filter;
mod modulation;
mod motion;
mod oscillator;
mod shaper;
mod space;
#[rustfmt::skip]
pub mod spec;
pub mod tables;

pub use engine::{POLYPHONY, Ukko};
