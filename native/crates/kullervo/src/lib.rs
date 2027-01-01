//! Signal model of Kullervo, an analog-style polysynth with a ladder filter, unison and drift.
//!
//! It is a port of `client/engines/kullervo/dsp.ts` with the same order of operations. While both
//! exist, `client/engines/kullervo/parity.test.ts` compares them, so a change of the sound has to
//! be made in both.

mod curves;
mod engine;
mod ensemble;
mod reverb;
#[rustfmt::skip]
pub mod spec;
mod voice;

pub use engine::{Kullervo, MAX_VOICES};
