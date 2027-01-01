//! Signal model of Ilmarinen: a hard, tight, distorted guitar that is played from notes.
//!
//! Nothing is sampled: a string is a delay line with a loop filter, the pick is a wave of two
//! levels and a burst of seeded noise, and the amplifier and the cabinet are a waveshaper between
//! filters.
//!
//! ```text
//! strings (up to 6) + pick noise + scrape ─ [wah, flanger] ─ high-pass ─ pickup ─ drive (4x)
//!     ─ level ─ cabinet ─ [wah, flanger] ─┐                                       one take
//!                                         ▼
//!            take A, take B (detuned, late) ─ width ─ volume ─ out
//! ```
//!
//! It is a port of `client/engines/ilmarinen/dsp.ts` with the same order of operations. While
//! both exist, `client/engines/ilmarinen/parity.test.ts` compares them, so a change of the sound
//! has to be made in both.

mod biquad;
mod curves;
mod effects;
mod engine;
#[rustfmt::skip]
pub mod spec;
mod string;
mod take;

pub use engine::Ilmarinen;
