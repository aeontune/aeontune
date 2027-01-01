//! Signal model of Louhi: an organ with drawbars, a percussion of its own and a speaker that turns.
//!
//! Every key adds to one bus, as in an organ with an amplifier:
//!
//! ```text
//! drawbars    9 sines ─ envelope ──────┐
//! percussion  a tone with overtones ───┼─ drive (4x) ─ filter ─┬─ below 200 Hz ─────────┬─ volume
//! click       a tick of noise ─────────┘                       └─ rotary or chorus (L/R) ┘
//! ```
//!
//! In Poly all keys share the tones of one set of wheels, so a tone that two keys have in common
//! never cancels. In Mono a note starts its tones anew, so every note of a bass line hits alike.
//!
//! It is a port of `client/engines/louhi/dsp.ts` with the same order of operations. While both
//! exist, `client/engines/louhi/parity.test.ts` compares them, so a change of the sound has to be
//! made in both.

mod curves;
mod engine;
mod half_band;
mod sine;
#[rustfmt::skip]
pub mod spec;
mod speaker;
mod voice;

pub use engine::{Louhi, MAX_VOICES};
