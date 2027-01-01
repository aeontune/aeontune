//! The player of AeonTune. It turns a song into sound, block by block, the same for a loudspeaker
//! and for a file. Nothing here knows files, threads, devices or screens. See ADR 0039.

pub mod block;
mod channel;
pub mod channel_panel;
mod desk;
pub mod drum_panel;
mod drums;
pub mod effects;
pub mod export;
mod glide;
mod inserts;
pub mod instruments;
pub mod kits;
pub mod lane_panel;
mod lanes;
pub mod limiter;
pub mod loudness;
pub mod nodes;
pub mod offline;
pub mod panel;
pub mod plans;
mod player;
mod pluck;
pub mod resample;
mod texts;
pub mod wav;

pub use desk::{Arranger, Desk, Range};
pub use player::{Player, Tap};
