//! Ahjo Kantele, the SID sound chip of the Commodore 64 with the tricks of the music routines
//! that played it. `chip.rs` has the chip and `player.rs` what writes its registers.
//!
//! It is a port of `chip.ts` and `dsp.ts` in `client/engines/c64` with the same order of
//! operations. While both exist, `client/engines/c64/parity.test.ts` compares them, so a change
//! of the sound has to be made in both.

mod chip;
mod curves;
mod player;
#[rustfmt::skip]
pub mod spec;
mod tables;

pub use player::C64;
